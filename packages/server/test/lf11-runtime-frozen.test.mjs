// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 06:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 L-415 — M4 one host, fault: PostgreSQL freezes (docker pause: sockets stay open) while a delivery of the
//   event runtime has a statement in flight. statement_timeout is enforced by the server, so a frozen server cannot cancel it, and DB_QUERY_TIMEOUT_MS (the
//   client-side limit) defaults to 0 = off. Before L-415 the stop() returned by startEventRuntime() waited for that statement forever (red: still waiting at the
//   45 s cap, 2 of 2 runs), and closeDb() waited for the busy pool connection, so a graceful shutdown hung. Now both wait at most SHUTDOWN_GRACE_MS and name what
//   they abandon; with a healthy database the running work still finishes before stop() returns. Own throwaway container (fixtures/lf11-own-pg.mjs);
//   no Docker or no local postgres image ⇒ SKIP with the reason, never PASS. Every wait is raced against CAP_MS so the test itself cannot hang.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_runtime_frozen';
const STOP_BOUND_MS = 15_000;
const CAP_MS = 45_000;
const own = ownPg({ prefix: 'oc-lf11-rtf', label: 'oc.lf11-runtime-frozen' });
const { skip } = own;

let E, D, T, K, T1;
if (!skip) {
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  await C.csdlMoi(LOGIC);
  E = await import('../../platform/dist/core/events.js');
  D = await import('../../platform/dist/db/client.js');
  T = await import('../../platform/dist/db/timeouts.js');
  ({ sql: K } = await import('kysely'));
  T1 = await C.themDonVi(process.env.DATABASE_URL, 'rtf-1');
}

let paused = false;
after(async () => { if (paused) own.act(['unpause']); await D?.closeDb().catch(() => {}); });

/** Runs fn, never waits longer than CAP_MS: { ms } or { ms, hung: true }. */
async function timed(fn) {
  const t0 = Date.now(); let timer;
  const res = await Promise.race([fn().then(() => 'done'), new Promise((r) => { timer = setTimeout(() => r(null), CAP_MS); })]);
  clearTimeout(timer);
  return res === null ? { ms: Date.now() - t0, hung: true } : { ms: Date.now() - t0 };
}

// One subscriber per case; its handler signals when it starts, then keeps a statement (pg_sleep) in flight. No timeoutMs, as a subscriber may have.
const starts = {};
const finished = [];
const subscriber = (id, secs) => E.defineSubscriber({ id, module: 'lf11', on: [`${id}.happened`], async handle(ctx) {
  starts[id]?.(); await K`SELECT pg_sleep(${secs})`.execute(ctx.tx); finished.push(id);
} });
if (!skip) E.registerSubscribers([subscriber('lf11.healthy', 2), subscriber('lf11.frozen', 3)]);
const emit = (id) => D.db.transaction().execute((trx) => E.emitEvent(trx, { tenantId: T1, type: `${id}.happened`, subject: `${id}.doc:1`, source: 'lf11', data: {}, actor: { kind: 'system', id: 'lf11' } }));
const started = (id) => new Promise((r) => { starts[id] = r; });
const logger = (into) => ({ warn: (o, m) => into.push(['warn', m ?? '', o]), error: (o, m) => into.push(['error', m ?? '', o]) });

test('LF-11 unit: settledWithin says whether work settled in time; the shutdown grace is stated', { skip }, async () => {
  assert.equal(T.SHUTDOWN_GRACE_MS, 10_000);
  assert.equal(await T.settledWithin(sleep(20), 500), true);
  assert.equal(await T.settledWithin(Promise.reject(new Error('x')), 500), true, 'a rejection is settled');
  const t0 = Date.now();
  assert.equal(await T.settledWithin(new Promise(() => {}), 100), false);
  assert.ok(Date.now() - t0 < 1_000, 'gave up at the limit');
});

test('LF-11: healthy database — stop() still waits for the delivery in flight (it finishes, nothing is abandoned)', { skip, timeout: 60_000 }, async () => {
  const logged = [];
  const go = started('lf11.healthy');
  await emit('lf11.healthy');
  const stop = E.startEventRuntime(logger(logged));
  assert.ok(!(await timed(() => go)).hung, 'the dispatcher picked the delivery up');
  const s = await timed(stop);
  assert.ok(!s.hung && s.ms >= 1_000, `stop() waited for the running delivery (${s.ms} ms, handler sleeps 2 s)`);
  assert.ok(finished.includes('lf11.healthy'), 'the delivery finished before stop() returned');
  assert.deepEqual(logged.filter(([, , o]) => o?.evt === 'bizcity.event.runtime_stop_abandoned'), [], 'no loop abandoned');
});

test('LF-11 fault: PostgreSQL freezes with a delivery statement in flight — stop() and closeDb() return in bounded time and name what they abandon', { skip, timeout: 180_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  const logged = [];
  try {
    const go = started('lf11.frozen');
    await emit('lf11.frozen');
    const stop = E.startEventRuntime(logger(logged));
    assert.ok(!(await timed(() => go)).hung, 'the dispatcher picked the delivery up');
    await sleep(500); // the pg_sleep statement is on the wire (unfrozen it would end within ~3 s)
    const p = own.act(['pause']);
    assert.equal(p.status, 0, p.stderr);
    paused = true;
    await sleep(1_000);
    const s = await timed(stop);
    t.diagnostic(`stop() while frozen: ${s.hung ? `still waiting after ${s.ms} ms (cap)` : `${s.ms} ms`}`);
    assert.ok(!s.hung, `stop() of the event runtime returns while PostgreSQL is frozen (waited ${s.ms} ms, cap ${CAP_MS})`);
    assert.ok(s.ms <= STOP_BOUND_MS, `stop() returned in ${s.ms} ms (bound ${STOP_BOUND_MS})`);
    const w = logged.find(([, , o]) => o?.evt === 'bizcity.event.runtime_stop_abandoned');
    assert.ok(w, `a warning says what was abandoned: ${JSON.stringify(logged.map(([l, m]) => [l, m]))}`);
    assert.ok(w[2].loops.includes('dispatcher sự kiện'), `the warning names the dispatcher: ${JSON.stringify(w[2].loops)}`);
    assert.equal(finished.includes('lf11.frozen'), false, 'the frozen delivery did not finish');
    const c = await timed(() => D.closeDb());
    t.diagnostic(`closeDb() while frozen: ${c.hung ? `still waiting after ${c.ms} ms (cap)` : `${c.ms} ms`}`);
    assert.ok(!c.hung && c.ms <= STOP_BOUND_MS, `closeDb() returns while PostgreSQL is frozen (${c.ms} ms, bound ${STOP_BOUND_MS})`);
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection during the freeze');
  } finally {
    if (paused) { own.act(['unpause']); paused = false; }
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
