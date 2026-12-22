import { trialAction } from './trial-activation.js';
import { serverServiceKey } from './service-key.js';
import { loadEligibleTrial, trialAppsForEnvironment } from './trial-access.js';
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { profileFields, descriptiveProfile } from './profile-fields.js';
import { changeProfileLogo, decodeLogo, ownedLogoPath, profileLogoUrl } from './profile-logo.js';
import { commercialGateApplies, isCommerciallyReleased, commercialCatalog, unreleasedProductStates } from './commercial-availability.js';
import { createAppAccess, loadCurrentEntitlements, organizationBindingEnabled } from './app-access.js';
import { createPayments, paymentGateway } from './payments.js';
import { PRODUCT_SLUGS, hasLifetime, resolveProductStates, isPlatformAdmin } from './entitlements.js';

const SESSION = '__Host-myops-access';
const REFRESH = '__Host-myops-refresh';
const REFRESH_LEAD_SECONDS = 120;

function sealRefresh(secret, loginId, expires, token) {
  const body = `${loginId}.${expires}.${Buffer.from(token).toString('base64url')}`;
  return `${body}.${createHmac('sha256', secret).update('web-refresh:' + body).digest('base64url')}`;
}

function readRefresh(secret, value, loginId) {
  if (typeof value !== 'string' || value.length > 3000) return null;
  const [id, expires, encoded, signature, extra] = value.split('.');
  if (extra !== undefined || id !== loginId || !/^\d{1,12}$/.test(expires || '')
      || !/^[\w-]+$/.test(encoded || '') || !signature) return null;
  const token = Buffer.from(encoded, 'base64url').toString();
  const expected = Buffer.from(sealRefresh(secret, id, Number(expires), token));
  const actual = Buffer.from(value);
  return expected.length === actual.length && timingSafeEqual(expected, actual)
    ? { token, expires: Number(expires) } : null;
}
const VERIFIER = '__Host-myops-pkce';
const ACTIVITY = '__Host-myops-activity';
const IDENTITY = '__Host-myops-identity';
const PENDING = '__Host-myops-revoke';
const LOGIN = '__Host-myops-login';
const PENDING_MAX_MS = 24 * 60 * 60 * 1000;
export const INACTIVITY_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
import { projectForEnvironment, PRODUCTION_PROJECT, STAGING_PROJECT } from './project.js';

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    try { return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))]; }
    catch { return ['', '']; }
  }));
}

