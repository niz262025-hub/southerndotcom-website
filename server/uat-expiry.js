// Only the designated staging UAT accounts and branches may receive expiry metadata.
const UAT_BRANCHES = new Set([
  'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app',
  'southerndotcom-website-git-work1a-pu-083f2e-mohd-syaiful-nizam1.vercel.app',
]);

export function allowsUatExpiry(env, stagingProject, verifiedEmail) {
  return env.VERCEL_ENV === 'preview' && stagingProject === true
    && UAT_BRANCHES.has(env.VERCEL_BRANCH_URL)
    && typeof verifiedEmail === 'string' && verifiedEmail.toLowerCase() === 'niz2620251@gmail.com';
}

// A passive UAT probe still goes through the ordinary JWT and durable-session
// checks. It must never extend the inactivity window or invoke token refresh.
export function isPassiveUatExpiryProbe(body, env, stagingProject, verifiedEmail) {
  return body?.action === 'account' && body.uatExpiry === true && body.activity === false
    && allowsUatExpiry(env, stagingProject, verifiedEmail);
}
