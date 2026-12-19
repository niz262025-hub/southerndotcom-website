import { readFile, writeFile } from 'node:fs/promises';
import { commercialGateApplies } from '../server/commercial-availability.js';
import { build } from 'vite';
import { productionSsoPreflight } from '../server/production-preflight.js';
const preflight = productionSsoPreflight(process.env);
if (preflight.errors.length) {
  throw new Error(`Production SSO configuration is incomplete: ${preflight.errors.join(', ')}`);
}
const productionAuth = process.env.VERCEL_ENV === 'production' && process.env.MYOPS_ENABLE_PRODUCTION_AUTH === 'true';
await build({ mode: process.env.VERCEL_ENV === 'preview' ? 'preview-auth' : productionAuth ? 'production-auth' : 'production' });

const uatOrigins = new Set([
  'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app',
  'southerndotcom-website-git-work1a-pu-083f2e-mohd-syaiful-nizam1.vercel.app',
]);
if (process.env.VERCEL_ENV === 'preview' &&
    uatOrigins.has(process.env.VERCEL_BRANCH_URL) &&
    commercialGateApplies(process.env) &&
    !process.env.MYOPS_COMMERCIAL_APP_SLUGS?.trim()) {
  await Promise.all([
    writeFile('dist/stage1-uat.html', "<!doctype html>\n<html lang=\"en\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<meta name=\"referrer\" content=\"no-referrer\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'\">\n<title>Central staging UAT</title>\n<h1>Central staging UAT</h1>\n<p><a href=\"/login\">Sign in as Customer A</a> if needed. Then return here and run the checks.</p>\n<button type=\"button\">Run commercial access checks</button>\n<p>Start one session test immediately after a fresh login. Keep this Cloud Browser tab open. Each test can take about an hour.</p>\n<p><button type=\"button\" id=\"run-refresh\">Run refresh test</button> <button type=\"button\" id=\"run-expiry\">Run expiry test</button></p>\n<pre aria-live=\"polite\"></pre>\n<script src=\"/stage1-uat.js\" defer></script>\n</html>\n"),
    writeFile('dist/stage1-uat.js', (await readFile(new URL('./stage1-uat.js', import.meta.url), 'utf8'))
      + '\n' + (await readFile(new URL('./stage1-uat-expiry.js', import.meta.url), 'utf8'))),
  ]);
}