export function signActivity(secret, timestamp) {
  const value = String(timestamp);
  return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`;
}

// The activity cookie is HMAC-signed so the browser cannot extend its own session.
function activityValid(secret, cookie, now) {
  if (typeof cookie !== 'string') return false;
  const [value, mac, extra] = cookie.split('.');
  if (extra !== undefined || !/^\d{1,15}$/.test(value || '') || !mac) return false;
  const expected = Buffer.from(signActivity(secret, value));
  const actual = Buffer.from(cookie);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false;
  const age = now - Number(value);
  return age >= 0 && age <= INACTIVITY_MS;
}

// Server-signed identity bound to the verified login. It lets logout/expiry revoke app access
// even after the Supabase access token has expired; the browser cannot forge or retarget it.
export function signIdentity(secret, userId, issuedAt) {
  const value = `${userId}.${issuedAt}`;
  return `${value}.${createHmac('sha256', secret).update(`identity:${value}`).digest('base64url')}`;
}

export function verifiedIdentity(secret, cookie, now) {
  if (typeof cookie !== 'string' || cookie.length > 200) return null;
  const [userId, issuedAt, mac, extra] = cookie.split('.');
  if (extra !== undefined || !/^[A-Za-z0-9-]{1,64}$/.test(userId || '') || !/^\d{1,15}$/.test(issuedAt || '') || !mac) return null;
  const expected = Buffer.from(signIdentity(secret, userId, issuedAt));
  const actual = Buffer.from(cookie);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const age = now - Number(issuedAt);
  return age >= 0 && age <= INACTIVITY_MS ? userId : null;
}

// Server-signed pointer to this browser's durable login-session record. It carries no authority by
// itself: every use is re-checked in the database (live, unexpired, owned by the verified user).
export function signLogin(secret, userId, loginSessionId, issuedAt) {
  const value = `${userId}.${loginSessionId}.${issuedAt}`;
  return `${value}.${createHmac('sha256', secret).update(`login:${value}`).digest('base64url')}`;
}

export function verifiedLogin(secret, cookie, now) {
  if (typeof cookie !== 'string' || cookie.length > 300) return null;
  const [userId, loginSessionId, issuedAt, mac, extra] = cookie.split('.');
  if (extra !== undefined || !/^[A-Za-z0-9-]{1,64}$/.test(userId || '') || !UUID.test(loginSessionId || '')
      || !/^\d{1,15}$/.test(issuedAt || '') || !mac) return null;
  const expected = Buffer.from(signLogin(secret, userId, loginSessionId, issuedAt));
  const actual = Buffer.from(cookie);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const age = now - Number(issuedAt);
  return age >= 0 ? { userId, loginSessionId } : null;
}

// A server-signed marker that app-session revocation for this verified user has not yet succeeded.
// It is only ever created from an identity the server already proved, and is retried until it succeeds.
export function signPending(secret, userId, issuedAt) {
  const value = `${userId}.${issuedAt}`;
  return `${value}.${createHmac('sha256', secret).update(`pending:${value}`).digest('base64url')}`;
}

export function verifiedPending(secret, cookie, now) {
  if (typeof cookie !== 'string' || cookie.length > 200) return null;
  const [userId, issuedAt, mac, extra] = cookie.split('.');
  if (extra !== undefined || !/^[A-Za-z0-9-]{1,64}$/.test(userId || '') || !/^\d{1,15}$/.test(issuedAt || '') || !mac) return null;
  const expected = Buffer.from(signPending(secret, userId, issuedAt));
  const actual = Buffer.from(cookie);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const age = now - Number(issuedAt);
  return age >= 0 && age <= PENDING_MAX_MS ? userId : null;
}

const WORKER_TIMEOUT_MS = Number(process.env.MYOPS_REVOCATION_TIMEOUT_MS || 15000);
const WORKER_RATE_LIMIT_WINDOW_MS = Number(process.env.MYOPS_WORKER_RATE_LIMIT_WINDOW_MS || 60000);
const WORKER_RATE_LIMIT_MAX = Number(process.env.MYOPS_WORKER_RATE_LIMIT_MAX || 20);
const WORKER_RATE_LIMIT_STORE = globalThis.__myops_worker_rate_limit || (globalThis.__myops_worker_rate_limit = new Map());

export function verifyWorkerSecret(secret, token) {
  if (typeof secret !== 'string' || secret.length === 0 || typeof token !== 'string' || token.length === 0) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(token);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export function enforceWorkerRateLimit({ env = {}, headers = {}, now = Date.now, key = 'worker' } = {}) {
  const windowMs = Number(env.MYOPS_WORKER_RATE_LIMIT_WINDOW_MS || WORKER_RATE_LIMIT_WINDOW_MS);
  const maxRequests = Number(env.MYOPS_WORKER_RATE_LIMIT_MAX || WORKER_RATE_LIMIT_MAX);
  const source = typeof headers['x-forwarded-for'] === 'string' && headers['x-forwarded-for']
    ? headers['x-forwarded-for'].split(',')[0].trim()
    : (typeof headers['x-real-ip'] === 'string' ? headers['x-real-ip'] : 'unknown');
  const limiterKey = `${key}:${source}`;
  const bucket = WORKER_RATE_LIMIT_STORE.get(limiterKey) || { count: 0, resetAt: now() + Math.max(windowMs, 1000) };
  const timestamp = now();
  if (timestamp >= bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = timestamp + Math.max(windowMs, 1000);
  }
  if (bucket.count >= Math.max(maxRequests, 1)) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000));
    return { ok: false, retryAfter, limit: Math.max(maxRequests, 1), key: limiterKey, windowMs: Math.max(windowMs, 1000) };
  }
  bucket.count += 1;
  WORKER_RATE_LIMIT_STORE.set(limiterKey, bucket);
  return { ok: true, retryAfter: 0, limit: Math.max(maxRequests, 1), key: limiterKey, windowMs: Math.max(windowMs, 1000) };
}

export function parseWorkerAuthorization(env, headers = {}) {
  const secret = env.MYOPS_CRON_SECRET;
  const provided = typeof headers['x-myops-cron-secret'] === 'string'
    ? headers['x-myops-cron-secret']
    : (typeof headers.authorization === 'string' && /^Bearer\s+/i.test(headers.authorization)
      ? headers.authorization.replace(/^Bearer\s+/i, '').trim()
      : '');
  if (typeof secret !== 'string' || secret.length < 16 || typeof provided !== 'string' || provided.length === 0) {
    return { ok: false, reason: 'missing' };
  }
  if (!verifyWorkerSecret(secret, provided)) return { ok: false, reason: 'invalid' };
  return { ok: true, token: provided };
}

export async function runRevocationWorker({ env, headers = {}, body = {}, appAccess, reply, now = Date.now }) {
  if (!appAccess || typeof appAccess.processRevocations !== 'function') {
    return reply(503, { error: 'Revocation worker is unavailable.' });
  }
  const rateLimit = enforceWorkerRateLimit({ env, headers, now, key: 'worker' });
  if (!rateLimit.ok) {
    return reply(429, { error: 'Too many worker requests. Try again later.', retry_after_seconds: rateLimit.retryAfter });
  }
  const auth = parseWorkerAuthorization(env, headers);
  if (!auth.ok) {
    return reply(401, { error: 'Authentication required.' });
  }
  const batch = Number.isInteger(body?.batch) ? Math.min(Math.max(body.batch, 1), 1000) : 200;
  const timeoutMs = Number(env.MYOPS_REVOCATION_TIMEOUT_MS || WORKER_TIMEOUT_MS);
  const boundedMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 60000) : WORKER_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), boundedMs);
  try {
    const metrics = await appAccess.processRevocations({ batch, signal: controller.signal });
    if (controller.signal.aborted) {
      return reply(504, { error: 'Revocation worker timed out.' });
    }
    if (!metrics || typeof metrics !== 'object') {
      return reply(503, { error: 'Revocation worker is unavailable.' });
    }
    const safeNumber = (value, fallback = 0) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const payload = {
      ok: true,
      processed: safeNumber(metrics.processed ?? metrics.retried, 0),
      retried: safeNumber(metrics.retried, 0),
      retry_failed: safeNumber(metrics.retry_failed, 0),
      expired_logins: safeNumber(metrics.expired_logins, 0),
      revoked_app_sessions: safeNumber(metrics.revoked_app_sessions, 0),
      revoked_tickets: safeNumber(metrics.revoked_tickets, 0),
      deleted_logins: safeNumber(metrics.deleted_logins, 0),
      queued: safeNumber(metrics.queued, 0),
      status: typeof metrics.status === 'string' && metrics.status.length ? metrics.status : 'ok',
    };
    return reply(200, payload);
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError' || String(error?.message || '').includes('timeout')) {
      return reply(504, { error: 'Revocation worker timed out.' });
    }
    return reply(503, { error: 'Revocation worker is unavailable.' });
  } finally {
    clearTimeout(timer);
  }
}

export { PRODUCT_SLUGS, hasLifetime, resolveProductStates };
const SLUG = /^[a-z0-9_]{1,32}$/;


async function loadEntitlements(client, userId, now, env = {}, clientFactory = createClient) {
  const project = projectForEnvironment(env);
  const stagingKey = env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
    ? serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, project)
    : null;
  if (stagingKey) {
    // Subscription rows remain private to organization admins. Resolve only the verified user's access server-side.
    const admin = clientFactory(project, stagingKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const [products, lifetime] = await Promise.all([
      loadCurrentEntitlements(admin, userId, now, env),
      client.from('myops_lifetime_entitlements').select('user_id,scope,status').eq('user_id', userId),
    ]);
    return products ? { products, lifetime: hasLifetime(userId, lifetime.error ? [] : lifetime.data || []) } : null;
  }
  const [catalog, subscriptions, grants, lifetime] = await Promise.all([
    client.from('myops_products').select('slug,launch_status'),
    client.from('myops_subscriptions').select('personal_user_id,organization_id,product_slug,is_complete_bundle,status,current_period_end'),
    client.from('myops_app_grants').select('organization_id,product_slug').eq('user_id', userId),
    client.from('myops_lifetime_entitlements').select('user_id,scope,status').eq('user_id', userId),
  ]);
  if (catalog.error || subscriptions.error || grants.error) return null;
  // A failed lifetime read fails closed (no lifetime), e.g. before the Phase 3 SQL is approved.
  const rows = lifetime.error ? [] : lifetime.data || [];
  // Company membership must be checked server-side: browser RLS hides other members.
  const trialProject=projectForEnvironment(env);
  const trialKey=trialAppsForEnvironment(env).length ? serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY,trialProject) : null;
  const trial=trialKey ? await loadEligibleTrial(createClient(trialProject,trialKey,{auth:{persistSession:false,autoRefreshToken:false}}),userId,now,env) : null;
  return {
    products: resolveProductStates({ userId, catalog: commercialCatalog(catalog.data || [], env), subscriptions: subscriptions.data || [], grants: grants.data || [], lifetime: rows, platformAdmin: isPlatformAdmin(userId, env), trial, trialApps:trialAppsForEnvironment(env), now }),
    lifetime: hasLifetime(userId, rows),
  };
}

async function loadProductStates(client, userId, now, env, clientFactory) {
  return (await loadEntitlements(client, userId, now, env, clientFactory))?.products ?? null;
}

function profileFrom(user) {
  const metadata = user.user_metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const displayName = metadata.display_name;
  const accountType = metadata.account_type;
  if (typeof displayName !== 'string' || !displayName.trim()
      || !['personal', 'business'].includes(accountType)) return null;
  return { display_name: displayName.trim(), account_type: accountType,
    ...descriptiveProfile(metadata) };
}

// Explicit allowlist: never log arbitrary upstream strings, messages or error objects.
const SIGNUP_ERROR_CODES = new Set([
  'unexpected_failure', 'validation_failed', 'bad_json', 'signup_disabled',
  'email_provider_disabled', 'provider_disabled', 'weak_password', 'user_already_exists',
  'email_exists', 'email_address_not_authorized', 'email_address_invalid',
  'over_request_rate_limit', 'over_email_send_rate_limit', 'captcha_failed',
  'hook_timeout', 'hook_timeout_after_retry', 'hook_payload_over_size_limit',
  'hook_payload_invalid_content_type', 'request_timeout',
]);

export function createAuthHandler({ env = process.env, clientFactory = createClient, appAccessFactory = createAppAccess, transport = fetch, now = Date.now,
  diagnostic = (entry) => console.warn(JSON.stringify(entry)) } = {}) {
  const PROJECT = projectForEnvironment(env);
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reply = (status, body) => res.status(status).json(body);
    // Official-domain login requires an explicit deployment opt-in. Never trust a caller's host.
    const production = env.VERCEL_ENV === 'production';
    if (env.VERCEL_ENV !== 'preview' && !(production && env.MYOPS_ENABLE_PRODUCTION_AUTH === 'true')) {
      return reply(404, { error: 'Authentication is not enabled for this deployment.' });
    }
    const origin = production ? 'https://www.myops.com.my'
      : env.VERCEL_BRANCH_URL ? `https://${env.VERCEL_BRANCH_URL}` : '';
    if (!origin || req.headers.host !== new URL(origin).host) {
      return reply(403, { error: 'Use the trusted MYOPS website URL.' });
    }
    if (req.method !== 'POST') return reply(405, { error: 'Method not allowed.' });
    // All operations, including anonymous login/signup, require same-origin JSON POST.
    if (req.headers.origin !== origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return reply(403, { error: 'Request rejected.' });
    }
    const secret = env.MYOPS_SESSION_SECRET;
    if (env.VITE_SUPABASE_URL !== PROJECT || !env.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')
        || typeof secret !== 'string' || secret.length < 32) {
      return reply(503, { error: 'Preview authentication is not configured. Ask the owner to set both Supabase variables and MYOPS_SESSION_SECRET for this Preview branch and redeploy.' });
    }
    const saved = cookies(req);
    const writes = new Map();
    const setCookie = (name, value, age) => {
      writes.set(name, `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax${age === undefined ? '' : `; Max-Age=${age}`}`);
      res.setHeader('Set-Cookie', [...writes.values()]);
    };
    const memory = {};
    // SDK requires persistSession for custom verifier storage. Sessions stay request-local;
    // The verifier crosses requests separately from the protected browser refresh cookie.
    const storage = {
      getItem: (key) => key.endsWith('-code-verifier') ? saved[VERIFIER] || null : memory[key] || null,
      setItem: (key, value) => {
        if (key.endsWith('-code-verifier')) setCookie(VERIFIER, value, 3600);
        else memory[key] = value;
      },
      removeItem: (key) => {
        if (key.endsWith('-code-verifier')) setCookie(VERIFIER, '', 0);
        else delete memory[key];
      },
    };
    const client = clientFactory(PROJECT, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage },
      ...(saved[SESSION] ? { global: { headers: { Authorization: `Bearer ${saved[SESSION]}` } } } : {}),
    });
    const touch = () => setCookie(ACTIVITY, signActivity(secret, now()), INACTIVITY_MS / 1000);
    const cookieIdentity = () => verifiedIdentity(secret, saved[IDENTITY], now());
    const clearAll = () => [SESSION, REFRESH, ACTIVITY, IDENTITY, LOGIN, VERIFIER].forEach((name) => setCookie(name, '', 0));
    const saveSession = async (session, access, provisionWorkspace = false, report = () => {}) => {
      if (!session?.access_token) { report('session_token_missing'); return false; }
      const { data, error } = await client.auth.getUser(session.access_token);
      if (error) { report('session_user_failed'); return false; }
      if (!data.user?.email_confirmed_at) { report('session_email_unconfirmed'); return false; }
      const ttl = Math.min(3600, Math.floor(session.expires_at - Date.now() / 1000));
      if (!(ttl > 0)) { report('session_ttl_invalid'); return false; }
      if (session.access_token.length > 3500) { report('session_token_oversize'); return false; }
      const productionProvisioning = production && env.MYOPS_ENVIRONMENT === 'production'
        && PROJECT === PRODUCTION_PROJECT && env.MYOPS_ENABLE_PRODUCTION_WORKSPACE_PROVISIONING === 'true';
      if (provisionWorkspace && (PROJECT === STAGING_PROJECT || productionProvisioning)) {
        const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, PROJECT);
        if (!key) throw new Error('Workspace provisioning unavailable');
        const admin = clientFactory(PROJECT, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: workspaceResult, error: workspaceError } = await admin.rpc('myops_ensure_customer_workspace', { p_user_id: data.user.id });
        if (workspaceError || (productionProvisioning && !['created', 'existing'].includes(workspaceResult))) {
          throw new Error('Workspace provisioning unavailable');
        }
      }
      setCookie(SESSION, session.access_token, ttl);
      setCookie(IDENTITY, signIdentity(secret, data.user.id, now()));
      // Durable server-side login record. If it cannot be created, sign-in still works but app launch
      // fails closed (no login cookie means no tickets).
      const loginSessionId = await access.startLogin(data.user.id);
      if (loginSessionId) setCookie(LOGIN, signLogin(secret, data.user.id, loginSessionId, now()));
      else setCookie(LOGIN, '', 0);
      if (loginSessionId && typeof session.refresh_token === 'string' && session.refresh_token.length < 2000) {
        setCookie(REFRESH, sealRefresh(secret, loginSessionId, session.expires_at, session.refresh_token), ttl);
      } else {
        setCookie(REFRESH, '', 0);
      }
      touch();
      return true;
    };
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!body || Array.isArray(body) || JSON.stringify(body).length > (body.action === 'profile-logo' ? 360000 : 12000)) return reply(400, { error: 'Invalid request.' });
      const { action } = body;
      const productionAppAccessEnabled = production
        && env.MYOPS_ENVIRONMENT === 'production'
        && env.MYOPS_ENABLE_PRODUCTION_APP_ACCESS === 'true';
      const liveGateway = paymentGateway(env, PROJECT);
      const productionPaymentsEnabled = production && Boolean(liveGateway?.secret
        && /^[A-Za-z0-9]{4,40}$/.test(liveGateway.category || ''));
      const productionAccountActions = ['register', 'verify_signup_otp', 'resend_signup_otp', 'login', 'forgot', 'callback', 'logout', 'session', 'account', 'reset', 'profile', 'profile-logo', 'founders'];
      if (production && !productionAccountActions.includes(action)
          && !(action === 'admin_audit' && env.MYOPS_ENABLE_PLATFORM_ADMIN === 'true')
          && !(['launch', 'launch-options'].includes(action) && productionAppAccessEnabled)
          && !(['trial_start','trial_status'].includes(action) && trialAppsForEnvironment(env).length)
          && !(action === 'checkout' && productionPaymentsEnabled)) {
        return reply(404, { error: 'This feature is not enabled.' });
      }
      if (commercialGateApplies(env) && action === 'founders') return reply(200, { available: false });
      const validEmail = typeof body.email === 'string' && body.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email);
      const validPassword = typeof body.password === 'string' && body.password.length >= 12 && body.password.length <= 128;
      const callback = `${origin}/auth/callback`;
      const payments = createPayments({ env: production ? { ...env, MYOPS_ADMIN_USER_IDS: env.MYOPS_ENABLE_PLATFORM_ADMIN === 'true' ? env.MYOPS_ADMIN_USER_IDS : '', MYOPS_SERVICE_ROLE_KEY: env.MYOPS_SERVICE_ROLE_KEY } : env, transport, adminFactory: clientFactory, project: PROJECT });
      const appAccessEnv = production && !productionAppAccessEnabled ? { ...env, MYOPS_ENVIRONMENT: undefined } : env;
      const appAccess = appAccessFactory({ env: appAccessEnv, adminFactory: clientFactory, now, project: PROJECT });
      // Revocation targets only identities proven by the server (signed cookie or verified token).
      // Revokes app access for every verified id plus any unresolved pending id. A failure is never
      // reported as success: it leaves a signed pending marker and a durable server-side queue so later
      // requests can retry even after cookie loss or a restart.
      // A verified login cookie narrows revocation to this browser's login session; password reset and
      // retries of an earlier failure are user-wide (a superset, never weaker).
      const settleRevocation = async (reason, ...ids) => {
        const currentLogin = verifiedLogin(secret, saved[LOGIN], now());
        const pending = verifiedPending(secret, saved[PENDING], now());
        const jobs = new Map();
        for (const id of [...ids, currentLogin?.userId].filter(Boolean)) {
          jobs.set(id, currentLogin && currentLogin.userId === id && reason !== 'password_reset'
            ? { loginSessionId: currentLogin.loginSessionId, reason } : { reason });
        }
        if (pending) jobs.set(pending, { reason: jobs.get(pending)?.reason ?? 'logout' });
        const targets = [...jobs.keys()].filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id));
        const results = await Promise.allSettled(targets.map((id) => appAccess.revokeUserSessions(id, jobs.get(id))));
        const failed = [];
        for (const [index, id] of targets.entries()) {
          const result = results[index];
          const noOpSuccess = appAccessFactory === createAppAccess && ['logout', 'password_reset'].includes(reason)
            && result.status === 'fulfilled' && result.value === false;
          const okay = noOpSuccess || (result.status === 'fulfilled' && (result.value === true || result.value === 't'
            || (typeof result.value === 'number' && Number.isInteger(result.value) && result.value >= 0)));
          if (result.status === 'rejected' || (!okay || result.value === false || result.value === null || result.value === undefined) && !noOpSuccess) {
            failed.push(id);
          }
        }
        if (failed.length) {
          for (const id of failed) {
            const job = jobs.get(id) || { reason: 'logout' };
            if (typeof appAccess.queueRevocation === 'function') {
              await appAccess.queueRevocation(id, {
                loginSessionId: job.loginSessionId ?? null,
                reason: job.reason ?? 'logout',
              });
            }
          }
          setCookie(PENDING, signPending(secret, failed[0], now()), PENDING_MAX_MS / 1000);
        } else if (saved[PENDING]) {
          setCookie(PENDING, '', 0);
        }
        return failed.length === 0;
      };
      const identityUser = cookieIdentity();
      const sessionLogin = verifiedLogin(secret, saved[LOGIN], now());
      const durablePending = identityUser && typeof appAccess.pendingRevocations === 'function'
        ? await appAccess.pendingRevocations(identityUser, sessionLogin?.loginSessionId ?? null)
        : null;
      if (durablePending === null && identityUser && typeof appAccess.pendingRevocations === 'function') {
        return reply(503, { error: 'Session validation is temporarily unavailable. Try again shortly.' });
      }
      // Retry an earlier failed revocation on every request, before anything else can start a session.
      const pendingUser = verifiedPending(secret, saved[PENDING], now()) || (durablePending?.length ? identityUser : null);
      const pendingCleared = pendingUser ? await settleRevocation('logout', pendingUser) : true;
      if (saved[PENDING] && !pendingUser) setCookie(PENDING, '', 0);
      if (!pendingCleared && ['login', 'callback'].includes(action)) {
        return reply(503, { error: 'Sign-in is temporarily unavailable. Try again shortly.' });
      }
      if (['register', 'profile'].includes(action) && body.companyName !== undefined
          && (typeof body.companyName !== 'string' || body.companyName.trim().length > 200)) {
        return reply(400, { error: 'Company name must be at most 200 characters.' });
      }
      if (action === 'register') {
        if (!validEmail || !validPassword || !['personal', 'business'].includes(body.accountType)
            || typeof body.displayName !== 'string' || body.displayName.trim().length < 1 || body.displayName.length > 120) {
          return reply(400, { error: 'Enter a name, valid email and 12–128 character password.' });
        }
        let details;
        try { details = profileFields(body, { requireComplete: true }); }
        catch (error) { return reply(400, { error: error.message }); }
        // Metadata is descriptive only. Never trust it for roles or authorization.
        const { data, error } = await client.auth.signUp({ email: body.email, password: body.password,
          options: { emailRedirectTo: callback, data: { display_name: body.displayName.trim(), account_type: body.accountType,
            ...details } } });
        if (!error && data?.user?.id && data.user.identities?.length > 0) {
          await payments.provisionProfile({ userId: data.user.id, displayName: body.displayName.trim(), accountType: body.accountType });
        }
        if (error) {
          const entry = {
            event: 'myops_signup_error',
            code: SIGNUP_ERROR_CODES.has(error.code) ? error.code : 'unclassified',
            status: Number.isInteger(error.status) && error.status >= 100 && error.status <= 599 ? error.status : null,
          };
          // Observability must not alter auth behavior, even if the logging sink fails.
          try { diagnostic(entry); } catch { /* No fallback that could leak error details. */ }
        }
        if (data?.session) {
          // Confirmation disabled is a configuration error, not an auto-login path.
          await client.auth.admin.signOut(data.session.access_token, 'global');
          return reply(503, { error: 'Email confirmation must be enabled before registration.' });
        }
        if (error?.status === 429) return reply(429, { error: 'Please wait before trying again.' });
        if (error) {
          // Do not echo upstream messages: they can disclose account existence or internals.
          if (error.code === 'user_already_exists') {
            return reply(200, { message: 'If registration is available for this address, check your email to confirm it in this browser. Otherwise sign in or reset your password.' });
          }
          if (error.code === 'email_address_invalid') {
            return reply(400, { error: 'Use a valid email address with a real inbox. Example and test domains are not supported.' });
          }
          if (error.code === 'weak_password') return reply(400, { error: 'Choose a stronger password with a mix of letters, numbers and symbols.' });
          if (error.code === 'signup_disabled' || error.code === 'email_provider_disabled') {
            return reply(503, { error: 'Email registration is currently unavailable. Contact the Preview owner.' });
          }
          return reply(502, { error: 'Registration could not be completed. Please try again later or contact the Preview owner.' });
        }
        return reply(200, { next: `/verify-email?email=${encodeURIComponent(body.email)}`, message: 'Enter the verification code sent to your email.' });
      }
      if (action === 'verify_signup_otp') {
        if (!validEmail || typeof body.token !== 'string' || !/^\d{6}(?:\d{2})?$/.test(body.token)) return reply(400, { error: 'Enter your email and 6- or 8-digit verification code.' });
        const { data, error } = await client.auth.verifyOtp({ email: body.email, token: body.token, type: 'signup' });
        if (error || !await saveSession(data?.session, appAccess, true)) return reply(400, { error: 'Invalid or expired verification code.' });
        return reply(200, { next: '/account' });
      }
      if (action === 'resend_signup_otp') {
        if (!validEmail) return reply(400, { error: 'Enter a valid email address.' });
        const { error } = await client.auth.resend({ type: 'signup', email: body.email, options: { emailRedirectTo: callback } });
        if (error?.status === 429) return reply(429, { error: 'Please wait before requesting another code.' });
        if (error?.status >= 500) return reply(503, { error: 'Verification email unavailable. Try again later.' });
        return reply(200, { message: 'If confirmation is pending, a new code has been sent.' });
      }
      if (action === 'login') {
        const enabled = env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging' && PROJECT === STAGING_PROJECT;
        const correlationId = enabled ? randomUUID() : null;
        const report = (code) => {
          if (!enabled) return;
          try { diagnostic({ event: 'central_login_diagnostic', code, correlationId, timestamp: new Date().toISOString() }); } catch { /* Logging must not affect authentication. */ }
        };
        report('login_handler_reached');
        if (!validEmail || typeof body.password !== 'string' || body.password.length > 128) return reply(400, { error: 'Invalid email or password.' });
        const { data, error } = await client.auth.signInWithPassword({ email: body.email, password: body.password });
        if (error) { report('provider_login_failed'); return reply(401, { error: 'Invalid credentials or email not confirmed.' }); }
        if (!await saveSession(data?.session, appAccess, true, report)) return reply(401, { error: 'Invalid credentials or email not confirmed.' });
        return reply(200, { next: '/' });
      }
      if (action === 'forgot') {
        if (!validEmail) return reply(400, { error: 'Enter a valid email address.' });
        const { error } = await client.auth.resetPasswordForEmail(body.email, { redirectTo: callback });
        if (error?.status === 429) return reply(429, { error: 'Please wait before trying again.' });
        if (error?.code === 'email_provider_disabled') {
          return reply(503, { error: 'Email recovery is currently unavailable. Contact the Preview owner.' });
        }
        if (error?.status >= 500) {
          return reply(502, { error: 'Recovery could not be completed. Please try again later or contact the Preview owner.' });
        }
        // Keep account-specific failures indistinguishable to avoid email enumeration.
        return reply(200, { message: 'If the address is registered, a recovery email will arrive. Open it in this browser.' });
      }
      if (action === 'callback') {
        if (typeof body.code !== 'string' || body.code.length > 2048 || !saved[VERIFIER]) return reply(400, { error: 'Invalid or expired link. Start again in this browser.' });
        const { data, error } = await client.auth.exchangeCodeForSession(body.code);
        setCookie(VERIFIER, '', 0);
        if (error || !await saveSession(data?.session, appAccess, data?.redirectType !== 'recovery')) {
          return reply(400, { error: 'Invalid or expired link. Start again.' });
        }
        return reply(200, { next: data.redirectType === 'recovery' ? '/account/update-password' : '/account' });
      }
      if (action === 'logout') {
        clearAll();
        let current = null;
        if (saved[SESSION]) {
          try { current = (await client.auth.getUser(saved[SESSION])).data?.user ?? null; } catch { current = null; }
        }
        const signOut = saved[SESSION]
          ? await Promise.allSettled([client.auth.admin.signOut(saved[SESSION], 'global')]) : [];
        const revoked = await settleRevocation('logout', current?.id, cookieIdentity(), verifiedLogin(secret, saved[LOGIN], now())?.userId);
        // A sign-out error for a token that is already invalid is harmless; app revocation must succeed.
        const signOutFailed = signOut.length && current
          && (signOut[0].status === 'rejected' || signOut[0].value?.error);
        if (signOutFailed || !revoked) throw new Error('logout_failed');
        return reply(200, { next: '/' });
      }
      if (action === 'revocation-worker') {
        return runRevocationWorker({ env, headers: req.headers, body, appAccess, reply });
      }
      if (action === 'founders') return reply(200, await payments.founders());
      if (!['account', 'reset', 'profile', 'profile-logo', 'session', 'launch', 'launch-options', 'checkout', 'payment_reconcile', 'admin_audit', 'trial_start', 'trial_status'].includes(action)) return reply(400, { error: 'Unknown operation.' });
      let active = false;
      const { data: identity, error: identityError } = saved[SESSION]
        ? await client.auth.getUser(saved[SESSION]) : { data: {}, error: true };
      if (saved[SESSION] && identityError && (identityError.name === 'AuthRetryableFetchError' || identityError.status >= 500 || identityError.status === 429)) {
        return reply(503, { error: 'Session validation is temporarily unavailable. Please retry.' });
      }
      const login = verifiedLogin(secret, saved[LOGIN], now());
      const loginSessionId = login && login.userId === identity.user?.id ? login.loginSessionId : null;
      const activitySigned = activityValid(secret, saved[ACTIVITY], now());
      // The signed login is a pointer only. The durable record decides idle and revocation.
      active = Boolean(saved[SESSION] && login && activitySigned);
      if (!identityError && identity.user?.email_confirmed_at && loginSessionId) {
        let durableLive = null;
        try { durableLive = await appAccess.loginLive(identity.user.id, loginSessionId); } catch { /* fail closed */ }
        if (durableLive === null) return reply(503, { error: 'Session validation is temporarily unavailable. Try again shortly.' });
        active = durableLive === true;
      } else if (!identityError) {
        active = false;
      }
      if (!active || identityError || !identity.user?.email_confirmed_at) {
        // Evidence only. The existing denial and revocation path remains unchanged.
        // Never infer expiry from an unverified JWT payload or from a generic 401.
        let verifiedExpiryReason = false;
        const providerMessage = String(identityError?.message || '');
        if (action === 'account' && body.uatExpiry === true && env.VERCEL_ENV === 'preview'
            && env.VERCEL_BRANCH_URL === 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app'
            && PROJECT === STAGING_PROJECT && active && login && cookieIdentity() === login.userId
            && [401, 403].includes(identityError?.status) && identityError?.code === 'bad_jwt'
            && /\b(?:token is expired|token has expired|jwt expired|token expired)\b/i.test(providerMessage)) {
          try { verifiedExpiryReason = await appAccess.loginLive(login.userId, login.loginSessionId) === true; }
          catch { /* Unknown session state must not be classified as expiry. */ }
        }
        const expired = Boolean(saved[SESSION] || saved[IDENTITY]);
        const knownUser = identity.user?.id;
        // A delayed anonymous probe must never erase cookies from a newer login.
        // Requests with actual expired/invalid session state still clear and revoke it.
        if (expired || saved[ACTIVITY] || saved[LOGIN]) clearAll();
        // MYOPS session ended (inactivity or expired/invalid token): app access ends with it.
        // A failed revocation stays queued (signed pending marker); it must not turn into repeated errors here.
        await settleRevocation('inactivity', knownUser, cookieIdentity(), login?.userId);
        if (action === 'session') return reply(200, { signedIn: false, ...unreleasedProductStates(env) });
        return reply(401, expired ? { error: 'Your session ended. Sign in again.', reason: verifiedExpiryReason ? 'jwt_expired' : 'inactive' } : { error: 'Sign in to continue.' });
      }
      if (action === 'account' && body.uatExpiry === true && env.VERCEL_ENV === 'preview'
          && env.VERCEL_BRANCH_URL === 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app'
          && PROJECT === STAGING_PROJECT && identity.user.email?.toLowerCase() === 'niz2620251@gmail.com') {
        // The provider has already verified this JWT. Expose only its expiry, never the credential.
        try {
          const { exp } = JSON.parse(Buffer.from(saved[SESSION].split('.')[1], 'base64url').toString());
          if (Number.isSafeInteger(exp) && exp > 0) res.setHeader('X-MYOPS-UAT-Token-Expires', String(exp));
        } catch { /* Leave expiry evidence unavailable if metadata cannot be decoded. */ }
      }
      // Passive probes must not extend the inactivity window.
      // Only genuine user activity is recorded server-side (30 s throttle); app polling never is.
      if (!(action === 'session' && body.activity === false) && action !== 'trial_status') {
        touch();
        setCookie(IDENTITY, signIdentity(secret, identity.user.id, now()));
        // Convert legacy persistent login cookies to browser-session cookies without changing their signature.
        setCookie(LOGIN, saved[LOGIN]);
        if (loginSessionId && await appAccess.touchLogin(identity.user.id, loginSessionId) === false) {
          // The durable record says this login is over (expired, swept or revoked elsewhere).
          clearAll();
          await settleRevocation('inactivity', identity.user.id);
          if (action === 'session') return reply(200, { signedIn: false, ...unreleasedProductStates(env) });
          return reply(401, { error: 'Your session ended. Sign in again.', reason: 'inactive' });
        }
      }
      if (action === 'session') {
        const refresh = loginSessionId && readRefresh(secret, saved[REFRESH], loginSessionId);
        const remaining = refresh ? refresh.expires - Math.floor(Date.now() / 1000) : 0;
        if (refresh && remaining > 0 && remaining <= REFRESH_LEAD_SECONDS) {
          const live = await appAccess.loginLive(identity.user.id, loginSessionId);
          if (live === false) return reply(401, { error: 'Your session ended. Sign in again.' });
          const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, PROJECT);
          if (live !== true || !key) return reply(503, { error: 'Session validation is temporarily unavailable.' });
          const admin = clientFactory(PROJECT, key, { auth: { persistSession: false, autoRefreshToken: false } });
          // Each valid token generation can attempt rotation once. Losing requests keep
          // their existing access token and cannot overwrite the rotated browser cookies.
          const claim = await admin.rpc('myops_check_app_rate_limit', {
            p_key_hash: createHash('sha256').update('central-web-refresh:' + loginSessionId + ':' + refresh.token).digest('hex'),
            p_limit: 1,
            p_window_seconds: 300,
          });
          if (claim.error) return reply(503, { error: 'Session renewal is temporarily unavailable.' });
          if (claim.data === true) {
            const renewalClient = clientFactory(PROJECT, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
              auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
            });
            const renewed = await renewalClient.auth.refreshSession({ refresh_token: refresh.token });
            const next = renewed.data?.session;
            const ttl = Math.min(3600, Math.floor((next?.expires_at ?? 0) - Date.now() / 1000));
            if (renewed.error || !next?.access_token || next.access_token.length > 3500 ||
                !next.refresh_token || next.refresh_token.length >= 2000 || ttl <= 0) {
              return reply(503, { error: 'Session renewal failed. Sign in again if your session expires.' });
            }
            const verified = await renewalClient.auth.getUser(next.access_token);
            if (verified.error || verified.data?.user?.id !== identity.user.id ||
                !verified.data.user.email_confirmed_at ||
                await appAccess.loginLive(identity.user.id, loginSessionId) !== true) {
              return reply(401, { error: 'Your session ended. Sign in again.' });
            }
            setCookie(SESSION, next.access_token, ttl);
            setCookie(REFRESH, sealRefresh(secret, loginSessionId, next.expires_at, next.refresh_token), ttl);
          }
        }
        const entitlements = await loadEntitlements(client, identity.user.id, now(), env, clientFactory);
        return reply(200, { signedIn: true, email: identity.user.email, products: entitlements?.products ?? null, lifetime: entitlements?.lifetime ?? false, ...(isPlatformAdmin(identity.user.id, env) ? { platformAdmin: true } : {}) });
      }
      if(action==='trial_start'||action==='trial_status') {
        if(PROJECT!=='https://wengxxiqwtosirealghx.supabase.co'||!trialAppsForEnvironment(env).length) return reply(404,{error:'Trial is not enabled.'});
        const trialKey=serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY,PROJECT);
        if(!trialKey) return reply(503,{error:'Trial service is unavailable.'});
        const result=await trialAction({client:clientFactory(PROJECT,trialKey,{auth:{persistSession:false,autoRefreshToken:false}}),userId:identity.user.id,loginSessionId,action,body,env,now:now()});
        return reply(result.status,result.body);
      }
      if (action === 'payment_reconcile') {
        const result = await payments.reconcile({userId:identity.user.id});
        return reply(result.status,result.body);
      }
      if (action === 'checkout') {
        if (production && env.MYOPS_ENABLE_COMMERCIAL_CHECKOUT !== 'true') {
          return reply(403, { error: 'Paid checkout is not available yet.' });
        }
        if (commercialGateApplies(env)) {
          if (body.plan !== 'single_app_monthly' || typeof body.product !== 'string'
              || !SLUG.test(body.product) || !isCommerciallyReleased(env, body.product)) {
            return reply(403, { error: 'This plan or application is not available for purchase.' });
          }
          const products = await loadProductStates(client, identity.user.id, now(), env, clientFactory);
          if (!products) return reply(503, { error: 'Application availability is unavailable. Try again later.' });
          if (!Object.hasOwn(products, body.product) || products[body.product] === 'coming_soon') {
            return reply(403, { error: 'This application is not available for purchase.' });
          }
        }
        // Eligibility (Individual-only) is decided inside the database from the server-owned
        // profile; user-editable auth metadata is never consulted.
        const result = await payments.checkout({ userId: identity.user.id, plan: body.plan, product: body.product, origin });
        return reply(result.status, result.body);
      }
      if (action === 'admin_audit') {
        const result = await payments.audit({ userId: identity.user.id });
        return reply(result.status, result.body);
      }
      if (action === 'launch-options') {
        if (typeof body.product !== 'string' || !SLUG.test(body.product)) return reply(400, { error: 'Unknown product.' });
        if (PROJECT === STAGING_PROJECT || !organizationBindingEnabled(env, body.product)) {
          return reply(200, { organizationRequired: false });
        }
        const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, PROJECT);
        if (!key) return reply(503, { error: 'Organization selection is unavailable.' });
        const admin = clientFactory(PROJECT, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const members = await admin.from('myops_memberships').select('organization_id').eq('user_id', identity.user.id).eq('status', 'active');
        if (members.error) return reply(503, { error: 'Organization selection is unavailable.' });
        const ids = [...new Set((members.data || []).map(row => row.organization_id).filter(id => typeof id === 'string'))];
        if (!ids.length) return reply(200, { organizationRequired: true, organizations: [] });
        const organizations = await admin.from('myops_organizations').select('id,name').in('id', ids);
        if (organizations.error) return reply(503, { error: 'Organization selection is unavailable.' });
        return reply(200, { organizationRequired: true, organizations: (organizations.data || []).filter(row => ids.includes(row.id)).map(row => ({ id: row.id, name: row.name })) });
      }
      if (action === 'launch') {
        if (typeof body.product !== 'string' || !SLUG.test(body.product)) return reply(400, { error: 'Unknown product.' });
        if (commercialGateApplies(env) && !isCommerciallyReleased(env, body.product)) {
          return reply(403, { error: 'This application is coming soon.' });
        }
        const bound = organizationBindingEnabled(env, body.product);
        if (!bound) {
          if (body.organization_id !== undefined) return reply(400, { error: 'Organization launch is unavailable for this application.' });
          const products = await loadProductStates(client, identity.user.id, now(), env, clientFactory);
          if (!products) return reply(503, { error: 'Subscription status is unavailable. Try again later.' });
          if (!products[body.product]) return reply(400, { error: 'Unknown product.' });
          if (products[body.product] !== 'active') return reply(403, { error: 'An active subscription is required for this application.' });
        }
        // Tickets bind to a verified, live login-session record; without one, fail closed.
        if (!loginSessionId) return reply(401, { error: 'Sign in again to launch applications.', reason: 'login_required' });
        let organizationId = body.organization_id;
        if (bound && PROJECT === STAGING_PROJECT) {
          if (organizationId !== undefined) return reply(400, { error: 'Workspace is assigned automatically.' });
          const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, PROJECT);
          if (!key) return reply(503, { error: 'Workspace is temporarily unavailable.' });
          const admin = clientFactory(PROJECT, key, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data: memberships, error } = await admin.from('myops_memberships')
            .select('organization_id,status').eq('user_id', identity.user.id).eq('status', 'active').limit(2);
          if (error || !Array.isArray(memberships)) return reply(503, { error: 'Workspace is temporarily unavailable.' });
          if (memberships.length > 1) return reply(409, { error: 'Your workspace needs to be reviewed before launching an application.' });
          if (memberships[0]?.status !== 'active') return reply(403, { error: 'No active workspace is available.' });
          organizationId = memberships[0].organization_id;
        }
        const launch = await appAccess.issueTicket({ userId: identity.user.id, product: body.product, loginSessionId, ...(bound ? { organizationId } : {}) });
        if (launch?.status === 400) return reply(400, { error: 'Select a valid organization to launch this application.' });
        if (launch?.status === 403) return reply(403, { error: 'Application access is not authorized for this organization.' });
        if (launch?.status === 429) return reply(429, { error: 'Please wait before trying again.' });
        if (!launch || launch.status !== 200) return reply(503, { error: 'Secure application launch is unavailable. Try again later.' });
        return reply(200, { next: launch.next });
      }
      if (action === 'reset') {
        if (!validPassword) return reply(400, { error: 'Use a 12–128 character password.' });
        // This client has no persisted refresh session. Use the verified caller JWT.
        const updated = await transport(`${PROJECT}/auth/v1/user`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json',
            apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${saved[SESSION]}` },
          body: JSON.stringify({ password: body.password }),
        });
        if (!updated.ok) return reply(400, { error: 'Password update failed. Request a new recovery link.' });
        const signOut = await Promise.allSettled([client.auth.admin.signOut(saved[SESSION], 'global')]);
        const revoked = await settleRevocation('password_reset', identity.user.id);
        clearAll();
        if (!revoked || signOut[0].status === 'rejected' || signOut[0].value?.error) throw new Error('password_reset_revoke_failed');
        return reply(200, { next: '/login' });
      }
      if (action === 'profile-logo') {
        if (!['upload', 'remove'].includes(body.operation)
            || Object.keys(body).some(key => !['action', 'operation', 'contentType', 'encoded'].includes(key))) {
          return reply(400, { error: 'Invalid logo request.' });
        }
        if (body.operation === 'upload') {
          try { decodeLogo(body.contentType, body.encoded); }
          catch (error) { return reply(400, { error: error.message }); }
        }
        try {
          const result = await changeProfileLogo({ client, user: identity.user, operation: body.operation,
            contentType: body.contentType, encoded: body.encoded,
            saveMetadata: async data => {
              const updated = await transport(`${PROJECT}/auth/v1/user`, {
                method: 'PUT', headers: { 'Content-Type': 'application/json', apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY,
                  Authorization: `Bearer ${saved[SESSION]}` }, body: JSON.stringify({ data }),
              });
              if (!updated.ok || (await updated.json())?.id !== identity.user.id) throw new Error('Logo profile update failed.');
            },
          });
          return reply(200, result);
        } catch { return reply(503, { error: 'Logo could not be updated. Please retry.' }); }
      }
      if (action === 'profile') {
        if (!['personal', 'business'].includes(body.accountType) || typeof body.displayName !== 'string'
            || body.displayName.trim().length < 1 || body.displayName.length > 120) return reply(400, { error: 'Invalid profile.' });
        const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, PROJECT);
        if (!key) return reply(503, { error: 'Registered account type is unavailable.' });
        const admin = clientFactory(PROJECT, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: profile, error } = await admin.from('myops_profiles').select('account_type')
          .eq('user_id', identity.user.id).maybeSingle();
        if (error || !['personal', 'business'].includes(profile?.account_type)) {
          return reply(503, { error: 'Registered account type is unavailable.' });
        }
        if (body.accountType !== profile.account_type) {
          return reply(403, { error: 'Registered account type cannot be changed.' });
        }
        let details;
        try { details = profileFields(body); }
        catch (error) { return reply(400, { error: error.message }); }
        const updated = await transport(`${PROJECT}/auth/v1/user`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${saved[SESSION]}` },
          body: JSON.stringify({ data: { display_name: body.displayName.trim(), account_type: body.accountType,
            ...details } }),
        });
        if (!updated.ok) return reply(503, { error: 'Profile could not be saved. Try again later.' });
        const updatedUser = await updated.json();
        if (updatedUser?.id !== identity.user.id) return reply(503, { error: 'Profile could not be saved. Try again later.' });
        return reply(200, { next: '/account' });
      }
      // Auth metadata is user-editable and descriptive only; it never grants access.
      const entitlements = await loadEntitlements(client, identity.user.id, now(), env, clientFactory);
      const profile = profileFrom(identity.user);
      if (profile && ownedLogoPath(identity.user.user_metadata?.logo_path, identity.user.id)) {
        profile.has_logo = true;
        profile.logo_url = await profileLogoUrl(client, identity.user);
      }
      return reply(200, { email: identity.user.email, profile, ...(trialAppsForEnvironment(env).length ? { trialAvailable: true } : {}), products: entitlements?.products ?? null, lifetime: entitlements?.lifetime ?? false, ...(isPlatformAdmin(identity.user.id, env) ? { platformAdmin: true } : {}) });
    } catch {
      // Never log SDK errors, credentials, request bodies, cookies or callback codes.
      return reply(500, { error: 'Authentication request failed. Please try again.' });
    }
  };
}
