import { opsflowUatGrantActive, opsflowUatEntitled, opsflowStaffProvisioningAllowed } from './opsflow-scoped-uat.js';
import { commercialCatalog, commercialGateApplies, isCommerciallyReleased } from './commercial-availability.js';
import { financeUatEntitled, financeUatGrantActive, financeUatPreview, financeUatOrganization, financeUatUser, stagingUatDestinations } from './finance-scoped-uat.js';
import { loadEligibleTrial, trialAppsForEnvironment } from './trial-access.js';
import { consumeVerifiedTrialQuota } from './trial-quota.js';
import { loadAppProfile } from './app-profile.js';
import { loadCentralProfile } from './central-profile.js';
import { createHash, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { resolveProductStates, isPlatformAdmin } from './entitlements.js';

import { projectForEnvironment } from './project.js';
import { serverServiceKey } from './service-key.js';
const APP_ID = /^[a-z][a-z0-9_-]{1,31}$/;
const PRODUCT = /^[a-z0-9_]{1,32}$/;
const TICKET = /^[A-Za-z0-9_-]{43}$/;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;
const REQUEST_SKEW_MS = 5 * 60 * 1000;
const APP_IDLE_MS = 15 * 60 * 1000;
const APP_MAX_SESSION_MS = 12 * 60 * 60 * 1000;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const hashTicket = (ticket) => createHash('sha256').update(ticket).digest('hex');
function receivesCentralLabels(product,env) {
  if(product==='opsflow')return true;
  if(env.VERCEL_ENV!=='preview'||env.MYOPS_ENVIRONMENT!=='staging')return false;
  return (product==='opsfinance'&&env.MYOPS_FINANCE_PROVISIONING_READY==='true')
    ||(product==='opsp'&&env.MYOPS_OPSPS_PROVISIONING_READY==='true');
}

// Deterministic JSON: sorted keys at every depth, so no nested field can change unsigned.
export function canonicalJson(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol'
      || (typeof value === 'number' && !Number.isFinite(value))) throw new Error('not_canonical');
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

// The signature binds method, path, app, key version, time, nonce and the full body.
export function canonicalRequest(method, path, appId, keyVersion, timestamp, nonce, body) {
  const bodyHash = createHash('sha256').update(canonicalJson(body)).digest('hex');
  return `${method.toUpperCase()}\n${path}\n${appId}\n${keyVersion}\n${timestamp}\n${nonce}\n${bodyHash}`;
}

export function verifyAppSignature(publicKey, signature, message) {
  if (typeof publicKey !== 'string' || typeof signature !== 'string' || !SIGNATURE.test(signature)) return false;
  try {
    const key = createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    return verify(null, Buffer.from(message), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

function serviceClient(env, adminFactory, project) {
  const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, project);
  if (!key) return null;
  return adminFactory(project, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function rpc(client, name, args, signal) {
  if (signal && signal.aborted) throw new Error('app_access_timeout');
  const { data, error } = await client.rpc(name, args);
  if (signal && signal.aborted) throw new Error('app_access_timeout');
  if (error) {
    const failure = new Error(`app_access_${name}`);
    failure.code = /^[A-Z0-9]{5,12}$/.test(error.code || '') ? error.code : 'upstream';
    throw failure;
  }
  return data;
}

function configured(env) {
  const staging = env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging';
  const production = env.VERCEL_ENV === 'production'
    && env.MYOPS_ENVIRONMENT === 'production'
    && env.MYOPS_ENABLE_PRODUCTION_APP_ACCESS === 'true';
  return (staging || production)
    && env.VITE_SUPABASE_URL === projectForEnvironment(env)
    && typeof env.MYOPS_APP_USER_REF_SECRET === 'string'
    && env.MYOPS_APP_USER_REF_SECRET.length >= 32;
}

function ipHash(req) {
  // Vercel sets x-vercel-forwarded-for itself; client-supplied forwarding headers are not trusted first.
  const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'];
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : 'unknown';
  return createHash('sha256').update(ip || 'unknown').digest('hex');
}

function userRef(secret, appId, userId) {
  return createHmac('sha256', secret).update(`${appId}:${userId}`).digest('base64url');
}

function entitlementRows(client, table, columns, userId) {
  let query = client.from(table).select(columns);
  if (table === 'myops_subscriptions') return query.eq('personal_user_id', userId);
  if (table === 'myops_memberships' || table === 'myops_app_grants' || table === 'myops_lifetime_entitlements') {
    query = query.eq('user_id', userId);
  }
  if (table === 'myops_memberships') query = query.eq('status', 'active');
  if (table === 'myops_organizations') return query;
  return query;
}

// This snapshot belongs to one request only. Never retain it across session checks.
async function loadEntitlementSnapshot(client, userId, now, env = {}) {
  const [catalog, personalSubs, memberships, grants, lifetime] = await Promise.all([
    entitlementRows(client, 'myops_products', 'slug,launch_status', userId),
    entitlementRows(client, 'myops_subscriptions', 'personal_user_id,organization_id,product_slug,is_complete_bundle,status,current_period_end', userId),
    entitlementRows(client, 'myops_memberships', 'organization_id', userId),
    entitlementRows(client, 'myops_app_grants', 'organization_id,product_slug', userId),
    entitlementRows(client, 'myops_lifetime_entitlements', 'user_id,scope,status', userId),
  ]);
  if (catalog.error || personalSubs.error || memberships.error || grants.error || lifetime.error) return null;
  const orgIds = (memberships.data || []).map((row) => row.organization_id).filter(Boolean);
  let orgSubs = { data: [], error: null };
  if (orgIds.length) {
    orgSubs = await client.from('myops_subscriptions')
      .select('personal_user_id,organization_id,product_slug,is_complete_bundle,status,current_period_end')
      .in('organization_id', orgIds);
    if (orgSubs.error) return null;
  }
  const subscriptions = [...(personalSubs.data || []), ...(orgSubs.data || [])];
  const trial = await loadEligibleTrial(client,userId,now,env);
  const inputs = {
    userId,
    catalog: commercialCatalog(catalog.data || [], env),
    subscriptions,
    grants: grants.data || [],
    lifetime: lifetime.data || [],
    platformAdmin: isPlatformAdmin(userId, env),
    trial, trialApps: trialAppsForEnvironment(env),
    now,
  };
  return {
    products: resolveProductStates({ ...inputs, trial, trialApps: trialAppsForEnvironment(env) }),
    paidProducts: resolveProductStates({ ...inputs, trial: null, trialApps: [] }),
    trial,
  };
}

export async function loadCurrentEntitlements(client, userId, now, env = {}) {
  return (await loadEntitlementSnapshot(client, userId, now, env))?.products ?? null;
}

export async function loadScopedUatProducts(client, userId, now, env) {
  const finance = financeUatPreview(env) && userId === financeUatUser;
  const flow = opsflowUatGrantActive(env, { userId, organizationId: financeUatOrganization, product: 'opsflow' }, now);
  if (!finance && !flow) return {};
  const { data, error } = await client.from('myops_memberships').select('organization_id')
    .eq('user_id', userId).eq('status', 'active').limit(2);
  if (error || data?.length !== 1 || data[0].organization_id !== financeUatOrganization) return {};
  const products = finance ? Object.keys(stagingUatDestinations) : ['opsflow'];
  const entries = await Promise.all(products.map(async product => [
    product, await loadOrganizationEntitlement(client, userId, financeUatOrganization, product, now, env),
  ]));
  return Object.fromEntries(entries.filter(([, entitlement]) => entitlement).map(([product]) => [product, 'active']));
}

// Activate per product only after its staging workspace integration is deployed.
export function organizationBindingEnabled(env, product) {
  if (financeUatPreview(env) && Object.hasOwn(stagingUatDestinations, product)) return true;
  return env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
    && (env.MYOPS_ORGANIZATION_BOUND_PRODUCTS || '').split(',').map(value => value.trim()).includes(product);
}

async function loadOrganizationEntitlement(client, userId, organizationId, product, now, env) {
  const [catalog, membership, subscriptions, grants] = await Promise.all([
    client.from('myops_products').select('slug,launch_status').eq('slug', product),
    client.from('myops_memberships').select('organization_id,role').eq('user_id', userId)
      .eq('organization_id', organizationId).eq('status', 'active'),
    client.from('myops_subscriptions').select('organization_id,personal_user_id,product_slug,is_complete_bundle,status,current_period_end')
      .eq('organization_id', organizationId),
    client.from('myops_app_grants').select('organization_id,product_slug').eq('user_id', userId)
      .eq('organization_id', organizationId).eq('product_slug', product),
  ]);
  if ([catalog, membership, subscriptions, grants].some(result => result.error)) return null;
  if (!membership.data?.some(row => row.organization_id === organizationId)) return false;
  const opsflowScope = { userId, organizationId, product, now };
  if (opsflowUatGrantActive(env, opsflowScope, now)) {
    const profile = await client.from('myops_profiles').select('account_type').eq('user_id', userId).maybeSingle();
    if (profile.error) return null;
    return opsflowUatEntitled(env, opsflowScope, {
      catalog: catalog.data ?? [], membership: membership.data ?? [],
      grants: grants.data ?? [], profile: profile.data,
    }) ? { access_mode: 'paid', uat_workspace_role: 'staff' } : false;
  }
  if (financeUatPreview(env) && userId === financeUatUser && Object.hasOwn(stagingUatDestinations, product)) {
    const scope = { userId, organizationId, product, now };
    if (!financeUatGrantActive(env, scope)) return false;
    const profile = await client.from('myops_profiles').select('account_type').eq('user_id', userId).maybeSingle();
    if (profile.error) return null;
    return financeUatEntitled(env, scope, {
      catalog: catalog.data ?? [], membership: membership.data ?? [],
      grants: grants.data ?? [], profile: profile.data,
    }) ? { access_mode: 'paid' } : false;
  }
  const paid = resolveProductStates({
    userId, catalog: commercialCatalog(catalog.data || [], env),
    subscriptions: (subscriptions.data || []).filter(row => row.organization_id === organizationId && !row.personal_user_id),
    grants: (grants.data || []).filter(row => row.organization_id === organizationId),
    now,
  })[product] === 'active';
  if (paid) return { access_mode: 'paid' };
  if (!trialAppsForEnvironment(env).includes(product)) return false;
  try {
    const trial = await loadEligibleTrial(client, userId, now, env);
    if (!trial || trial.organization_id !== organizationId || !catalog.data?.some(row => row.slug === product && row.launch_status === 'live')) return false;
    return { access_mode: 'trial', trial: { id: trial.id, expires_at: trial.expires_at, policy_version: trial.policy_version } };
  } catch {
    return null;
  }
}

function requestContext(req, res, env, now) {
  const reply = (status, body) => res.status(status).json(body);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Origin');
  const staging = env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging';
  const production = env.VERCEL_ENV === 'production'
    && env.MYOPS_ENVIRONMENT === 'production'
    && env.MYOPS_ENABLE_PRODUCTION_APP_ACCESS === 'true';
  if (!staging && !production) return { done: reply(404, { error: 'Application access is not enabled.' }) };
  const expectedHost = production ? 'www.myops.com.my' : env.VERCEL_BRANCH_URL;
  if (!expectedHost || req.headers.host !== expectedHost) return { done: reply(403, { error: 'Request rejected.' }) };
  if (req.method !== 'POST') return { done: reply(405, { error: 'Method not allowed.' }) };
  if (req.headers.origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    return { done: reply(403, { error: 'Request rejected.' }) };
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 4000) {
    return { done: reply(400, { error: 'Invalid request.' }) };
  }
  if (!configured(env)) return { done: reply(503, { error: 'Application access is not configured.' }) };
  const appId = req.headers['x-myops-app-id'];
  const timestamp = req.headers['x-myops-timestamp'];
  const nonce = req.headers['x-myops-nonce'];
  const signature = req.headers['x-myops-signature'];
  const numericTime = typeof timestamp === 'string' && /^\d{13}$/.test(timestamp) ? Number(timestamp) : NaN;
  if (typeof appId !== 'string' || !APP_ID.test(appId)
      || !Number.isSafeInteger(numericTime) || Math.abs(now() - numericTime) > REQUEST_SKEW_MS
      || typeof nonce !== 'string' || !NONCE.test(nonce)
      || typeof signature !== 'string' || !SIGNATURE.test(signature)) {
    return { done: reply(401, { error: 'Application request is not authorized.' }) };
  }
  return { body, appId, timestamp, nonce, signature, reply, ip: ipHash(req) };
}

export function createAppAccess({ env = process.env, adminFactory = createClient, now = Date.now, project = projectForEnvironment(env),
  entitlementResolver = loadCurrentEntitlements } = {}) {
  const client = () => serviceClient(env, adminFactory, project);
  async function permitRate(clientAdmin, key, limit, windowSeconds) {
    const keyHash = createHash('sha256').update(key).digest('hex');
    return rpc(clientAdmin, 'myops_check_app_rate_limit', {
      p_key_hash: keyHash, p_limit: limit, p_window_seconds: windowSeconds,
    });
  }

  async function issueTicket({ userId, product, loginSessionId, organizationId }) {
    const bound = organizationBindingEnabled(env, product);
    const financeUat = bound && financeUatGrantActive(env, { userId, organizationId, product });
    const opsflowUat = bound && opsflowUatGrantActive(env, { userId, organizationId, product });
    if (commercialGateApplies(env) && !isCommerciallyReleased(env, product) && !financeUat && !opsflowUat) return { status: 403 };
    if (bound ? typeof organizationId !== 'string' || !SESSION_ID.test(organizationId) : organizationId !== undefined) return { status: 400 };
    if (bound) organizationId = organizationId.toLowerCase();
    if (!configured(env) || !PRODUCT.test(product) || !USER_ID.test(String(loginSessionId))) return null;
    const target = financeUat ? stagingUatDestinations[product] : env[`MYOPS_APP_URL_${product.toUpperCase()}`];
    if (typeof target !== 'string') return null;
    let destination;
    try {
      destination = new URL(target);
      if (destination.protocol !== 'https:' || destination.username || destination.password || destination.search || destination.hash) return null;
    } catch {
      return null;
    }
    const admin = client();
    if (!admin) return null;
    const allowed = await permitRate(admin, `launch:${userId}:${product}`, 10, 60);
    if (!allowed) return { status: 429 };
    if (bound) {
      const entitled = await loadOrganizationEntitlement(admin, userId, organizationId, product, now(), env);
      if (!entitled) return { status: entitled === false ? 403 : 503 };
    }
    const ticket = randomBytes(32).toString('base64url');
    const inserted = await rpc(admin, bound ? 'myops_issue_org_app_ticket' : 'myops_issue_app_ticket', {
      p_user_id: userId, p_product_slug: product, p_ticket_hash: hashTicket(ticket), p_login_session_id: loginSessionId,
      ...(bound ? { p_organization_id: organizationId } : {}),
    });
    if (inserted?.status === 'denied') return { status: 403 };
    if (!inserted || inserted.status !== 'issued') return null;
    destination.pathname = `${destination.pathname.replace(/\/+$/, '')}/launch`;
    // Fragment: never sent to servers, access logs or in Referer headers. The app's /launch page
    // must POST it to its own server and immediately remove it with history.replaceState.
    destination.hash = `t=${ticket}`;
    return { status: 200, next: destination.toString() };
  }

  // Server-side login-session record: validity is derived from stored timestamps, not from the browser.
  // Returns null when app access is not configured or the record cannot be created; launch then fails closed.
  async function startLogin(userId) {
    const unavailable = (reason, code) => {
      // Fixed diagnostic codes only: never log keys, tokens, user IDs or RPC payloads.
      if (env.VERCEL_ENV === 'preview') console.warn('myops_sso_login_unavailable', reason, code || '');
      return null;
    };
    if (!configured(env)) return unavailable('configuration');
    if (!USER_ID.test(String(userId))) return null;
    const admin = client();
    if (!admin) return unavailable('server_credential');
    try {
      const id = await rpc(admin, 'myops_login_start', { p_user_id: userId });
      return typeof id === 'string' && USER_ID.test(id) ? id : unavailable('rpc_result');
    } catch (error) {
      return unavailable('rpc', error.code);
    }
  }

  // Read only: satellite activity already updates this same bound durable login.
  async function loginLive(userId, loginSessionId) {
    if (!configured(env) || !USER_ID.test(String(userId)) || !USER_ID.test(String(loginSessionId))) return false;
    const admin = client();
    if (!admin) return null;
    try {
      const live = await rpc(admin, 'myops_login_live', { p_id: loginSessionId, p_user_id: userId });
      return typeof live === 'boolean' ? live : null;
    } catch { return null; }
  }

  // Records MYOPS user activity (throttled to 30 s in SQL). false = login no longer live; null = unknown.
  async function touchLogin(userId, loginSessionId) {
    if (!configured(env) || !USER_ID.test(String(userId)) || !USER_ID.test(String(loginSessionId))) return null;
    const admin = client();
    if (!admin) return null;
    try {
      return (await rpc(admin, 'myops_login_touch', { p_id: loginSessionId, p_user_id: userId })) === true;
    } catch {
      return null;
    }
  }

  const REASONS = new Set(['logout', 'password_reset', 'inactivity', 'absolute', 'admin']);
  function revocationSucceeded(value) {
    return value === true || value === 't' || value === 1 || (typeof value === 'number' && Number.isInteger(value) && value >= 0);
  }
  async function processRevocations({ batch = 200, signal } = {}) {
    if (signal && signal.aborted) throw new Error('app_access_timeout');
    if (!configured(env)) return { processed: 0, retried: 0, retry_failed: 0, expired_logins: 0, revoked_app_sessions: 0, revoked_tickets: 0, deleted_logins: 0, queued: 0, status: 'unconfigured' };
    const admin = client();
    if (!admin) return { processed: 0, retried: 0, retry_failed: 0, expired_logins: 0, revoked_app_sessions: 0, revoked_tickets: 0, deleted_logins: 0, queued: 0, status: 'unavailable' };
    try {
      const result = await rpc(admin, 'myops_sweep_logins', { p_batch: Number.isInteger(batch) ? Math.min(Math.max(batch, 1), 1000) : 200 }, signal);
      if (signal && signal.aborted) throw new Error('app_access_timeout');
      if (!result || typeof result !== 'object') {
        return { processed: 0, retried: 0, retry_failed: 0, expired_logins: 0, revoked_app_sessions: 0, revoked_tickets: 0, deleted_logins: 0, queued: 0, status: 'invalid' };
      }
      const processed = Number.isFinite(Number(result.processed)) ? Number(result.processed)
        : Number.isFinite(Number(result.retried)) ? Number(result.retried) : 0;
      const safe = {
        processed,
        retried: Number.isFinite(Number(result.retried)) ? Number(result.retried) : 0,
        retry_failed: Number.isFinite(Number(result.retry_failed)) ? Number(result.retry_failed) : 0,
        expired_logins: Number.isFinite(Number(result.expired_logins)) ? Number(result.expired_logins) : 0,
        revoked_app_sessions: Number.isFinite(Number(result.revoked_app_sessions)) ? Number(result.revoked_app_sessions) : 0,
        revoked_tickets: Number.isFinite(Number(result.revoked_tickets)) ? Number(result.revoked_tickets) : 0,
        deleted_logins: Number.isFinite(Number(result.deleted_logins)) ? Number(result.deleted_logins) : 0,
        queued: Number.isFinite(Number(result.queued)) ? Number(result.queued) : 0,
        status: 'ok',
      };
      return safe;
    } catch (error) {
      if (signal && signal.aborted) throw new Error('app_access_timeout');
      return { processed: 0, retried: 0, retry_failed: 0, expired_logins: 0, revoked_app_sessions: 0, revoked_tickets: 0, deleted_logins: 0, queued: 0, status: 'unavailable' };
    }
  }
  async function queueRevocation(userId, { loginSessionId, reason = 'logout' } = {}) {
    if (!configured(env) || !USER_ID.test(String(userId))) return false;
    const admin = client();
    if (!admin) return false;
    const why = REASONS.has(reason) ? reason : 'admin';
    try {
      const result = await rpc(admin, 'myops_enqueue_revocation', {
        p_user_id: userId,
        p_login_session_id: loginSessionId && USER_ID.test(String(loginSessionId)) ? loginSessionId : null,
        p_reason: why,
      });
      return revocationSucceeded(result);
    } catch {
      return false;
    }
  }
  async function pendingRevocations(userId, loginSessionId = null) {
    if (!configured(env) || !USER_ID.test(String(userId))) return [];
    const admin = client();
    if (!admin) return null;
    try {
      let query = admin.from('myops_revocation_requests').select('id, user_id, login_session_id, reason').eq('user_id', userId).is('completed_at', null);
      if (loginSessionId && USER_ID.test(String(loginSessionId))) query = query.eq('login_session_id', loginSessionId);
      const { data, error } = await query;
      if (error) return null;
      return Array.isArray(data) ? data : [];
    } catch {
      return null;
    }
  }
  async function revokeUserSessions(userId, { loginSessionId, reason = 'logout' } = {}) {
    // Endpoints are disabled when unconfigured, so no app session can be granted. When configured,
    // a failure to revoke must surface to the caller (fail closed).
    if (!configured(env)) return false;
    if (!USER_ID.test(String(userId))) throw new Error('app_access_invalid_user');
    const admin = client();
    if (!admin) throw new Error('app_access_unavailable');
    const why = REASONS.has(reason) ? reason : 'admin';
    let result;
    if (loginSessionId && USER_ID.test(String(loginSessionId))) {
      result = await rpc(admin, 'myops_login_end', { p_id: loginSessionId, p_user_id: userId, p_reason: why });
    } else {
      result = await rpc(admin, 'myops_login_end_all', { p_user_id: userId, p_reason: why });
    }
    if (!revocationSucceeded(result)) throw new Error('app_access_revocation_failed');
    return true;
  }

  function traceRedeem(req, stage, status) {
    if (env.VERCEL_ENV !== 'preview' || env.MYOPS_ENVIRONMENT !== 'staging') return;
    const raw = req.headers['x-vercel-id'];
    const requestId = typeof raw === 'string' && /^(?:[a-z0-9]+:{1,2})+[a-z0-9]+-\d{13}-[a-f0-9]{12}$/i.test(raw) ? raw : null;
    console.warn('myops_redeem_trace', { requestId, stage, status });
  }

  async function authenticate(req, res, endpoint) {
    if (endpoint === 'redeem') traceRedeem(req, 'authentication_entry', null);
    let context;
    try {
      context = requestContext(req, res, env, now);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ error: 'Invalid request.' });
    }
    if (context.done) { if (endpoint === 'redeem') traceRedeem(req, 'request_context_rejected', res.statusCode ?? null); return context.done; }
    const { appId, timestamp, nonce, signature, body, reply, ip } = context;
    const admin = client();
    if (!admin) return reply(503, { error: 'Application access is not configured.' });
    const ipAllowed = await permitRate(admin, `${endpoint}:ip:${ip}`, endpoint === 'redeem' ? 30 : 120, 60);
    if (!ipAllowed) return reply(429, { error: 'Please wait before trying again.' });
    const clientData = await rpc(admin, 'myops_get_app_client', { p_app_id: appId });
    if (!clientData?.enabled) { if (endpoint === 'redeem') traceRedeem(req, 'app_client_rejected', 401); return reply(401, { error: 'Application request is not authorized.' }); }
    const keyVersion = req.headers['x-myops-key-version'];
    let publicKey = keyVersion === 'next' ? clientData.public_key_next : keyVersion === 'current' ? clientData.public_key_current : null;
    if (keyVersion === 'staging-extra'
        && env.VERCEL_ENV === 'preview'
        && env.MYOPS_ENVIRONMENT === 'staging'
        && project === 'https://wengxxiqwtosirealghx.supabase.co'
        && env.MYOPS_OPSFLOW_STAGING_EXTRA_KEY === 'true'
        && appId === 'opsflow' && clientData.product_slug === 'opsflow'
        && organizationBindingEnabled(env, 'opsflow')) {
      publicKey = await rpc(admin, 'myops_get_opsflow_staging_extra_key', {});
    }
    const path = `/api/app/${endpoint}`;
    const message = canonicalRequest('POST', path, appId, String(keyVersion), timestamp, nonce, body);
    if (!verifyAppSignature(publicKey, signature, message)) {
      if (endpoint === 'redeem') traceRedeem(req, 'signature_rejected', 401);
      return reply(401, { error: 'Application request is not authorized.' });
    }
    const appAllowed = await permitRate(admin, `${endpoint}:app:${appId}`, endpoint === 'redeem' ? 100 : 600, 60);
    if (!appAllowed) return reply(429, { error: 'Please wait before trying again.' });
    const nonceHash = createHash('sha256').update(`${appId}:${nonce}`).digest('hex');
    const nonceAccepted = await rpc(admin, 'myops_record_app_nonce', {
      p_app_id: appId, p_nonce_hash: nonceHash,
    });
    if (!nonceAccepted) { if (endpoint === 'redeem') traceRedeem(req, 'nonce_rejected', 401); return reply(401, { error: 'Application request is not authorized.' }); }
    if (keyVersion === 'staging-extra') {
      console.info('myops_staging_signing_key_accepted', { appId, endpoint, keyVersion });
    }
    if (endpoint === 'redeem') traceRedeem(req, 'authentication_passed', 200);
    return { admin, appId, clientData, body, reply };
  }

  async function redeem(req, res) {
    if (env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging') {
      res.setHeader('x-myops-preview-redemption', 'central');
    }
    traceRedeem(req, 'handler_entry', null);
    let auth;
    try {
      auth = await authenticate(req, res, 'redeem');
      if (!auth || typeof auth.statusCode === 'number') return auth;
      const { admin, appId, clientData, body, reply } = auth;
      if (Object.keys(body).length !== 1 || typeof body.ticket !== 'string' || !TICKET.test(body.ticket)) {
        return reply(400, { error: 'Invalid request.' });
      }
      const bound = organizationBindingEnabled(env, clientData.product_slug);
      const redeemed = await rpc(admin, bound ? 'myops_redeem_org_app_ticket' : 'myops_redeem_app_ticket', {
        p_app_id: appId, p_ticket_hash: hashTicket(body.ticket),
      });
      if (!redeemed || redeemed.status !== 'redeemed'
          || redeemed.product_slug !== clientData.product_slug
          || typeof redeemed.user_id !== 'string' || typeof redeemed.session_id !== 'string'
          || (bound && !SESSION_ID.test(redeemed.organization_id || ''))) {
        traceRedeem(req, 'ticket_rejected', 401);
        return reply(401, { error: 'Launch ticket is invalid or expired.' });
      }
      const entitled = bound
        ? await loadOrganizationEntitlement(admin, redeemed.user_id, redeemed.organization_id, clientData.product_slug, now(), env)
        : await entitlementResolver(admin, redeemed.user_id, now(), env).then(products => products ? products[clientData.product_slug] === 'active' : null);
      if (!entitled) {
        traceRedeem(req, entitled === false ? 'entitlement_denied' : 'entitlement_unavailable', entitled === false ? 403 : 503);
        await rpc(admin, 'myops_revoke_app_session', {
          p_session_id: redeemed.session_id, p_reason: 'entitlement_denied',
        });
        // Lookup failure is not a denial: tell the app to retry with a new launch.
        return entitled === false ? reply(403, { error: 'Application access is not authorized.' })
          : reply(503, { error: 'Application access could not be verified.' });
      }
      const onboardingProfile = receivesCentralLabels(clientData.product_slug, env)
        ? await loadAppProfile(admin, redeemed.user_id) : undefined;
      const allowFinanceUatProvisioning = bound && clientData.product_slug === 'opsfinance'
        && env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
        && redeemed.user_id === env.MYOPS_FINANCE_UAT_PROVISION_USER_ID
        && redeemed.organization_id === env.MYOPS_FINANCE_UAT_PROVISION_ORGANIZATION_ID;
      const allowFlowUatProvisioning = bound && opsflowStaffProvisioningAllowed(env, {
        userId: redeemed.user_id, organizationId: redeemed.organization_id,
        product: clientData.product_slug, now: now(),
      }, entitled);
      const allowOpspsUatProvisioning = bound && clientData.product_slug === 'opsp'
        && env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
        && env.MYOPS_OPSPS_PROVISIONING_READY === 'true'
        && redeemed.user_id === env.MYOPS_OPSPS_UAT_PROVISION_USER_ID
        && redeemed.organization_id === env.MYOPS_OPSPS_UAT_PROVISION_ORGANIZATION_ID;
      traceRedeem(req, 'redemption_succeeded', 200);
      return reply(200, {
        session_id: redeemed.session_id,
        user_ref: userRef(env.MYOPS_APP_USER_REF_SECRET, appId, redeemed.user_id),
        product: clientData.product_slug,
        ...(bound ? { organization_id: redeemed.organization_id } : {}),
        ...(allowFlowUatProvisioning ? { uat_workspace_role: 'staff' } : {}),
        ...(onboardingProfile !== undefined ? { onboarding_profile: (allowFinanceUatProvisioning || allowFlowUatProvisioning || allowOpspsUatProvisioning) && onboardingProfile
          ? { ...onboardingProfile, uat_workspace_provisioning: true } : onboardingProfile } : {}),
        idle_seconds: APP_IDLE_MS / 1000,
        max_session_seconds: APP_MAX_SESSION_MS / 1000,
      });
    } catch {
      return res.status(503).json({ error: 'Application access could not be verified.' });
    }
  }

  async function entitlement(req, res) {
    let auth;
    try {
      auth = await authenticate(req, res, 'entitlement');
      if (!auth || typeof auth.statusCode === 'number') return auth;
      const { admin, appId, clientData, body, reply } = auth;
      const bound = organizationBindingEnabled(env, clientData.product_slug);
      if (Object.keys(body).some((key) => !['session_id', 'product', 'sensitive', 'activity', 'profile', ...(bound ? ['organization_id'] : [])].includes(key))
          || (bound && (typeof body.organization_id !== 'string' || !SESSION_ID.test(body.organization_id)))
          || !SESSION_ID.test(body.session_id || '') || body.product !== clientData.product_slug
          || (body.sensitive !== undefined && typeof body.sensitive !== 'boolean')
          || (body.activity !== undefined && typeof body.activity !== 'boolean')
          || (body.profile !== undefined && typeof body.profile !== 'boolean')
          || (body.sensitive === true && body.activity !== true)) {
        return reply(400, { error: 'Invalid request.' });
      }
      const appSession = await rpc(admin, bound ? 'myops_validate_org_app_session' : 'myops_validate_app_session', {
        p_session_id: body.session_id, p_app_id: appId, p_product_slug: body.product,
        p_touch: !bound && body.activity === true,
      });
      if (!appSession?.active || typeof appSession.user_id !== 'string') {
        return reply(403, { entitled: false, session_active: false });
      }
      if (bound) {
        if (appSession.organization_id !== body.organization_id.toLowerCase()) {
          return reply(403, { entitled: false, session_active: false });
        }
        const entitled = await loadOrganizationEntitlement(admin, appSession.user_id, appSession.organization_id, body.product, now(), env);
        if (entitled === null) return reply(503, { entitled: false, error: 'Application access could not be verified.' });
        if (!entitled) {
          await rpc(admin, 'myops_revoke_app_session', { p_session_id: body.session_id, p_reason: 'entitlement_revoked' });
          return reply(403, { entitled: false, session_active: false });
        }
        if (body.activity === true) {
          const refreshed = await rpc(admin, 'myops_validate_org_app_session', {
            p_session_id: body.session_id, p_app_id: appId, p_product_slug: body.product, p_touch: true,
          });
          if (!refreshed?.active || refreshed.organization_id !== appSession.organization_id) {
            return reply(403, { entitled: false, session_active: false });
          }
        }
        return reply(200, {
          entitled: true, session_active: true, organization_id: appSession.organization_id,
          ...entitled, checked_at: new Date(now()).toISOString(),
          ...(body.profile === true ? { central_profile: await loadCentralProfile(admin, appSession.user_id) } : {}),
          ...(body.product === 'opsflow' && body.sensitive === true ? { onboarding_profile: await loadAppProfile(admin, appSession.user_id) } : {}),
        });
      }
      const snapshot = entitlementResolver === loadCurrentEntitlements
        ? await loadEntitlementSnapshot(admin, appSession.user_id, now(), env) : null;
      const products = entitlementResolver === loadCurrentEntitlements
        ? snapshot?.products : await entitlementResolver(admin, appSession.user_id, now(), env);
      // Unknown state (lookup failed): deny this request but keep the session for a later retry.
      if (!products) return reply(503, { entitled: false, error: 'Application access could not be verified.' });
      const entitled = products[body.product] === 'active';
      if (!entitled) {
        await rpc(admin, 'myops_revoke_app_session', {
          p_session_id: body.session_id, p_reason: 'entitlement_revoked',
        });
        return reply(403, { entitled: false, session_active: false });
      }
      let mode = { access_mode:'paid' };
      if(trialAppsForEnvironment(env).includes(body.product)) {
        const paid = snapshot ? snapshot.paidProducts
          : await entitlementResolver(admin,appSession.user_id,now(),{...env,MYOPS_ENABLE_STAGING_TRIAL_ACCESS:'false'});
        if(!paid) return reply(503,{entitled:false,error:'Application access could not be verified.'});
        if(paid[body.product]!=='active') {
          const trial = snapshot ? snapshot.trial : await loadEligibleTrial(admin,appSession.user_id,now(),env);
          if(!trial) return reply(403,{entitled:false,session_active:false});
          mode={access_mode:'trial',trial:{id:trial.id,expires_at:trial.expires_at,policy_version:trial.policy_version}};
        }
      }
      return reply(200, { entitled: true, session_active: true, ...mode, checked_at: new Date(now()).toISOString(),
        ...(body.profile === true ? { central_profile: await loadCentralProfile(admin, appSession.user_id) } : {}),
        ...(body.product === 'opsflow' && body.sensitive === true ? { onboarding_profile: await loadAppProfile(admin, appSession.user_id) } : {}) });
    } catch {
      return res.status(503).json({ error: 'Application access could not be verified.' });
    }
  }

  async function trialQuota(req, res) {
    // Trial integration remains staging-only until all apps enforce the contract.
    if (env.VERCEL_ENV !== 'preview' || env.MYOPS_ENVIRONMENT !== 'staging') return res.status(404).json({ error: 'Not available.' });
    try {
      const auth = await authenticate(req, res, 'trial-quota');
      if (!auth || typeof auth.statusCode === 'number') return auth;
      const { admin, appId, clientData, body, reply } = auth;
      if (Object.keys(body).length !== 4 || Object.keys(body).some(key => !['session_id','product','feature','operation_id'].includes(key))
          || !SESSION_ID.test(body.session_id || '') || !SESSION_ID.test(body.operation_id || '')
          || body.product !== clientData.product_slug || typeof body.feature !== 'string' || body.feature.length > 64) return reply(400, { error: 'Invalid request.' });
      const session = await rpc(admin, 'myops_validate_app_session', { p_session_id: body.session_id, p_app_id: appId, p_product_slug: body.product, p_touch: false });
      if (!session?.active || !USER_ID.test(session.user_id || '')) return reply(403, { allowed: false });
      const bound = await admin.from('myops_app_sessions').select('user_id,login_session_id').eq('id',body.session_id).eq('app_id',appId).eq('product_slug',body.product).maybeSingle();
      if (bound.error) return reply(503, { allowed:false });
      if (!bound.data || bound.data.user_id !== session.user_id) return reply(403, { allowed:false });
      const result = await consumeVerifiedTrialQuota(admin, { active:true, userId:session.user_id, loginSessionId:bound.data.login_session_id, product:body.product },body.feature,body.operation_id);
      return reply(result.allowed ? 200 : result.reason === 'unavailable' ? 503 : 403,result);
    } catch { return res.status(503).json({ allowed:false }); }
  }

  return { issueTicket, startLogin, touchLogin, loginLive, processRevocations, queueRevocation, pendingRevocations, revokeUserSessions, redeem, entitlement, trialQuota };
}
