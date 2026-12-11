const dayMs = 24 * 60 * 60 * 1000;
export const financeUatBranch = 'uat/opsfinance-scoped-access';
export const financeUatUser = '8b8bfa30-b282-4c37-8495-f2e0467248fc';
export const financeUatOrganization = '9405ced8-701a-4079-b53b-a868bf550ac0';

export function financeUatPreview(env) {
  const host = env.MYOPS_FINANCE_SCOPED_UAT_PREVIEW_HOST;
  return env.VERCEL_ENV === 'preview'
    && env.MYOPS_ENVIRONMENT === 'staging'
    && env.MYOPS_USE_ISOLATED_STAGING === 'true'
    && env.VERCEL_GIT_COMMIT_REF === financeUatBranch
    && /^[a-z0-9-]+\.vercel\.app$/.test(host ?? '')
    && env.VERCEL_BRANCH_URL === host;
}

export function financeUatGrantActive(env, { userId, organizationId, product, now }) {
  const start = Date.parse(env.MYOPS_FINANCE_SCOPED_UAT_START ?? '');
  const end = Date.parse(env.MYOPS_FINANCE_SCOPED_UAT_END ?? '');
  return financeUatPreview(env)
    && product === 'opsfinance'
    && userId === financeUatUser
    && organizationId === financeUatOrganization
    && start <= now && now < end && end - start <= dayMs;
}

export function financeUatEntitled(env, scope, { catalog, membership, grants, profile }) {
  return financeUatGrantActive(env, scope)
    && profile?.account_type === 'personal'
    && membership.some(row => row.organization_id === scope.organizationId && row.role === 'staff')
    && grants.some(row => row.organization_id === scope.organizationId && row.product_slug === scope.product)
    && catalog.some(row => row.slug === scope.product && row.launch_status === 'live');
}
