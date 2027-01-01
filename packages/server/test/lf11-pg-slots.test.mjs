// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 06:07 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 — M4 one host, fault: PostgreSQL has no connection slot left (SQLSTATE 53300
//   too_many_connections: another program, a leak, a second app on the same server). Own throwaway container (fixtures/lf11-own-pg.mjs), never the shared
//   test server; max_connections is lowered to 20 and a holder in this test takes every free slot. No Docker or no local postgres image ⇒ SKIP, never PASS.
//   Every call is raced against a 30 s cap so the test cannot hang.
//   Checked: (1) warm pool: a burst larger than the warm connections answers only 200 or 503 NOT_READY with a named reason, never 500, never a hang;
//   (2) cold pool (a fresh app process started while no slot is free): it starts, readiness answers 503 database fail, a sign-in answers 503 NOT_READY
//   DB_TOO_MANY_CONNECTIONS, both in bounded time; (3) the holder lets go ⇒ readiness 200 and sign-in 200 again in the same process; no uncaught error.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_pg_slots';
const PASSWORD = 'LF11-slots-owner-password-2026!';
const MAX_CONN = 20;
const BOUND_MS = 10_000;
const CAP_MS = 30_000;
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-slt', label: 'oc.lf11-pg-slots' });
const { skip } = own;

let url, S;
if (!skip) {
  await own.start();
  const a = new pg.Client({ connectionString: own.adminUrl }); await a.connect();
  try { await a.query(`ALTER SYSTEM SET max_connections = ${MAX_CONN}`); } finally { await a.end(); }
  const r = own.act(['restart', '-t', '30']);
  if (r.status !== 0) throw new Error(`docker restart failed: ${r.stderr}`);
  await own.waitAccepting();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
}

const held = [];
const release = async () => { while (held.length) await held.pop().end().catch(() => {}); };
const handles = [];
after(async () => { await release(); for (const h of handles) await h.close().catch(() => {}); });

/** Takes every free connection slot; returns how many it took and the error that stopped it (expected 53300). */
async function fillSlots() {
  for (let i = 0; i < MAX_CONN + 5; i++) {
    const c = new pg.Client({ connectionString: own.adminUrl, connectionTimeoutMillis: 5000 });
    c.on('error', () => {});
    try { await c.connect(); held.push(c); } catch (e) { await c.end().catch(() => {}); return { took: i, stop: e.code ?? e.message }; }
  }
  return { took: MAX_CONN + 5, stop: 'never refused' };
}
const APP = fileURLToPath(new URL('./fixtures/lf11-app.mjs', import.meta.url));
const mine = new Set();
after(() => { for (const ch of mine) if (ch.exitCode === null && ch.signalCode === null) ch.kill('SIGKILL'); });
/** Starts the LF-11 app fixture in a child process on this test's own database; resolves with { child, base }. */
async function startApp() {
  const child = spawn(process.execPath, [APP], { env: { ...process.env, DATABASE_URL: url }, stdio: ['ignore', 'pipe', 'pipe'] });
  mine.add(child);
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((ok, no) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = /LF11-PORT (\d+)/.exec(out); if (m) ok(Number(m[1])); });
    child.once('exit', (code) => no(new Error(`the app exited (${code}) before it listened: ${err.slice(-400)}`)));
  });
  return { child, base: `http://127.0.0.1:${port}` };
}
const asRes = async (r) => { const body = await r.text(); return { statusCode: r.status, body, json: () => JSON.parse(body) }; };
async function q(sql) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}
async function timed(fn) {
  const t0 = Date.now(); let timer;
  const res = await Promise.race([fn(), new Promise((r) => { timer = setTimeout(() => r(null), CAP_MS); })]);
  clearTimeout(timer);
  return res === null ? { ms: Date.now() - t0, hung: true } : { ms: Date.now() - t0, res };
}
const named = (res) => res.statusCode === 503 && res.json().error?.code === 'NOT_READY' && typeof res.json().error?.details?.reason === 'string';

// [2026-12-31 06:22 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 — L-380 — without Docker: 53300 maps to NOT_READY for traces, and DB_TOO_MANY_CONNECTIONS is a catalogued reason.
test('L-380: SQLSTATE 53300 maps to NOT_READY, and DB_TOO_MANY_CONNECTIONS is a catalogued reason (no Docker needed)', async () => {
  const E = await import('../../platform/dist/core/errors.js');
  const C = await import('../../contracts/dist/index.js');
  assert.equal(E.errorCodeOf(Object.assign(new Error('sorry, too many clients already'), { code: '53300' })), 'NOT_READY');
  assert.match(C.ERROR_REASONS.DB_TOO_MANY_CONNECTIONS, /53300/);
});

