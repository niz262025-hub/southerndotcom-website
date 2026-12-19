// Staging UAT only. Passive probes never refresh or extend a session.
// Genuine operator confirmation uses the normal authenticated account action.
(() => {
  const startButton = document.querySelector('#run-expiry');
  const results = document.querySelector('pre');
  const key = 'myops-stage1-expiry-evidence-v3';
  const runningKey = key + '-running';
  const customer = 'niz2620251@gmail.com';
  const read = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const save = (k, value) => { try { sessionStorage.setItem(k, value); } catch { /* storage unavailable */ } };
  const clear = k => { try { sessionStorage.removeItem(k); } catch { /* storage unavailable */ } };
  const report = message => {
    results.textContent += new Date().toISOString() + ' ' + message + '\n';
    save(key, results.textContent);
  };
  const prior = read(key);
  if (prior) {
    results.textContent = prior;
    if (read(runningKey)) {
      report('STOP: Previous document ended before a terminal result. No expiry PASS.');
      clear(runningKey);
    }
  }
  async function request(passive) {
    const response = await fetch('/api/auth', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'account', uatExpiry: true, ...(passive ? { activity: false } : {}) }),
    });
    const data = await response.json();
    const reason = ['inactive', 'expired', 'revoked'].includes(data?.reason) ? data.reason : 'unspecified';
    const requestId = response.headers.get('x-vercel-id') || '';
    return {
      status: response.status, data, reason,
      expiry: Number(response.headers.get('X-MYOPS-UAT-Token-Expires')) * 1000,
      requestId: /^[a-zA-Z0-9:._-]{1,160}$/.test(requestId) ? requestId : 'unavailable',
    };
  }
  const expected = sample => sample.status === 200 && sample.data?.email?.toLowerCase() === customer;
  startButton.addEventListener('click', async event => {
    if (!event.isTrusted || startButton.disabled) return;
    const buttons = [...document.querySelectorAll('button')];
    buttons.forEach(b => { b.disabled = true; });
    results.textContent = '';
    save(runningKey, '1');
    let stopped = false;
    let lastHuman = 0;
    let lastProbe = 0;
    let expiry = 0;
    let wakeLock;
    let confirming = false;
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = 'Confirm current UAT activity';
    confirm.hidden = true;
    startButton.after(confirm);
    const stop = message => {
      if (!stopped) { stopped = true; report(message); }
    };
    const onHide = () => stop('STOP: Page hidden or unloaded. Continuity cannot be certified.');
    const onVisibility = () => { if (document.visibilityState !== 'visible') onHide(); };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    confirm.addEventListener('click', async e => {
      if (!e.isTrusted || stopped || confirming || document.visibilityState !== 'visible') return;
      confirming = true;
      try {
        const sample = await request(false);
        if (!expected(sample) || sample.expiry !== expiry) {
          stop('STOP: Operator activity failed or token changed. HTTP ' + sample.status + '.');
          return;
        }
        lastHuman = Date.now();
        confirm.hidden = true;
        report('Operator confirmed authenticated activity. JWT expiry unchanged.');
      } catch { stop('STOP: Operator activity request failed.'); }
      finally { confirming = false; }
    });
    try {
      if (navigator.wakeLock) {
        try { wakeLock = await navigator.wakeLock.request('screen'); } catch { report('Screen wake lock unavailable.'); }
      }
      const initial = await request(false);
      expiry = initial.expiry;
      if (!expected(initial) || !Number.isFinite(expiry) || expiry <= Date.now()) {
        stop('STOP: Fresh authorized staging login and verified JWT expiry are required.');
        return;
      }
      lastHuman = lastProbe = Date.now();
      report('Started expiry. Verified JWT expires ' + new Date(expiry).toISOString() + '.');
      while (!stopped && Date.now() < expiry + 120_000) {
        if (Date.now() - lastProbe >= 120_000) {
          stop('STOP: Probe continuity gap exceeded two minutes.');
          break;
        }
        if (Date.now() - lastHuman >= 12 * 60_000) {
          stop('STOP: Genuine operator activity is too old. Inactivity enforcement remains active.');
          break;
        }
        if (Date.now() - lastHuman >= 5 * 60_000) {
          confirm.hidden = false;
        }
        const sample = await request(true);
        const observed = Date.now();
        if (sample.status === 401) {
          report('HTTP 401 observed; response reason=' + sample.reason + '; request ID=' + sample.requestId + '.');
          stop(observed >= expiry && lastProbe < expiry
            ? 'PENDING: Post-boundary rejection observed. Confirm provider rejection reason independently.'
            : 'STOP: Early or ambiguous rejection. No expiry PASS.');
          break;
        }
        if (!expected(sample) || sample.expiry !== expiry) {
          stop('STOP: Protected probe failed or JWT changed. HTTP ' + sample.status + '.');
          break;
        }
        lastProbe = observed;
        report('Passive protected account HTTP 200. JWT expiry unchanged.');
        await new Promise(resolve => setTimeout(resolve, 25_000));
      }
      if (!stopped) stop('STOP: No post-expiry HTTP 401 observed.');
    } catch { stop('STOP: Protected probe failed or timed out. No expiry PASS.'); }
    finally {
      clear(runningKey);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
      await wakeLock?.release().catch(() => {});
      confirm.remove();
      buttons.forEach(b => { b.disabled = false; });
    }
  });
})();
