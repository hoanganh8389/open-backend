// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 2 — M4 one host, fault: the app process is killed (SIGKILL, no shutdown) and started again.
//   Only processes this test spawned are killed, by their own handle; the database is this test's own throwaway one (csdlMoi) and is not faulted.
//   Checks (no timing claim): the killed process is gone; every sign-in that was answered 200 before the kill left its session row (nothing acknowledged
//   is lost); a refresh token issued before the kill still works on the new process; the new process answers ready and takes writes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { csdlMoi, tenCsdlRieng, skip } from '../../platform/test/_csdl.mjs';

const LOGIC = 'oc_t_lf11_app_kill';
const url = await csdlMoi(LOGIC);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const S = await import('../dist/index.js');
const APP = fileURLToPath(new URL('./fixtures/lf11-app.mjs', import.meta.url));
const PASSWORD = 'LF11-kill-owner-password-2026!';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const mine = new Set();
after(() => { for (const ch of mine) if (ch.exitCode === null && ch.signalCode === null) ch.kill('SIGKILL'); });

/** Starts the app in a child process on this test's database; resolves with { child, base, exited }. */
async function startApp() {
  assert.equal(new URL(url).pathname.slice(1), tenCsdlRieng(LOGIC), 'the child only ever gets this test\'s own database');
  const child = spawn(process.execPath, [APP], { env: { ...process.env, DATABASE_URL: url }, stdio: ['ignore', 'pipe', 'pipe'] });
  mine.add(child);
  const exited = new Promise((ok) => child.once('exit', (code, signal) => ok({ code, signal })));
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((ok, no) => {
    let out = '';
    const t = setTimeout(() => no(new Error(`the app did not start in 60 s: ${err.slice(-400)}`)), 60_000);
    child.stdout.on('data', (d) => { out += d; const m = /LF11-PORT (\d+)/.exec(out); if (m) { clearTimeout(t); ok(Number(m[1])); } });
    child.once('exit', (code) => { clearTimeout(t); no(new Error(`the app exited (${code}) before it listened: ${err.slice(-400)}`)); });
  });
  return { child, base: `http://127.0.0.1:${port}`, exited };
}

/** Kills a child this test spawned, and only such a child. */
function kill(child) {
  if (!mine.has(child)) throw new Error('LF-11 kills only processes it started');
  child.kill('SIGKILL');
}

const post = (base, p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const login = (base) => post(base, '/api/v1/auth/login', { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' });
async function untilReady(base) {
  let last = null;
  for (let i = 0; i < 40; i++) {
    try { last = await fetch(`${base}/api/v1/system/health/ready`); if (last.status === 200) return 200; } catch { /* not listening yet */ }
    await sleep(250);
  }
  return last?.status ?? 0;
}
const sessions = async () => {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query('SELECT count(*)::int AS n FROM user_sessions')).rows[0].n; } finally { await c.end(); }
};

test('LF-11 guard: only processes this test started are killed', { skip }, () => {
  assert.throws(() => kill({ kill() {} }), /only processes it started/);
});

test('LF-11 app kill: SIGKILL mid-traffic, start again — nothing acknowledged is lost, a pre-kill session still refreshes, ready and writable again', { skip, timeout: 240_000 }, async (tt) => {
  const t = new pg.Client({ connectionString: url }); await t.connect();
  try { await t.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING"); } finally { await t.end(); }
  await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });

  const a = await startApp();
  assert.equal(await untilReady(a.base), 200, 'first process ready');
  const t1 = Date.now();
  const first = await login(a.base);
  tt.diagnostic(`one sign-in on this machine: ${Date.now() - t1} ms`); // [2026-12-31 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 L-332 — measured: longer than the old fixed 150 ms before the kill
  assert.equal(first.status, 200, await first.clone().text());
  const refreshToken = (await first.json()).data.refreshToken;
  assert.ok(refreshToken, 'a refresh token in the body');

  // traffic in flight, then SIGKILL: count only the sign-ins that were answered 200
  const base0 = await sessions();
  let acked = 0;
  // [2026-12-31 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 L-332 — kill after the FIRST answered sign-in (bounded), not after a fixed 150 ms: one sign-in here takes longer than 150 ms, so the
  //   old test killed before any answer (acked 0, red 3/3 on clean main). The rest of the 30 are still in flight, so the kill is still mid-traffic.
  let firstAck; const answered = new Promise((ok) => { firstAck = ok; });
  const t0 = Date.now();
  const inFlight = Array.from({ length: 30 }, (_, i) => sleep(i * 15).then(() => login(a.base)).then((r) => { if (r.status === 200) { acked++; firstAck(); } }, () => {}));
  const gotOne = await Promise.race([answered.then(() => true), sleep(30_000).then(() => false)]);
  assert.ok(gotOne, 'no sign-in was answered within 30 s of starting the traffic — the app is not serving, the kill would prove nothing');
  tt.diagnostic(`first answered sign-in after ${Date.now() - t0} ms; killing with ${30 - acked} of 30 not yet answered`);
  kill(a.child);
  const gone = await a.exited;
  await Promise.all(inFlight);
  assert.ok(gone.signal === 'SIGKILL' || gone.code !== 0, `the first process is gone (${JSON.stringify(gone)})`);
  assert.ok(acked >= 1, `some sign-ins were answered before the kill (${acked})`);
  assert.ok(acked < 30, `the kill came mid-traffic: not every sign-in was answered (${acked} of 30)`); // [2026-12-31 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 L-332
  const after1 = await sessions();
  assert.ok(after1 - base0 >= acked, `every acknowledged sign-in left its session row (${after1 - base0} rows ≥ ${acked} answered)`);

  const b = await startApp();
  assert.equal(await untilReady(b.base), 200, 'the new process answers ready');
  const r = await post(b.base, '/api/v1/auth/refresh', { refreshToken, refreshTransport: 'body' });
  assert.equal(r.status, 200, `a session from before the kill still refreshes: ${await r.clone().text()}`);
  const w = await login(b.base);
  assert.equal(w.status, 200, 'writes work on the new process');
  assert.ok((await sessions()) > after1, 'the new write is stored');
  kill(b.child); await b.exited;
});
