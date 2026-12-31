// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 12:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 10 — M4 one host, fault: a network black hole between the app and PostgreSQL.
//   Packets are dropped, nothing is closed: no RST, no FIN, the server process keeps running. Slice 7 froze the server with docker pause, but
//   on Docker Desktop that also dropped the idle connections, so the warm-connection case was not proven there. Here a TCP relay in this
//   process sits between the app and its own throwaway PostgreSQL (fixtures/lf11-own-pg.mjs); in black-hole mode it stops moving bytes in
//   both directions on every open socket and on every new one, and closes nothing. When the network heals it moves them again, which is what
//   TCP retransmission does. Difference from a kernel drop: a NEW connection's TCP handshake completes at the relay, so the client waits on
//   the PostgreSQL startup reply, not on SYN; DB_CONNECT_TIMEOUT_MS covers both.
//   Checked with the defaults (no env set): with warm pool connections, readiness answers 503 database fail DB_TIMEOUT and a sign-in answers
//   503 NOT_READY DB_TIMEOUT, each within the bound; the process does not crash; after the heal both work again. No Docker or no local
//   postgres image ⇒ SKIP, never PASS.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createRequire } from 'node:module';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_db_blackhole';
const PASSWORD = 'LF11-owner-password-2026!';
const READY_BOUND_MS = 8_000;
const REQUEST_BOUND_MS = 8_000;
const CAP_MS = 30_000;
const own = ownPg({ prefix: 'oc-lf11-pgb', label: 'oc.lf11-db-blackhole' });
const { skip } = own;

/** TCP relay to target; hole(true) stops moving bytes on every socket (open and new) without closing any; hole(false) moves them again. */
function relay(target) {
  let holed = false; const pairs = new Set();
  const server = net.createServer((c) => {
    const pair = { c, u: null, started: false };
    pairs.add(pair);
    const startUpstream = () => {
      if (pair.started) return; pair.started = true;
      pair.u = net.connect(target.port, target.host);
      c.pipe(pair.u); pair.u.pipe(c);
      const end = () => { pairs.delete(pair); c.destroy(); pair.u?.destroy(); };
      c.on('error', end); pair.u.on('error', end); c.on('close', end); pair.u.on('close', end);
    };
    if (holed) c.pause(); else startUpstream();
    pair.start = startUpstream;
  });
  return {
    server,
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))),
    hole(on) {
      holed = on;
      for (const p of pairs) {
        if (on) { p.c.pause(); p.u?.pause(); } else if (!p.started) { p.c.resume(); p.start(); } else { p.c.resume(); p.u?.resume(); }
      }
    },
    close: () => new Promise((r) => { for (const p of pairs) { p.c.destroy(); p.u?.destroy(); } server.close(() => r()); }),
  };
}

const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
let S, R, direct;
if (!skip) {
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  const url = await C.csdlMoi(LOGIC);
  direct = url;
  const u = new URL(url);
  R = relay({ host: u.hostname, port: Number(u.port) });
  const rp = await R.listen();
  // the runtime pool is created on first use: point the platform at the relay before anything opens it (migrations already ran direct)
  const { env } = await import('../../platform/dist/config/env.js');
  u.host = `127.0.0.1:${rp}`;
  env.DATABASE_URL = u.toString();
  S = await import('../dist/index.js');
}

const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); if (R) await R.close(); });

async function timed(fn) {
  const t0 = Date.now(); let timer;
  const res = await Promise.race([fn(), new Promise((r) => { timer = setTimeout(() => r(null), CAP_MS); })]);
  clearTimeout(timer);
  return res === null ? { ms: Date.now() - t0, hung: true } : { ms: Date.now() - t0, res };
}

test('LF-11 fault: network black hole to PostgreSQL (packets dropped, nothing closed) — readiness and sign-in answer 503 DB_TIMEOUT in bounded time, recover after the heal', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    const { env } = await import('../../platform/dist/config/env.js');
    if (process.env.DB_CONNECT_TIMEOUT_MS === undefined) assert.equal(env.DB_CONNECT_TIMEOUT_MS, 5000, 'the default, nothing set');
    if (process.env.DB_READY_TIMEOUT_MS === undefined) assert.equal(env.DB_READY_TIMEOUT_MS, 5000, 'the default, nothing set');
    const c = new pg.Client({ connectionString: direct }); await c.connect(); // direct to PostgreSQL, not through the relay
    try { await c.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING"); } finally { await c.end(); }
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    const s = await S.createServer({ profile: 'dev', auth: true });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' } });
    assert.equal((await ready()).statusCode, 200, 'ready through the relay');
    for (let i = 0; i < 3; i++) assert.equal((await login()).statusCode, 200, 'sign-in through the relay (warm pool connections)');

    R.hole(true);
    const r = await timed(ready);
    assert.ok(!r.hung, `readiness answers inside the black hole (waited ${r.ms} ms)`);
    assert.equal(r.res.statusCode, 503, r.res.body);
    assert.equal(r.res.json().error?.details?.reason, 'DB_TIMEOUT', r.res.body);
    assert.ok(r.ms <= READY_BOUND_MS, `readiness answered in ${r.ms} ms (bound ${READY_BOUND_MS})`);
    const w = await timed(login);
    assert.ok(!w.hung, `a sign-in answers inside the black hole (waited ${w.ms} ms)`);
    assert.equal(w.res.statusCode, 503, w.res.body);
    assert.equal(w.res.json().error?.details?.reason, 'DB_TIMEOUT', w.res.body);
    assert.ok(w.ms <= REQUEST_BOUND_MS, `sign-in answered in ${w.ms} ms (bound ${REQUEST_BOUND_MS})`);
    t.diagnostic(`black hole: readiness ${r.ms} ms, sign-in ${w.ms} ms`);

    R.hole(false);
    let back = null;
    for (let i = 0; i < 60 && back?.statusCode !== 200; i++) { back = (await timed(ready)).res ?? null; if (back?.statusCode !== 200) await sleep(500); }
    assert.equal(back?.statusCode, 200, `ready again after the heal: ${back?.body}`);
    const again = await timed(login);
    assert.equal(again.res?.statusCode, 200, `sign-in works after the heal: ${again.res?.body ?? 'hung'}`);
    assert.equal(s.status().state, 'READY', 'instance state back to READY (L-329)');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
