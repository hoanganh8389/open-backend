// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — M4 one host, fault: the PostgreSQL server stops answering but does not go away
//   (docker pause: every process frozen, sockets stay open — like a stuck disk, a VM freeze or a network black hole). Unlike a restart or a
//   crash, nothing closes the connections, so a request can wait forever. Own throwaway container (fixtures/lf11-own-pg.mjs); no Docker or no
//   local postgres image ⇒ SKIP with the reason, never PASS. Every call is raced against a 30 s cap so the test itself cannot hang.
//   What is checked: while frozen, readiness answers 503 (database fail) within READY_BOUND_MS and a sign-in answers 5xx within
//   REQUEST_BOUND_MS (no hang); the process does not crash; after the server is unfrozen readiness and sign-in work again.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_pg_frozen';
const PASSWORD = 'LF11-owner-password-2026!';
const READY_BOUND_MS = 8_000;
const REQUEST_BOUND_MS = 20_000;
const CAP_MS = 30_000;
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-pgf', label: 'oc.lf11-pg-frozen' });
const { skip } = own;

let url, S;
if (!skip) {
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
}

const handles = [];
let paused = false;
after(async () => {
  if (paused) own.act(['unpause']);
  for (const h of handles) await h.close().catch(() => {});
});

async function q(sql) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}

/** Runs fn, never waits longer than CAP_MS: { ms, res } or { ms, hung: true }. */
async function timed(fn) {
  const t0 = Date.now(); let timer;
  const res = await Promise.race([fn(), new Promise((r) => { timer = setTimeout(() => r(null), CAP_MS); })]);
  clearTimeout(timer);
  return res === null ? { ms: Date.now() - t0, hung: true } : { ms: Date.now() - t0, res };
}

test('LF-11 fault: the PostgreSQL server freezes (no answer, sockets open) — readiness and requests answer in bounded time, the app recovers when it thaws', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    const s = await S.createServer({ profile: 'dev', auth: true });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' } });
    assert.equal((await ready()).statusCode, 200, 'ready before the freeze');
    for (let i = 0; i < 3; i++) assert.equal((await login()).statusCode, 200, 'sign-in before the freeze (pool has warm connections)');

    const p = own.act(['pause']);
    assert.equal(p.status, 0, p.stderr);
    paused = true;

    const r = await timed(ready);
    assert.ok(!r.hung, `readiness answers while the database is frozen (waited ${r.ms} ms, cap ${CAP_MS})`);
    assert.equal(r.res.statusCode, 503, r.res.body);
    assert.equal(r.res.json().error?.details?.checks?.database, 'fail', r.res.body);
    assert.equal(r.res.json().error?.details?.reason, 'DB_TIMEOUT', r.res.body);
    assert.ok(r.ms <= READY_BOUND_MS, `readiness answered in ${r.ms} ms (bound ${READY_BOUND_MS})`);

    const w = await timed(login);
    assert.ok(!w.hung, `a sign-in answers while the database is frozen (waited ${w.ms} ms, cap ${CAP_MS})`);
    assert.ok(w.res.statusCode >= 500 && w.res.statusCode < 600, `a sign-in while frozen fails as 5xx: ${w.res.statusCode} ${w.res.body}`);
    assert.equal(w.res.statusCode, 503, w.res.body);
    assert.equal(w.res.json().error?.details?.reason, 'DB_TIMEOUT', w.res.body);
    assert.ok(w.ms <= REQUEST_BOUND_MS, `the sign-in answered in ${w.ms} ms (bound ${REQUEST_BOUND_MS})`);

    t.diagnostic(`frozen: readiness ${r.ms} ms, sign-in ${w.ms} ms`);
    const u = own.act(['unpause']);
    assert.equal(u.status, 0, u.stderr);
    paused = false;
    let back = null;
    for (let i = 0; i < 60 && back?.statusCode !== 200; i++) { back = (await timed(ready)).res ?? null; if (back?.statusCode !== 200) await sleep(500); }
    assert.equal(back?.statusCode, 200, `ready again after the thaw: ${back?.body}`);
    const again = await timed(login);
    assert.equal(again.res?.statusCode, 200, `sign-in works after the thaw: ${again.res?.body ?? 'hung'}`);
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection during the freeze');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});

// The limits themselves, without Docker: a wait past the limit rejects with BIZCITY_DB_TIMEOUT, a late result is handed back to be released,
// and both a checkout timeout and a cancelled statement (57014) map to NOT_READY (not a bare 500).
test('LF-11 unit: withDbTimeout rejects in time and hands back a late result; DB_TIMEOUT maps to NOT_READY; env defaults are stated', async () => {
  const T = await import('../../platform/dist/db/timeouts.js');
  const E = await import('../../platform/dist/core/errors.js');
  let late = null;
  const t0 = Date.now();
  await assert.rejects(T.withDbTimeout(new Promise((r) => setTimeout(() => r('conn'), 300)), 50, 'unit', (v) => { late = v; }), (e) => e.code === 'BIZCITY_DB_TIMEOUT' && /50 ms \(unit\)/.test(e.message));
  assert.ok(Date.now() - t0 < 250, 'rejected at the limit, not when the work ended');
  await sleep(350);
  assert.equal(late, 'conn', 'the late result is handed to onLate (the pool connection gets released)');
  assert.equal(await T.withDbTimeout(Promise.resolve(7), 0, 'off'), 7, '0 = no limit');
  assert.equal(E.errorCodeOf(Object.assign(new Error('x'), { code: 'BIZCITY_DB_TIMEOUT' })), 'NOT_READY');
  assert.equal(E.errorCodeOf(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })), 'NOT_READY');
  const { env } = await import('../../platform/dist/config/env.js');
  for (const [k, v] of Object.entries({ DB_CONNECT_TIMEOUT_MS: 5000, DB_STATEMENT_TIMEOUT_MS: 60000, DB_QUERY_TIMEOUT_MS: 0, DB_READY_TIMEOUT_MS: 5000 })) {
    if (process.env[k] === undefined) assert.equal(env[k], v, `${k} default`);
  }
});
