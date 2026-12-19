
async function runHostedChecks() {
  const button = document.querySelector('button');
  const results = document.querySelector('pre');
  button.disabled = true;
  results.textContent = '';
  const report = line => { results.textContent += line + '\n'; };
  async function request(payload) {
    const response = await fetch('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { status: response.status, data: await response.json() };
  }
  try {
    const products = ['opsfinance', 'opsps', 'opshr', 'opsrental', 'opsflow'];
    const session = await request({ action: 'session', activity: false });
    if (session.status !== 200 || session.data.signedIn !== true ||
        session.data.email?.toLowerCase() !== 'niz2620251@gmail.com') {
      report('Sign in as Customer A, then return to this page.');
      return;
    }
    report('Started ' + new Date().toISOString());
    for (const product of products) {
      const result = await request({ action: 'launch', product });
      const passed = result.status === 403 && result.data.error === 'This application is coming soon.';
      report((passed ? 'PASS' : 'FAIL') + ' launch ' + product + ' HTTP ' + result.status);
      if (!passed) return;
    }
    for (const product of products) {
      const result = await request({ action: 'checkout', plan: 'single_app_monthly', product });
      const passed = result.status === 403 && result.data.error === 'This plan or application is not available for purchase.';
      report((passed ? 'PASS' : 'FAIL') + ' checkout ' + product + ' HTTP ' + result.status);
      if (!passed) return;
    }
    report('Finished ' + new Date().toISOString());
  } catch {
    report('STOP: The staging API request could not be verified.');
  } finally {
    button.disabled = false;
  }
}
document.querySelector('button').addEventListener('click', runHostedChecks);

const expiryEvidenceKey = 'myops-stage1-expiry-evidence-v2';
try {
  const previousEvidence = sessionStorage.getItem(expiryEvidenceKey);
  if (previousEvidence) document.querySelector('pre').textContent = previousEvidence;
} catch { /* Storage may be unavailable in private browsing. */ }

async function runSessionChecks(mode) {
  const buttons = [...document.querySelectorAll('button')];
  const results = document.querySelector('pre');
  const report = message => {
    results.textContent += new Date().toISOString() + ' ' + message + '\n';
    if (mode === 'expiry') {
      try { sessionStorage.setItem(expiryEvidenceKey, results.textContent); } catch { /* Keep the visible evidence. */ }
    }
  };
  const visibility = () => report('Browser document is ' + document.visibilityState + '.');
  const timeoutGap = 120_000;
  let wakeLock;
  const minute = 60_000;
  const customer = 'niz2620251@gmail.com';
  const expected = response => response.status === 200 && response.data.email?.toLowerCase() === customer;
  async function request(payload) {
    const response = await fetch('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { status: response.status, data: await response.json(), expires: Number(response.headers.get('X-MYOPS-UAT-Token-Expires')) * 1000 };
  }
  buttons.forEach(button => { button.disabled = true; });
  results.textContent = '';
  const started = Date.now();
  let lastActivity = 0;
  if (mode === 'expiry') document.addEventListener('visibilitychange', visibility);
  try {
    if (mode === 'expiry' && navigator.wakeLock) {
      try { wakeLock = await navigator.wakeLock.request('screen'); }
      catch { report('Screen wake lock unavailable; keep this tab in the foreground.'); }
    }
    const accountRequest = { action: 'account', ...(mode === 'expiry' ? { uatExpiry: true } : {}) };
    const account = await request(accountRequest);
    if (!expected(account)) {
      report('STOP: A fresh Customer A login is required.');
      return;
    }
    const expires = account.expires;
    if (mode === 'expiry' && (!Number.isFinite(expires) || expires <= Date.now())) {
      report('STOP: Verified JWT expiry metadata is unavailable.');
      return;
    }
    lastActivity = Date.now();
    report('Started ' + mode + '. Leave this tab open without using other Central tabs.');
    if (mode === 'expiry') report('Verified JWT expires ' + new Date(expires).toISOString());
    while (Date.now() - started < 63 * minute) {
      const elapsed = Date.now() - started;
      const closeToExpiry = elapsed >= 55 * minute;
      if (mode === 'expiry' && Date.now() - lastActivity >= timeoutGap) {
        report('STOP: Activity gap exceeded two minutes before the next request. Expiry is not verified.');
        return;
      }
      if (mode === 'expiry' || Date.now() - lastActivity >= 5 * minute) {
        const sample = await request(accountRequest);
        if (sample.status === 401 && mode === 'expiry') {
          const gap = Date.now() - lastActivity;
          report(Date.now() >= expires && lastActivity < expires && gap < timeoutGap
            ? 'Observed HTTP 401 after the verified JWT expiry with recent protected activity. Correlate with the staging session records.'
            : 'STOP: Early or ambiguous HTTP 401. Expiry is not verified.');
          return;
        }
        if (!expected(sample)) {
          report('STOP: Protected account returned HTTP ' + sample.status + ' or unexpected account identity.');
          return;
        }
        if (mode === 'expiry' && sample.expires !== expires) {
          report('STOP: Token expiry changed during the test.');
          return;
        }
        lastActivity = Date.now();
        report('Protected account HTTP 200.');
      }
      if (mode === 'refresh' && closeToExpiry) {
        const probes = await Promise.all([request({ action: 'session', activity: false }), request({ action: 'session', activity: false })]);
        if (probes.some(probe => !expected(probe) || probe.data.signedIn !== true)) {
          report('STOP: Concurrent passive session probes did not both validate Customer A.');
          return;
        }
        report('Concurrent passive session probes returned HTTP 200. Check Auth rotation and Central activity independently.');
      }
      await new Promise(resolve => setTimeout(resolve, closeToExpiry || mode === 'expiry' ? 25_000 : 30_000));
    }
    report(mode === 'refresh'
      ? 'Finished refresh window. Auth token rotation and Central binding must be verified in Supabase.'
      : 'STOP: No HTTP 401 observed in the expiry window.');
  } catch {
    report('STOP: A protected request failed or timed out. Results require review.');
  } finally {
    if (mode === 'expiry') document.removeEventListener('visibilitychange', visibility);
    await wakeLock?.release().catch(() => {});
    buttons.forEach(button => { button.disabled = false; });
  }
}
document.querySelector('#run-refresh').addEventListener('click', () => runSessionChecks('refresh'));
