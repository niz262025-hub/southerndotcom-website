import { projectForEnvironment, STAGING_PROJECT } from './project.js';

const commercialApps = ['opsfinance', 'opsflow', 'opsp', 'opshr', 'opsrental'];

export function commercialGateApplies(env) {
  return env.VERCEL_ENV === 'production'
    || (env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
      && env.MYOPS_ENFORCE_COMMERCIAL_PREVIEW === 'true' && projectForEnvironment(env) === STAGING_PROJECT);
}

export function isCommerciallyReleased(env, product) {
  return (env.MYOPS_COMMERCIAL_APP_SLUGS ?? '').split(',').some(slug => slug.trim() === product);
}

export function commercialCatalog(catalog, env) {
  if (!commercialGateApplies(env)) return catalog;
  return catalog.map(product => isCommerciallyReleased(env, product.slug)
    ? product : { ...product, launch_status: 'coming_soon' });
}

export function unreleasedProductStates(env) {
  if (!commercialGateApplies(env)) return {};
  return { products: Object.fromEntries(commercialApps.filter(slug => !isCommerciallyReleased(env, slug))
    .map(slug => [slug, 'coming_soon'])) };
}
