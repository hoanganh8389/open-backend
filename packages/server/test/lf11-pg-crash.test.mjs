// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:44 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 — M4 one host, fault: the PostgreSQL server CRASHES (SIGKILL) under a running app.
//   Same isolation as the restart test (fixtures/lf11-own-pg.mjs): the test's own throwaway container, every docker action through ownCt(),
//   removed at the end; no Docker or no local image ⇒ SKIP with the reason, never PASS.
//   Checked (no timing claim): after docker kill -s KILL and a start on the same data, PostgreSQL ran crash recovery (its own log says so and
//   replayed WAL), readiness is 503 while it is down and 200 after, every committed write is there (committed probe rows, every sign-in
//   answered 200), nothing from an open transaction appears, the indexes pass amcheck, an old refresh token works, writes resume, no crash.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_pg_crash';
const PASSWORD = 'LF11-owner-password-2026!';
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-pgc', label: 'oc.lf11-pg-crash' });
const { NAME, ownCt, skip } = own;

let url, S;
if (!skip) {
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
}
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

async function q(sql, params) {
  const c = new pg.Client({ connectionString: url }); c.on('error', () => {}); await c.connect();
  try { return (await c.query(sql, params)).rows; } finally { await c.end().catch(() => {}); }
}

test('LF-11 crash guard: the test acts only on the container it created', () => {
  assert.throws(() => ownCt('ob-baseline-pg'), /refuses/);
  assert.throws(() => ownCt('oc-test-pg'), /refuses/);
  assert.throws(() => ownCt(`${NAME}x`), /refuses/);
  assert.equal(ownCt(NAME), NAME);
});

test('LF-11 crash: PostgreSQL is killed (SIGKILL) under a running app — crash recovery runs, committed writes survive, nothing half-written appears, writes resume', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    // a probe table of the test (owner role, outside the app's tables): committed rows vs rows of a transaction left open at the crash
    await q('CREATE TABLE lf11_probe (id bigserial PRIMARY KEY, tag text NOT NULL, n int NOT NULL)');
    await q('CREATE INDEX lf11_probe_tag ON lf11_probe (tag)');

    const s = await S.createServer({ profile: 'dev', auth: true });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' } });
    const untilReady = async (tries = 120) => { let r = null; for (let i = 0; i < tries && r?.statusCode !== 200; i++) { r = await ready(); if (r.statusCode !== 200) await sleep(500); } return r; };
    assert.equal((await ready()).statusCode, 200, 'ready before the crash');

    // committed before the crash: 5 sign-ins answered 200, 500 probe rows in committed transactions (after the last checkpoint ⇒ only in WAL)
    const first = await login(); assert.equal(first.statusCode, 200, first.body);
    const oldRefresh = first.json().data.refreshToken;
    for (let i = 0; i < 4; i++) assert.equal((await login()).statusCode, 200);
    for (let k = 0; k < 5; k++) await q("INSERT INTO lf11_probe (tag, n) SELECT 'committed', g FROM generate_series(1, 100) g");
    const sessionsBefore = (await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n;
    const startBefore = (await q('SELECT pg_postmaster_start_time()::text AS t'))[0].t;

    // left open at the crash: a transaction with 300 rows, never committed
    const open = new pg.Client({ connectionString: url }); open.on('error', () => {});
    await open.connect();
    await open.query('BEGIN');
    await open.query("INSERT INTO lf11_probe (tag, n) SELECT 'half', g FROM generate_series(1, 300) g");
    await open.query("UPDATE lf11_probe SET n = -n WHERE tag = 'committed'");

    // sign-ins in flight while the server is killed: only those answered 200 count as acknowledged
    // [2026-12-31 02:47 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 — kill only once ≥ 2 sign-ins were answered 200 and others are still pending
    //   (a fixed 120 ms kill came before any answer: 0/20 acknowledged, so the in-flight part checked nothing)
    let ok200 = 0;
    const inflight = Array.from({ length: 40 }, (_, i) => sleep(i * 25).then(login).then((r) => { if (r.statusCode === 200) ok200++; return r; }));
    for (let i = 0; i < 200 && ok200 < 2; i++) await sleep(20);
    assert.ok(ok200 >= 2, 'some sign-ins were acknowledged before the kill');
    const kill = own.act(['kill', '-s', 'KILL']);
    assert.equal(kill.status, 0, kill.stderr);
    const answered = await Promise.all(inflight);
    const acked = answered.filter((r) => r.statusCode === 200).length;
    for (const r of answered) assert.ok(r.statusCode === 200 || (r.statusCode >= 500 && r.statusCode < 600), `a sign-in during the crash is 200 or 5xx: ${r.statusCode}`);
    await open.end().catch(() => {});

    const down = await ready();
    assert.equal(down.statusCode, 503, down.body);
    assert.equal(down.json().error?.details?.checks?.database, 'fail', down.body);

    // start on the same data: PostgreSQL must run crash recovery
    const start = own.act(['start']);
    assert.equal(start.status, 0, start.stderr);
    await own.waitAccepting();
    const back = await untilReady();
    assert.equal(back.statusCode, 200, `ready again after crash recovery: ${back.body}`);
    const log = own.act(['logs']);
    const pgLog = `${log.stdout}\n${log.stderr}`;
    assert.match(pgLog, /database system was interrupted|not properly shut down/, 'PostgreSQL saw an unclean shutdown');
    assert.match(pgLog, /automatic recovery in progress/, 'PostgreSQL ran crash recovery');
    assert.match(pgLog, /redo starts at/, 'crash recovery replayed WAL');

    const startAfter = (await q('SELECT pg_postmaster_start_time()::text AS t'))[0].t;
    assert.notEqual(startAfter, startBefore, 'the server really restarted');
    const rows = await q("SELECT tag, count(*)::int AS n, sum(n)::bigint AS s FROM lf11_probe GROUP BY tag ORDER BY tag");
    assert.deepEqual(rows.map((r) => [r.tag, r.n, Number(r.s)]), [['committed', 500, 5 * 5050]], 'every committed probe row is there with its committed value; no row or update of the open transaction');
    const sessionsAfter = (await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n;
    assert.ok(sessionsAfter >= sessionsBefore + acked, `every sign-in answered 200 left its session (${sessionsAfter} ≥ ${sessionsBefore} + ${acked})`);
    assert.ok(sessionsAfter <= sessionsBefore + inflight.length, `no session appears beyond the sign-ins sent (${sessionsAfter} ≤ ${sessionsBefore} + ${inflight.length})`);
    await q('CREATE EXTENSION IF NOT EXISTS amcheck');
    const idx = await q("SELECT c.oid::regclass::text AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am a ON a.oid = c.relam WHERE a.amname = 'btree' AND i.indrelid IN ('user_sessions'::regclass, 'lf11_probe'::regclass)");
    assert.ok(idx.length >= 2, 'indexes to check');
    for (const { name } of idx) await q('SELECT bt_index_check($1::regclass, true)', [name]);

    const ref = await s.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: oldRefresh, refreshTransport: 'body' } });
    assert.equal(ref.statusCode, 200, `a refresh token from before the crash still refreshes: ${ref.body}`);
    assert.equal((await login()).statusCode, 200, 'a new write works after recovery');
    t.diagnostic(`in-flight sign-ins: ${acked}/${inflight.length} answered 200; sessions ${sessionsBefore} → ${sessionsAfter}; amcheck on ${idx.length} indexes`);
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection during the crash');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
