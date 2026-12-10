-- Reconcile the organization and membership write-privilege correction.
-- Preserve existing SELECT, RLS, and direct service_role grants.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
ON TABLE public.myops_organizations, public.myops_memberships
FROM PUBLIC, anon, authenticated;
