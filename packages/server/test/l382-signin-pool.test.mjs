// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 07:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — concurrent sign-ins on a HEALTHY database must all succeed. The sign-in action runs inside the
//   action transaction (one pool connection) and counts the IP throttle on the global pool (a second connection, held at the same time). With as many sign-ins
//   at once as the pool has connections, every one holds one and waits for a second: the pool starves itself until DB_CONNECT_TIMEOUT_MS.
//   Shared test database as oc_app, no Docker.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const POOL_MAX = 10; // packages/platform/src/db/client.ts
const N = POOL_MAX + 4;
const CONNECT_MS = 10_000; // the deadlock shows as failures (0 × 200), not slowness: a wide limit keeps CPU-bound scrypt under load from looking like it
const PASSWORD = 'L382-dung-mat-khau-dai-1';
process.env.DB_SET_ROLE = 'oc_app';
process.env.DB_CONNECT_TIMEOUT_MS = String(CONNECT_MS);
const url = skip ? null : await csdlMoi('oc_t_l382_signin');
const S = skip ? null : await import('../dist/index.js');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
// [2026-12-31 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — side connections of this database, counted by name: a quiet site holds none
const sideConns = async () => Number((await q("SELECT count(*) AS n FROM pg_stat_activity WHERE application_name = 'bizcity-side' AND datname = current_database()"))[0].n);
async function q(sql) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql)).rows; } finally { await c.end(); } }

test(`L-382: ${N} sign-ins at once on a healthy database (pool ${POOL_MAX}) all answer 200, none waits for the connect timeout`, { skip, timeout: 120_000 }, async (t) => {
  const s = await S.createServer({ profile: 'dev', auth: true });
  handles.push(s);
  await s.start({ port: 0, host: '127.0.0.1' });
  const sideAtStart = await sideConns();
  t.diagnostic(`side connections after start(): ${sideAtStart}`);
  assert.equal(sideAtStart, 0, 'no side connection before the first sign-in');
  await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
  await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
  const body = { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' };
  const one = (i) => { const t0 = Date.now(); return s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body, remoteAddress: `10.82.0.${i + 1}` }).then((r) => ({ ms: Date.now() - t0, code: r.statusCode, body: r.body })); };
  assert.equal((await one(200)).code, 200, 'one sign-in alone works');

  const res = await Promise.all(Array.from({ length: N }, (_, i) => one(i)));
  const ok = res.filter((r) => r.code === 200).length;
  const slowest = Math.max(...res.map((r) => r.ms));
  t.diagnostic(`${N} at once: ${ok} × 200, others ${JSON.stringify(res.filter((r) => r.code !== 200).map((r) => `${r.code} ${JSON.parse(r.body).error?.details?.reason ?? JSON.parse(r.body).error?.code}`).slice(0, 4))}, slowest ${slowest} ms`);
  assert.equal(ok, N, `every sign-in succeeds on a healthy database (${ok}/${N})`);
  const sideAfter = await sideConns();
  t.diagnostic(`side connections after the sign-ins: ${sideAfter}`);
  assert.ok(sideAfter >= 1 && sideAfter <= 2, `the sign-ins opened the side pool, at most 2 (${sideAfter})`);
  assert.ok(slowest < CONNECT_MS, `none waited for the connect timeout (${slowest} ms ≥ ${CONNECT_MS} ms means the pool starved itself)`);
});

// [2026-12-31 07:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 / L-383 — the side pool's contract, on the same server: a wrong password still counts
//   (the counter commits while the action rolls back); no free side connection ⇒ a named 503 in bounded time, never a sign-in let through uncounted;
//   no free runtime connection ⇒ a named 503 DB_TIMEOUT, not a bare 500 (pg-pool's own wait limit had no code, L-383).
const C = skip ? null : await import('../../platform/dist/db/client.js');
/** Holds `n` connections of a Kysely instance until the returned function is called. */
async function hold(kdb, n) {
  let free; const gate = new Promise((r) => { free = r; });
  const got = []; const runs = [];
  for (let i = 0; i < n; i++) runs.push(kdb.connection().execute(async () => { got.push(i); await gate; }));
  for (let k = 0; k < 100 && got.length < n; k++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(got.length, n, `held ${n} connections`);
  return async () => { free(); await Promise.all(runs); };
}
const named503 = (r, reason) => r.code === 503 && JSON.parse(r.body).error?.code === 'NOT_READY' && JSON.parse(r.body).error?.details?.reason === reason;

test('L-382: the side pool — wrong password counts though the action rolls back; no free side connection ⇒ named 503, never 200; no free runtime connection ⇒ named 503 (L-383)', { skip, timeout: 120_000 }, async (t) => {
  const s = handles[0];
  assert.ok(s, 'server from the first test');
  const body = { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' };
  const call = (payload, i) => { const t0 = Date.now(); return s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload, remoteAddress: `10.83.0.${i}` }).then((r) => ({ ms: Date.now() - t0, code: r.statusCode, body: r.body })); };
  const count = async () => Number((await q("SELECT failed_login_count AS n FROM users WHERE lower(email) = 'owner@main.local'"))[0].n);

  const before = await count();
  assert.equal((await call({ ...body, password: 'sai-mat-khau-hoan-toan' }, 1)).code, 401, 'wrong password ⇒ 401');
  assert.equal(await count(), before + 1, 'the failure counter committed although the sign-in action rolled back');
  assert.equal((await call(body, 2)).code, 200, 'right password resets it');
  assert.equal(await count(), 0);

  const freeSide = await hold(C.sideDb, 2);
  let r;
  try { r = await call(body, 3); } finally { await freeSide(); }
  t.diagnostic(`side pool full: ${r.code} in ${r.ms} ms`);
  assert.ok(named503(r, 'DB_TIMEOUT'), `no free side connection ⇒ named 503 DB_TIMEOUT, never let through: ${r.code} ${r.body.slice(0, 200)}`);
  assert.ok(r.ms < CONNECT_MS * 2, `bounded (${r.ms} ms)`);
  assert.equal((await call(body, 4)).code, 200, 'side pool free again ⇒ sign-in works');

  const freeMain = await hold(C.db, POOL_MAX);
  try { r = await call(body, 5); } finally { await freeMain(); }
  t.diagnostic(`runtime pool full: ${r.code} in ${r.ms} ms`);
  assert.ok(named503(r, 'DB_TIMEOUT'), `no free runtime connection ⇒ named 503 DB_TIMEOUT, not 500: ${r.code} ${r.body.slice(0, 200)}`);
  assert.equal((await call(body, 6)).code, 200, 'runtime pool free again ⇒ sign-in works');
  await new Promise((res) => setTimeout(res, 11_000));
  const sideIdle = await sideConns();
  t.diagnostic(`side connections 11 s after the last sign-in: ${sideIdle}`);
  assert.equal(sideIdle, 0, 'idle side connections close after 10 s');
});
