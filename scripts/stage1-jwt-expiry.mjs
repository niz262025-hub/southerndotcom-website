// Node 22+. Pipe Customer A's password directly from an approved secret store.
// Set MYOPS_UAT_SUPABASE_PUBLISHABLE_KEY to the Central staging publishable key.
// Use a new evidence path on the runner's persistent storage. Never commit the evidence file.
import { createHmac, randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const central = 'https://southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app';
const authUser = 'https://wengxxiqwtosirealghx.supabase.co/auth/v1/user';
const customer = 'niz2620251@gmail.com';
const access = '__Host-myops-access';
const sessionCookies = new Set(['__Host-myops-activity', '__Host-myops-identity', '__Host-myops-login']);
const sampleInterval = 45_000;

function serverTime(response) {
  const value = Date.parse(response.headers.get('date'));
  if (!Number.isFinite(value)) throw new Error('server_clock_missing');
  return value;
}

async function run(evidence) {
  const publishableKey = process.env.MYOPS_UAT_SUPABASE_PUBLISHABLE_KEY;
  if (!publishableKey?.startsWith('sb_publishable_') || process.stdin.isTTY) {
    throw new Error('approved_staging_secret_input_missing');
  }

  const cookies = new Map();
  const fingerprintKey = randomBytes(32);
  const record = async (entry) => {
    await evidence.writeFile(JSON.stringify(entry) + '\n');
    await evidence.sync();
  };
  const request = (url, options) => fetch(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  const centralRequest = (body, tokenCookie) => {
    const headers = { Origin: central, 'Content-Type': 'application/json' };
    if (tokenCookie) {
      headers.Cookie = [tokenCookie, ...cookies.values()].join('; ');
    }
    return request(central + '/api/auth', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
  };
  function takeCookies(response, isLogin = false) {
    let accessCookie;
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';', 1)[0];
      const name = pair.slice(0, pair.indexOf('='));
      if (name === access && isLogin) accessCookie = pair;
      if (name === access && !isLogin && pair !== access + '=') {
        throw new Error('unexpected_access_cookie_rotation');
      }
      if (sessionCookies.has(name)) cookies.set(name, pair);
    }
    return accessCookie;
  }

  let password = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    password += chunk;
    if (password.length > 130) throw new Error('invalid_staging_secret_input');
  }
  password = password.replace(/\r?\n$/, '');
  if (!password) throw new Error('approved_staging_secret_input_missing');
  const pendingLogin = centralRequest({ action: 'login', email: customer, password });
  password = '';
  const login = await pendingLogin;
  const accessCookie = takeCookies(login, true);
  await login.body?.cancel();
  if (login.status !== 200 || !accessCookie || !cookies.has('__Host-myops-login')) {
    await record({ phase: 'login', status: login.status });
    throw new Error('staging_login_not_verified');
  }
  const token = decodeURIComponent(accessCookie.slice(access.length + 1));
  const fingerprint = () => createHmac('sha256', fingerprintKey).update(token).digest('hex');
  let expiry;
  let lastSuccess;
  const started = performance.now();
  while (performance.now() - started < 3_800_000) {
    const response = await centralRequest({ action: 'account', uatExpiry: true }, accessCookie);
    takeCookies(response);
    const clock = serverTime(response);
    const sample = {
      phase: 'central_account', status: response.status, serverTime: new Date(clock).toISOString(),
      requestId: response.headers.get('x-vercel-id'), fingerprint: fingerprint(),
    };
    if (response.status === 200) {
      const reportedExpiry = Number(response.headers.get('x-myops-uat-token-expires')) * 1000;
      const account = await response.json();
      if (account.email?.toLowerCase() !== customer || !Number.isSafeInteger(reportedExpiry)
          || reportedExpiry <= clock || (expiry && reportedExpiry !== expiry)) {
        throw new Error('account_or_verified_expiry_mismatch');
      }
      expiry = reportedExpiry;
      lastSuccess = clock;
      await record({ ...sample, expiry: new Date(expiry).toISOString() });
      await delay(Math.max(1_000, Math.min(sampleInterval, expiry - clock + 2_000)));
      continue;
    }

    await response.body?.cancel();
    await record(sample);
    if (response.status !== 401 || !expiry || clock < expiry || clock - lastSuccess > 120_000) {
      throw new Error('expiry_boundary_not_verified');
    }

    // Independently ask the same provider used by Central why it rejected this JWT.
    const provider = await request(authUser, {
      headers: { apikey: publishableKey, Authorization: 'Bearer ' + token },
    });
    const denial = await provider.json();
    const providerClock = serverTime(provider);
    const expired = [401, 403].includes(provider.status) && denial.error_code === 'bad_jwt'
      && /\b(?:token is expired|token has expired|jwt expired|token expired)\b/i.test(denial.msg || denial.message || '');
    await record({
      phase: 'supabase_auth', status: provider.status, serverTime: new Date(providerClock).toISOString(),
      fingerprint: fingerprint(), reason: expired ? 'jwt_expired' : 'unverified',
    });
    if (!expired || providerClock < expiry) throw new Error('provider_expiry_reason_not_verified');
    await record({ result: 'PASS', refreshRequests: 0, refreshCookieUsed: false });
    return;
  }
  throw new Error('expiry_window_elapsed');
}

const path = process.argv[2];
if (!path) {
  console.error('Usage: node scripts/stage1-jwt-expiry.mjs <new-evidence.jsonl>');
  process.exitCode = 2;
} else {
  let evidence;
  try {
    evidence = await open(path, 'wx', 0o600);
    await run(evidence);
    console.log('JWT expiry verified. Sanitized evidence saved.');
  } catch {
    if (evidence) {
      await evidence.writeFile('{"result":"INCOMPLETE"}\n');
      await evidence.sync();
    }
    console.error('JWT expiry could not be verified. Check sanitized evidence and staging access.');
    process.exitCode = 1;
  } finally {
    await evidence?.close();
  }
}
