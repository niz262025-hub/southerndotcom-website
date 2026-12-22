import { createClient } from '@supabase/supabase-js';
import { mobileAuthEnabled } from '../../server/mobile-environment.js';
import { verifyMobileAccess } from '../../server/mobile-access.js';
import { loadCurrentEntitlements } from '../../server/app-access.js';
import { projectForEnvironment } from '../../server/project.js';
import { serverServiceKey } from '../../server/service-key.js';

export function createMobileAccountHandler({
  env = process.env,
  clientFactory = createClient,
  verify = verifyMobileAccess,
  loadProducts = loadCurrentEntitlements,
  now = Date.now,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
    if (!mobileAuthEnabled(env)) return res.status(503).json({ error: 'mobile_authorization_disabled' });
    const session = await verify(req, { env, clientFactory });
    if (!session) return res.status(401).json({ error: 'invalid_token' });
    const project = projectForEnvironment(env);
    const key = serverServiceKey(env.MYOPS_SERVICE_ROLE_KEY, project);
    if (!key) return res.status(503).json({ error: 'mobile_account_unavailable' });

    try {
      const admin = clientFactory(project, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const [profile, memberships] = await Promise.all([
        admin.from('myops_profiles').select('account_type').eq('user_id', session.userId).maybeSingle(),
        admin.from('myops_memberships').select('organization_id')
          .eq('user_id', session.userId).eq('status', 'active').limit(2),
      ]);
      if (profile.error || memberships.error || !Array.isArray(memberships.data)) {
        return res.status(503).json({ error: 'mobile_account_unavailable' });
      }
      const accountType = profile.data?.account_type;
      if (!['personal', 'business'].includes(accountType) || memberships.data.length !== 1
          || !memberships.data[0].organization_id) {
        return res.status(403).json({ error: 'workspace_unavailable' });
      }
      const products = await loadProducts(admin, session.userId, now(), env);
      if (!products) return res.status(503).json({ error: 'mobile_account_unavailable' });
      return res.status(200).json({
        active: true,
        user_id: session.userId,
        account_type: accountType,
        workspace: { organization_id: memberships.data[0].organization_id },
        products,
      });
    } catch {
      return res.status(503).json({ error: 'mobile_account_unavailable' });
    }
  };
}

export default createMobileAccountHandler();
