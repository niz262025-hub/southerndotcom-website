import { projectForEnvironment, STAGING_PROJECT } from './project.js';

export function mobileAuthEnabled(env) {
  return env.VERCEL_ENV === 'preview' && env.MYOPS_ENVIRONMENT === 'staging'
    && env.MYOPS_ENABLE_MOBILE_TOKEN_ISSUANCE === 'true'
    && projectForEnvironment(env) === STAGING_PROJECT;
}
