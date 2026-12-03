import { writeFile } from 'node:fs/promises';
import { commercialGateApplies } from '../server/commercial-availability.js';
import { build } from 'vite';
import { productionSsoPreflight } from '../server/production-preflight.js';
const preflight = productionSsoPreflight(process.env);
if (preflight.errors.length) {
  throw new Error(`Production SSO configuration is incomplete: ${preflight.errors.join(', ')}`);
}
const productionAuth = process.env.VERCEL_ENV === 'production' && process.env.MYOPS_ENABLE_PRODUCTION_AUTH === 'true';
await build({ mode: process.env.VERCEL_ENV === 'preview' ? 'preview-auth' : productionAuth ? 'production-auth' : 'production' });

const uatOrigin = 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app';
if (process.env.VERCEL_ENV === 'preview' &&
    process.env.VERCEL_BRANCH_URL === uatOrigin &&
    commercialGateApplies(process.env) &&
    !process.env.MYOPS_COMMERCIAL_APP_SLUGS?.trim()) {
  await Promise.all([
    writeFile('dist/stage1-uat.html', "<!doctype html>\n<html lang=\"en\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<meta name=\"referrer\" content=\"no-referrer\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'\">\n<title>Central staging UAT</title>\n<h1>Central staging UAT</h1>\n<p><a href=\"/login\">Sign in as Customer A</a> if needed. Then return here and run the checks.</p>\n<button type=\"button\">Run commercial access checks</button>\n<pre aria-live=\"polite\"></pre>\n<script src=\"/stage1-uat.js\" defer></script>\n</html>\n"),
    writeFile('dist/stage1-uat.js', "\nasync function runHostedChecks() {\n  const button = document.querySelector('button');\n  const results = document.querySelector('pre');\n  button.disabled = true;\n  results.textContent = '';\n  const report = line => { results.textContent += line + '\\n'; };\n  async function request(payload) {\n    const response = await fetch('/api/auth', {\n      method: 'POST',\n      credentials: 'same-origin',\n      cache: 'no-store',\n      redirect: 'error',\n      headers: { 'Content-Type': 'application/json' },\n      body: JSON.stringify(payload),\n    });\n    return { status: response.status, data: await response.json() };\n  }\n  try {\n    const products = ['opsfinance', 'opsps', 'opshr', 'opsrental', 'opsflow'];\n    const session = await request({ action: 'session', activity: false });\n    if (session.status !== 200 || session.data.signedIn !== true ||\n        session.data.email?.toLowerCase() !== 'niz2620251@gmail.com') {\n      report('Sign in as Customer A, then return to this page.');\n      return;\n    }\n    if (!products.every(product => session.data.products?.[product] === 'coming_soon')) {\n      report('STOP: The commercial availability precondition did not pass.');\n      return;\n    }\n    report('Started ' + new Date().toISOString());\n    for (const product of products) {\n      const result = await request({ action: 'launch', product });\n      const passed = result.status === 403 && result.data.error === 'This application is coming soon.';\n      report((passed ? 'PASS' : 'FAIL') + ' launch ' + product + ' HTTP ' + result.status);\n      if (!passed) return;\n    }\n    for (const product of products) {\n      const result = await request({ action: 'checkout', plan: 'single_app_monthly', product });\n      const passed = result.status === 403 && result.data.error === 'This plan or application is not available for purchase.';\n      report((passed ? 'PASS' : 'FAIL') + ' checkout ' + product + ' HTTP ' + result.status);\n      if (!passed) return;\n    }\n    report('Finished ' + new Date().toISOString());\n  } catch {\n    report('STOP: The staging API request could not be verified.');\n  } finally {\n    button.disabled = false;\n  }\n}\ndocument.querySelector('button').addEventListener('click', runHostedChecks);\n"),
  ]);
}
