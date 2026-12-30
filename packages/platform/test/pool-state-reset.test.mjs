// [2026-12-31 03:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 POOL-STATE-RESET (H0, L-319) — the pool hands each checkout a clean RLS state:
//   a session-level set_config left on a pooled connection by one request (an injection, a module's own SQL) must not reach the next request
//   of another tenant on the SAME connection. Before the fix: the checkout never reset bizcity.tenant_scope, and re-set bizcity.tenant_id only
//   when its cached key changed ⇒ both leaked (red: tenant B saw tenant A's rows). Same backend pid is asserted, so the case is real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_pool_reset');
const { db } = await import('../dist/db/client.js');
const { sql } = await import('kysely');
const { withRequestContext } = await import('../dist/core/request-context.js');
const { withSystemScope } = await import('../dist/core/security/system-scope.js');

let A, B;
before(async () => {
  if (skip) return;
  A = await themDonVi(url, 'pool-a'); B = await themDonVi(url, 'pool-b');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { await c.query("INSERT INTO audit_logs (id, tenant_id, actor, action, object_type) SELECT 9300 + g, $1, 'x', 'y', 'z' FROM generate_series(1, 5) g", [A]); } finally { await c.end(); }
});
after(async () => { await db.destroy(); });

const as = (tenantId, fn) => withRequestContext({ requestId: `r-${tenantId}`, correlationId: 'c', tenantId }, fn);
const seenOfA = () => sql`SELECT count(*)::int AS n, pg_backend_pid() AS pid FROM audit_logs WHERE tenant_id = ${A}`.execute(db).then((r) => r.rows[0]);

test('H0: a session-level bizcity.tenant_scope = all left by one request does not reach the next request of another tenant', { skip }, async () => {
  const first = await as(B, async () => { const r = await seenOfA(); await sql`SELECT set_config('bizcity.tenant_scope', 'all', false)`.execute(db); return r; });
  assert.equal(first.n, 0, 'B does not see A before anything');
  const next = await as(B, seenOfA);
  assert.equal(next.pid, first.pid, 'same pooled connection (the case is real)');
  assert.equal(next.n, 0, `the next request of B saw ${next.n} row(s) of A: the scope survived the checkout`);
  const other = await as(A, seenOfA);
  assert.equal(other.n, 5, 'A still sees its own rows');
});

test('H0: a session-level bizcity.tenant_id switched by one request does not reach the next request of the same tenant key', { skip }, async () => {
  const first = await as(B, async () => { const r = await seenOfA(); await sql`SELECT set_config('bizcity.tenant_id', ${A}, false)`.execute(db); return r; });
  const next = await as(B, seenOfA);
  assert.equal(next.pid, first.pid, 'same pooled connection');
  assert.equal(next.n, 0, `the next request of B saw ${next.n} row(s) of A: the switched tenant survived because the cached key did not change`);
});

test('H0: withSystemScope still sees every tenant inside, and nothing after', { skip }, async () => {
  const inside = await as(B, () => withSystemScope(db, 'events.metrics', async (tx) => (await sql`SELECT count(*)::int AS n FROM audit_logs WHERE tenant_id = ${A}`.execute(tx)).rows[0].n));
  assert.equal(inside, 5);
  assert.equal((await as(B, seenOfA)).n, 0);
});
