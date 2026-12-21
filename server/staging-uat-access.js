import { projectForEnvironment, STAGING_PROJECT } from './project.js';

// Separate, expiring authorization for this staging UAT. No trial records are changed.
export function stagingUatContext(env, product) {
  return product === 'opsflow' && env.VERCEL_ENV === 'preview'
    && env.MYOPS_ENVIRONMENT === 'staging' && projectForEnvironment(env) === STAGING_PROJECT
    && env.VERCEL_BRANCH_URL === 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app'
    && (env.MYOPS_ORGANIZATION_BOUND_PRODUCTS || '').split(',').map(x => x.trim()).includes(product);
}

export async function loadStagingUatGrant(client, userId, organizationId, product, now, env) {
  if (!stagingUatContext(env, product) || !userId || !organizationId) return null;
  const at = new Date(now).toISOString();
  const [grant, member, catalog] = await Promise.all([
    client.from('myops_staging_uat_grants').select('id,expires_at')
      .eq('user_id', userId).eq('organization_id', organizationId).eq('product_slug', product)
      .eq('environment', 'staging').is('revoked_at', null).lte('starts_at', at).gt('expires_at', at).maybeSingle(),
    client.from('myops_memberships').select('organization_id')
      .eq('user_id', userId).eq('organization_id', organizationId).eq('status', 'active').maybeSingle(),
    client.from('myops_products').select('slug,launch_status').eq('slug', product).maybeSingle(),
  ]);
  if ([grant, member, catalog].some(r => r.error) || !grant.data || !member.data
      || catalog.data?.launch_status !== 'live') return null;
  return { access_mode: 'uat', uat: { id: grant.data.id, expires_at: grant.data.expires_at } };
}

export async function loadStagingUatGrantForUser(client, userId, now, env) {
  if (!stagingUatContext(env, 'opsflow')) return null;
  const members = await client.from('myops_memberships').select('organization_id')
    .eq('user_id', userId).eq('status', 'active').limit(2);
  if (members.error || members.data?.length !== 1) return null;
  return loadStagingUatGrant(client, userId, members.data[0].organization_id, 'opsflow', now, env);
}

