import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../scripts/stage1-uat-expiry.js', import.meta.url), 'utf8');
const customer = 'niz2620251@gmail.com';

async function simulate({ confirmActivity = true, earlyRejection = false } = {}) {
  let time = 1_800_000_000_000;
  const expiry = time + 60 * 60_000;
  const requests = [];
  const storage = new Map();
  class FakeDate extends Date { static now() { return time; } }
  class Element {
    constructor() { this.handlers = {}; this.textContent = ''; this.disabled = false; }
    addEventListener(name, fn) { this.handlers[name] = fn; }
    after(el) { confirm = el; }
    remove() {}
  }
  let confirm;
  const start = new Element();
  const results = new Element();
  const document = {
    visibilityState: 'visible',
    querySelector: s => s === 'pre' ? results : start,
    querySelectorAll: () => [start],
    createElement: () => new Element(),
    addEventListener() {}, removeEventListener() {},
  };
  const fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    const denied = time >= expiry || (earlyRejection && body.activity === false && time > expiry - 50 * 60_000);
    return { status: denied ? 401 : 200, headers: { get: name =>
      name === 'X-MYOPS-UAT-Token-Expires' ? String(expiry / 1000) : null },
      json: async () => denied ? {reason:'inactive'} : {email:customer} };
  };
  const setTimeout = resolve => {
    Promise.resolve().then(async () => {
      time += 25_000;
      if (confirmActivity && confirm && !confirm.hidden) await confirm.handlers.click({isTrusted:true});
      resolve();
    });
  };
  vm.runInNewContext(source, {
    document, window:{addEventListener(){},removeEventListener(){}}, navigator:{},
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    Date:FakeDate, fetch, setTimeout, AbortSignal:{timeout:()=>undefined},
  });
  await start.handlers.click({isTrusted:true});
  return { output:results.textContent, requests };
}

test('simulated expiry uses passive account probes and explicit operator activity without refresh', async () => {
  const {output, requests} = await simulate();
  assert.match(output, /HTTP 401 observed/);
  assert.match(output, /PENDING: Post-boundary rejection/);
  assert.ok(requests.some(r => r.activity === false));
  assert.ok(requests.filter(r => r.activity !== false).length > 2);
  assert.ok(requests.every(r => r.action === 'account' && r.uatExpiry === true));
  assert.doesNotMatch(output, /PASS:/);
});

test('missing operator activity stops before inactivity can invalidate the result', async () => {
  const {output} = await simulate({confirmActivity:false});
  assert.match(output, /Genuine operator activity is too old/);
  assert.doesNotMatch(output, /HTTP 401 observed/);
});

test('early rejection is never classified as expiry', async () => {
  const {output} = await simulate({earlyRejection:true});
  assert.match(output, /Early or ambiguous rejection/);
  assert.doesNotMatch(output, /PENDING: Post-boundary rejection/);
});
