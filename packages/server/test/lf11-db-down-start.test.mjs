// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:53 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 — M4 one host, two faults the earlier slices left open:
//   (1) the app process starts while PostgreSQL is down (host reboot: the app container comes up before the database). createServer() and
//       start() must answer in bounded time (no hang), the process must not crash, readiness must say 503 while the database is down and 200
//       once it is up, and sign-in must work then without restarting the app.
//   (2) a query that runs past DB_STATEMENT_TIMEOUT_MS on a live database (slice 7 mapped SQLSTATE 57014 but only unit-tested it): PostgreSQL
//       cancels it, the request answers 503 NOT_READY reason DB_TIMEOUT, and the next request on the same pool works.
//   Own throwaway container (fixtures/lf11-own-pg.mjs); no Docker or no local postgres image ⇒ SKIP with the reason, never PASS.
//   DB_STATEMENT_TIMEOUT_MS is set to 1500 for this process before the platform is loaded (the pool reads it once).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_db_down_start';
const PASSWORD = 'LF11-owner-password-2026!';
const STATEMENT_MS = 1500;
const START_BOUND_MS = 20_000;
const CAP_MS = 60_000;
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-dbd', label: 'oc.lf11-db-down-start' });
const { skip } = own;

let url, S, P;
if (!skip) {
  process.env.DB_STATEMENT_TIMEOUT_MS = String(STATEMENT_MS);
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
  P = await import('../../platform/dist/db/client.js'); // same module the server uses (the pool with statement_timeout)
}

const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

async function q(sql) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}
async function timed(fn) {
  const t0 = Date.now(); let timer;
  const res = await Promise.race([fn().then((v) => ({ v }), (e) => ({ e })), new Promise((r) => { timer = setTimeout(() => r(null), CAP_MS); })]);
  clearTimeout(timer);
  return res === null ? { ms: Date.now() - t0, hung: true } : { ms: Date.now() - t0, ...res };
}

test('LF-11 fault: the app starts while PostgreSQL is down — bounded start, 503 until the database is up, then ready and sign-in without a restart; a statement past DB_STATEMENT_TIMEOUT_MS answers 503 DB_TIMEOUT', { skip, timeout: 400_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    const stop = own.act(['stop', '-t', '30']);
    assert.equal(stop.status, 0, stop.stderr);

    // (1) start with the database down
    const made = await timed(() => S.createServer({ profile: 'dev', auth: true }));
    assert.ok(!made.hung, `createServer answers while the database is down (waited ${made.ms} ms)`);
    t.diagnostic(`createServer with the database down: ${made.e ? `rejected (${made.e.code ?? ''} ${String(made.e.message).slice(0, 120)})` : 'resolved'} in ${made.ms} ms`);
    assert.ok(!made.e, `createServer does not refuse to build while the database is down: ${made.e?.message}`);
    const s = made.v; handles.push(s);
    s.app.get('/lf11-slow', { config: { public: true } }, async () => { await P.pool.query('SELECT pg_sleep($1)', [(STATEMENT_MS * 2) / 1000]); return { ok: true }; });
    const st = await timed(() => s.start({ port: 0, host: '127.0.0.1' }));
    assert.ok(!st.hung, `start() answers while the database is down (waited ${st.ms} ms)`);
    assert.ok(!st.e, `start() does not throw while the database is down: ${st.e?.message}`);
    assert.ok(made.ms + st.ms <= START_BOUND_MS, `build + start took ${made.ms + st.ms} ms (bound ${START_BOUND_MS})`);
    t.diagnostic(`start() with the database down: ${st.ms} ms, state ${s.status().state}`);
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' } });
    const down = await ready();
    assert.equal(down.statusCode, 503, down.body);
    assert.equal(down.json().error?.details?.checks?.database, 'fail', down.body);
    const live = await s.app.inject({ method: 'GET', url: '/api/v1/system/health' });
    assert.equal(live.statusCode, 200, `liveness stays 200 (the process is up): ${live.body}`);

    const up = own.act(['start']);
    assert.equal(up.status, 0, up.stderr);
    await own.waitAccepting();
    let back = null;
    for (let i = 0; i < 60 && back?.statusCode !== 200; i++) { back = await ready(); if (back.statusCode !== 200) await sleep(500); }
    assert.equal(back?.statusCode, 200, `ready once the database is up, without restarting the app: ${back?.body}`);
    const signin = await login();
    assert.equal(signin.statusCode, 200, `sign-in works once the database is up: ${signin.body}`);
    t.diagnostic(`after the database came up: state ${s.status().state}`);
    assert.equal(s.status().state, 'READY', 'the instance state follows readiness back to READY (contract: READY ⇄ DEGRADED)');

    // (2) a statement past the limit on a live database
    const slow = await timed(() => s.app.inject({ method: 'GET', url: '/lf11-slow' }));
    assert.ok(!slow.hung && !slow.e, `the slow request answers (${slow.ms} ms)`);
    assert.equal(slow.v.statusCode, 503, slow.v.body);
    assert.equal(slow.v.json().error?.code, 'NOT_READY', slow.v.body);
    assert.equal(slow.v.json().error?.details?.reason, 'DB_TIMEOUT', slow.v.body);
    assert.ok(slow.ms >= STATEMENT_MS - 200 && slow.ms < STATEMENT_MS * 2, `cancelled near the limit: ${slow.ms} ms (limit ${STATEMENT_MS}, query ${STATEMENT_MS * 2})`);
    t.diagnostic(`slow statement: 503 DB_TIMEOUT after ${slow.ms} ms`);
    // the other direction: the database goes away while the instance is READY ⇒ the next readiness probe moves it to DEGRADED
    const stop2 = own.act(['stop', '-t', '30']);
    assert.equal(stop2.status, 0, stop2.stderr);
    assert.equal((await ready()).statusCode, 503);
    assert.equal(s.status().state, 'DEGRADED', 'a failing readiness probe moves READY to DEGRADED');
    const up2 = own.act(['start']);
    assert.equal(up2.status, 0, up2.stderr);
    await own.waitAccepting();
    back = null;
    for (let i = 0; i < 60 && back?.statusCode !== 200; i++) { back = await ready(); if (back.statusCode !== 200) await sleep(500); }
    assert.equal(back?.statusCode, 200, back?.body);
    assert.equal(s.status().state, 'READY', 'and the next passing probe moves it back');
    assert.equal((await login()).statusCode, 200, 'the pool still serves the next request');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});

// [2026-12-31 04:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 — the rule itself, without Docker: only READY / DEGRADED move, and only when the probe disagrees with the state
test('LF-11 unit: readinessEvent — READY ⇄ DEGRADED by the probe result, nothing else moves', async () => {
  const { readinessEvent, decideInstance } = await import('../dist/state.js');
  const V = [['READY', true, null], ['READY', false, 'degrade'], ['DEGRADED', false, null], ['DEGRADED', true, 'recover'],
    ['STARTING', false, null], ['DRAINING', true, null], ['STOPPED', false, null], ['START_FAILED', true, null], ['CREATED', false, null]];
  for (const [s, ok, ev] of V) {
    assert.equal(readinessEvent(s, ok), ev, `${s} healthy=${ok}`);
    if (ev) assert.ok(decideInstance(s, ev), `${s} --${ev}--> is a legal transition`);
  }
});
