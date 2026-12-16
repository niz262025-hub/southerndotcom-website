import { financeUatUser, financeUatOrganization } from './finance-scoped-uat.js';

// Disabled by default. A separate approval is required to enable this on the pinned Preview.
const branch = 'uat/opsflow-staging-extra-signing';
const host = 'southerndotcom-website-git-uat-opsfl-e7e4f9-mohd-syaiful-nizam1.vercel.app';
const destination = 'https://opsflow-staging-git-uat-opsflow-stag-57dcfc-mohd-syaiful-nizam1.vercel.app';
const keyExpiry = Date.parse('2026-12-17T01:35:17.811+08:00');

export function opsflowUatGrantActive(env, { userId, organizationId, product }, now = Date.now()) {
  const start = Date.parse(env.MYOPS_OPSFLOW_UAT_START ?? '');
  const end = Date.parse(env.MYOPS_OPSFLOW_UAT_END ?? '');
  const sha = env.MYOPS_OPSFLOW_UAT_PREVIEW_SHA ?? '';
  return env.VERCEL_ENV === 'preview'
    && env.MYOPS_ENVIRONMENT === 'staging'
    && env.MYOPS_USE_ISOLATED_STAGING === 'true'
    && env.VERCEL_GIT_COMMIT_REF === branch
    && env.VERCEL_BRANCH_URL === host
    && /^[0-9a-f]{40}$/.test(sha) && env.VERCEL_GIT_COMMIT_SHA === sha
    && env.MYOPS_APP_URL_OPSFLOW === destination
    && env.MYOPS_OPSFLOW_SCOPED_UAT_ENABLED === 'true'
    && Number.isFinite(start) && Number.isFinite(end)
    && start <= now && now < end && end - start <= 24 * 60 * 60 * 1000 && end <= keyExpiry
    && userId === financeUatUser && organizationId === financeUatOrganization && product === 'opsflow';
}

export function opsflowUatEntitled(env, scope, { catalog, membership, grants, profile }) {
  return opsflowUatGrantActive(env, scope, scope.now)
    && profile?.account_type === 'personal'
    && membership.some(row => row.organization_id === scope.organizationId && row.role === 'staff')
    && grants.some(row => row.organization_id === scope.organizationId && row.product_slug === 'opsflow')
    && catalog.some(row => row.slug === 'opsflow' && row.launch_status === 'live');
}

// A provisioning claim is distinct from descriptive profile labels and is
// permitted only by the verified staff entitlement on this exact scoped Preview.
export function opsflowStaffProvisioningAllowed(env,scope,entitlement) {
  return entitlement?.uat_workspace_role==='staff'
    && env.MYOPS_OPSFLOW_UAT_STAFF_PROVISIONING==='true'
    && env.MYOPS_OPSFLOW_UAT_PROVISION_USER_ID===scope.userId
    && env.MYOPS_OPSFLOW_UAT_PROVISION_ORGANIZATION_ID===scope.organizationId
    && opsflowUatGrantActive(env,scope,scope.now);
}
