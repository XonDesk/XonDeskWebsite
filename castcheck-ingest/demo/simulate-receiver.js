// demo/simulate-receiver.js
//
// There is no Cast device in CI, so this script stands in for one. It drives
// the real running server the way a receiver does:
//   * it runs the ACTUAL test file public/castcheck/tests/dynamic-newfunction.js
//     in a vm, with a real report() in scope, so new Function runs for real;
//   * it mirrors the receiver's window.exports and dispatch(), then dispatches
//     {"type":"fire"} to show it calls window.exports.fire;
//   * report() POSTs {eventId, name, payload, t} with keepalive and a 4 second
//     AbortController, exactly like receiver/index.html;
//   * it posts one record twice to show the server dedupes on eventId;
//   * it reads /events back to show the ingest to events round-trip.
//
// Usage: node demo/simulate-receiver.js [baseUrl]   (default http://localhost:8080)

import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] || 'http://localhost:8080';
const ENDPOINT = BASE + '/ingest';
const TEST_FILE = join(here, '..', '..', 'public', 'castcheck', 'tests',
  'dynamic-newfunction.js');

function randomId() {
  return (globalThis.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : Date.now().toString(16) + '-' + Math.random().toString(16).slice(2);
}

// Post an arbitrary record. Mirrors the receiver transport: keepalive + 4s abort.
async function postRecord(record) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
      signal: ctrl.signal
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const pending = [];
// report() as the receiver exposes it to test files and to window.exports.
function report(name, payload) {
  const record = { eventId: randomId(), name, payload, t: Date.now() };
  const p = postRecord(record).then((r) => {
    console.log('  report(%s) -> %o', name, r);
    return r;
  });
  pending.push(p);
  return p;
}

// ---- Mirror of the receiver's window.exports and dispatch() -------------
const state = { running: false };
const windowExports = {
  runSuite() { report('suite:start', { tests: [] }); },
  cancel() { report('cancel', {}); },
  status() { report('status', { running: state.running }); },
  fire(payload) {
    report('fire', { payload: payload === undefined ? null : payload,
      t: Date.now() });
  }
};
function dispatch(msg) {
  if (typeof msg === 'string') { msg = JSON.parse(msg); }
  if (!msg || typeof msg.type !== 'string') { return; }
  const fn = windowExports[msg.type];
  if (typeof fn === 'function') { fn.apply(windowExports, msg.args || []); }
  else { report('error', { where: 'dispatch', type: msg.type,
    error: 'no such command' }); }
}

async function main() {
  console.log('castcheck receiver simulation -> ' + ENDPOINT + '\n');

  // 1. Run the real dynamic test file. It uses new Function and reports.
  console.log('[1] inject + run tests/dynamic-newfunction.js');
  const code = readFileSync(TEST_FILE, 'utf8');
  const sandbox = { report, window: {}, Function, console: undefined };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'dynamic-newfunction.js' });
  await Promise.all(pending.splice(0));

  // 2. Dispatch a control message, calling window.exports.fire.
  console.log('\n[2] dispatch {"type":"fire"} -> window.exports.fire');
  dispatch({ type: 'fire', args: ['hello-from-runner'] });
  await Promise.all(pending.splice(0));

  // 3. Dedupe: post one record twice with the SAME eventId.
  console.log('\n[3] dedupe on a repeated eventId');
  const dup = { eventId: 'dup-demo-0001', name: 'baseline',
    payload: { note: 'relaunch replay' }, t: Date.now() };
  console.log('  first  ->', await postRecord(dup));
  console.log('  second ->', await postRecord(dup));

  // 4. Round-trip: read the events back.
  console.log('\n[4] GET /events?last=20');
  const rows = await (await fetch(BASE + '/events?last=20')).json();
  for (const e of rows) {
    console.log('  %s  %s', e.name.padEnd(22), JSON.stringify(e.payload));
  }
  console.log('\n  %d events stored', rows.length);
}

main().catch((e) => { console.error('demo failed:', e); process.exit(1); });
