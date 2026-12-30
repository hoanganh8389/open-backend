// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:35 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 3 — M4 one host, fault: the PostgreSQL server itself restarts under a running app.
//   The test runs its OWN throwaway PostgreSQL container (unique name, label, free 127.0.0.1 port) and removes it at the end. It never
//   touches the shared test server or any other container: every docker stop / start / rm goes through ownCt(), which accepts only the
//   name this process generated. No Docker or no local postgres image ⇒ the test is SKIP with the reason (never PASS).
//   What is checked (no timing claim): the app process does not crash, readiness answers 503 with the database check while the server is
//   down and 200 again after it starts, a write while it is down fails as 5xx (no hang), the postmaster really restarted, every session
//   acknowledged before the restart is still there, a refresh token from before still refreshes, and writes work afterwards.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
// [2026-12-31 02:44 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 — the own-container code moved to fixtures/lf11-own-pg.mjs (shared with the crash test); behaviour unchanged
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_pg_restart';
const PASSWORD = 'LF11-owner-password-2026!';
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-pgr', label: 'oc.lf11-pg-restart' });
const { NAME, ownCt, skip } = own;

let url, S;
if (!skip) {
  await own.start(); // this process only: TEST_DATABASE_URL now points at the test's own server, before the helper reads it
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
}

const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

async function q(sql) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}

test('LF-11 guard: the test acts only on the container it created', () => {
  assert.throws(() => ownCt('ob-baseline-pg'), /refuses/);
  assert.throws(() => ownCt('oc-test-pg'), /refuses/);
  assert.throws(() => ownCt(`${NAME}x`), /refuses/);
  assert.equal(ownCt(NAME), NAME);
});

test('LF-11 fault: the PostgreSQL server restarts under a running app — no crash, readiness says so and recovers, nothing acknowledged is lost, writes resume', { skip, timeout: 300_000 }, async () => {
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
    const untilReady = async (tries = 120) => { let r = null; for (let i = 0; i < tries && r?.statusCode !== 200; i++) { r = await ready(); if (r.statusCode !== 200) await sleep(500); } return r; };

    assert.equal((await ready()).statusCode, 200, 'ready before the restart');
    const acked = [];
    for (let i = 0; i < 5; i++) { const r = await login(); assert.equal(r.statusCode, 200, r.body); acked.push(r.json().data.refreshToken); }
    const sessionsBefore = (await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n;
    assert.ok(sessionsBefore >= 5, `the 5 acknowledged sign-ins left their session rows (${sessionsBefore})`);
    const startBefore = (await q('SELECT pg_postmaster_start_time()::text AS t'))[0].t;

    // 1) the server stops (docker stop: PostgreSQL's fast shutdown)
    const stop = own.act(['stop', '-t', '30']);
    assert.equal(stop.status, 0, stop.stderr);
    const down = await ready();
    assert.equal(down.statusCode, 503, down.body);
    assert.equal(down.json().error?.details?.checks?.database, 'fail', down.body);
    const w = await login();
    assert.ok(w.statusCode >= 500 && w.statusCode < 600, `a write while the server is down fails as 5xx, not a hang: ${w.statusCode}`);

    // 2) it starts again on the same data
    const start = own.act(['start']);
    assert.equal(start.status, 0, start.stderr);
    await own.waitAccepting();
    const back = await untilReady();
    assert.equal(back.statusCode, 200, `ready again after the server restarted: ${back.body}`);

    const startAfter = (await q('SELECT pg_postmaster_start_time()::text AS t'))[0].t;
    assert.notEqual(startAfter, startBefore, 'the PostgreSQL server really restarted (postmaster start time changed)');
    const sessionsAfter = (await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n;
    assert.equal(sessionsAfter, sessionsBefore, 'every session acknowledged before the restart is still there, and the failed write left nothing');
    const ref = await s.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: acked[0], refreshTransport: 'body' } });
    assert.equal(ref.statusCode, 200, `a refresh token from before the restart still refreshes: ${ref.body}`);
    const again = await login();
    assert.equal(again.statusCode, 200, again.body);
    assert.equal((await q("SELECT count(*)::int AS n FROM users WHERE email = 'owner@main.local'"))[0].n, 1, 'the owner written before the restart is still there');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection during the restart');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
