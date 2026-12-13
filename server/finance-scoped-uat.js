export const financeUatBranch = 'uat/opsfinance-scoped-access';
export const financeUatUser = '8b8bfa30-b282-4c37-8495-f2e0467248fc';
export const financeUatOrganization = '9405ced8-701a-4079-b53b-a868bf550ac0';

export const stagingUatDestinations = Object.freeze({
  opsfinance: 'https://opsfinance-git-feature-central-org-w-e779c9-mohd-syaiful-nizam1.vercel.app',
  opsp: 'https://opsp-mobile-r1-git-feature-central-o-284251-mohd-syaiful-nizam1.vercel.app',
  opshr: 'https://opshr-24c7xgkq4-mohd-syaiful-nizam1.vercel.app',
  opsrental: 'https://opsrental-staging-hbx7xyjoy-mohd-syaiful-nizam1.vercel.app',
  opsflow: 'https://opsflow-staging-hkel28eow-mohd-syaiful-nizam1.vercel.app',
});

export function financeUatPreview(env) {
  const host = env.MYOPS_FINANCE_SCOPED_UAT_PREVIEW_HOST;
  return env.VERCEL_ENV === 'preview'
    && env.MYOPS_ENVIRONMENT === 'staging'
    && env.MYOPS_USE_ISOLATED_STAGING === 'true'
    && env.VERCEL_GIT_COMMIT_REF === financeUatBranch
    && /^[a-z0-9-]+\.vercel\.app$/.test(host ?? '')
    && env.VERCEL_BRANCH_URL === host;
}

export function scopedUatFixture(env, userId, now = Date.now()) {
  if (!financeUatPreview(env)) return null;
  if (userId === financeUatUser) return { organizationId: financeUatOrganization, accountType: 'personal', role: 'staff', products: Object.keys(stagingUatDestinations) };
  const uid = env.MYOPS_OPSPS_ORG_B_UAT_USER_ID;
  const organizationId = env.MYOPS_OPSPS_ORG_B_UAT_ORGANIZATION_ID;
  const expiry = Date.parse(env.MYOPS_OPSPS_ORG_B_UAT_EXPIRES_AT ?? '');
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  if (env.MYOPS_OPSPS_ORG_B_UAT_ENABLED !== 'true' || !uuid.test(uid ?? '') || userId !== uid
      || !uuid.test(organizationId ?? '') || organizationId === financeUatOrganization
      || !Number.isFinite(expiry) || expiry <= now) return null;
  return { organizationId, accountType: 'business', role: 'admin', products: ['opsp'] };
}

export function financeUatGrantActive(env, { userId, organizationId, product, now }) {
  const fixture = scopedUatFixture(env, userId, now);
  return !!fixture && fixture.organizationId === organizationId && fixture.products.includes(product);
}

export function financeUatEntitled(env, scope, { catalog, membership, grants, profile }) {
  const fixture = scopedUatFixture(env, scope.userId, scope.now);
  return !!fixture && financeUatGrantActive(env, scope)
    && profile?.account_type === fixture.accountType
    && membership.some(row => row.organization_id === scope.organizationId && row.role === fixture.role)
    && grants.some(row => row.organization_id === scope.organizationId && row.product_slug === scope.product)
    && catalog.some(row => row.slug === scope.product && row.launch_status === 'live');
}