test('LF-11 fault: no PostgreSQL connection slot left (53300) — warm and cold pool answer 503 with a reason in bounded time, recover when slots free', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    assert.equal((await q('SHOW max_connections'))[0].max_connections, String(MAX_CONN), 'own server runs with the low limit');
    await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    const body = { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' };

    // (1) warm pool
    const a = await S.createServer({ profile: 'dev', auth: true });
    handles.push(a);
    await a.start({ port: 0, host: '127.0.0.1' });
    assert.equal((await a.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body })).statusCode, 200, 'sign-in before the fault');
    const f1 = await fillSlots();
    t.diagnostic(`warm: holder took ${f1.took} slots, stopped by ${f1.stop}`);
    assert.equal(f1.stop, '53300', 'the holder ran the server out of slots');
    const burst = await Promise.all(Array.from({ length: 15 }, () => timed(() => a.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body }))));
    const hung = burst.filter((b) => b.hung).length;
    const bad = burst.filter((b) => !b.hung && b.res.statusCode !== 200 && !named(b.res)).map((b) => `${b.res.statusCode} ${b.res.body.slice(0, 160)}`);
    t.diagnostic(`warm burst: ${burst.filter((b) => b.res?.statusCode === 200).length} × 200, ${burst.filter((b) => b.res && named(b.res)).length} × 503 named, slowest ${Math.max(...burst.map((b) => b.ms))} ms`);
    assert.equal(hung, 0, 'no request hangs on a warm pool with no free slot');
    assert.deepEqual(bad, [], 'a request that cannot get a connection answers 503 NOT_READY with a reason, never 500');
    // [2026-12-31 08:08 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — the warm pool keeps serving: before L-382 every sign-in held one runtime connection and waited for a second (the throttle), so 0 × 200
    assert.ok(burst.some((b) => b.res?.statusCode === 200), 'the already open connections still serve sign-ins (L-382)');
    await a.close();
    await release();

    // (2) cold pool: a fresh process (its own pool) starts while no slot is free. A child process, because close() ends this process's pool.
    const f2 = await fillSlots();
    assert.equal(f2.stop, '53300', `the holder took every slot again (${f2.took})`);
    const app = await timed(() => startApp());
    assert.ok(!app.hung, `the app starts while no slot is free (${app.ms} ms)`);
    const { base } = app.res;
    const ready = () => fetch(`${base}/api/v1/system/health/ready`).then(asRes);
    const login = () => fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(asRes);
    const r = await timed(ready);
    assert.ok(!r.hung && r.ms <= BOUND_MS, `readiness answered in ${r.ms} ms (bound ${BOUND_MS})`);
    assert.equal(r.res.statusCode, 503, r.res.body);
    assert.equal(r.res.json().error?.details?.checks?.database, 'fail', r.res.body);
    // [2026-12-31 10:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 gap — the public readiness answer names 53300 by its reason code, not only 'fail' (status().checks had 53300, the route had nothing)
    assert.equal(r.res.json().error?.details?.reason, 'DB_TOO_MANY_CONNECTIONS', `readiness 503 carries the reason: ${r.res.body}`);
    assert.deepEqual(r.res.json().error?.details?.reasons?.database, ['DB_TOO_MANY_CONNECTIONS'], r.res.body);
    const w = await timed(login);
    assert.ok(!w.hung && w.ms <= BOUND_MS, `a sign-in answered in ${w.ms} ms (bound ${BOUND_MS})`);
    assert.ok(named(w.res), `a sign-in with no slot answers 503 NOT_READY with a reason: ${w.res.statusCode} ${w.res.body}`);
    assert.equal(w.res.json().error.details.reason, 'DB_TOO_MANY_CONNECTIONS', w.res.body);
    t.diagnostic(`cold: start ${app.ms} ms, readiness ${r.ms} ms, sign-in ${w.ms} ms`);

    // (3) slots free again: the same process recovers, no restart
    await release();
    let back = null;
    for (let k = 0; k < 40 && back?.statusCode !== 200; k++) { back = (await timed(ready)).res ?? null; if (back?.statusCode !== 200) await sleep(500); }
    assert.equal(back?.statusCode, 200, `ready again once slots are free: ${back?.body}`);
    const again = await timed(login);
    assert.equal(again.res?.statusCode, 200, `sign-in works again: ${again.res?.body ?? 'hung'}`);
    assert.equal(app.res.child.exitCode, null, 'the app process never died');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
