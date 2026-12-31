// [2026-12-31 03:12 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — only members of the system role may open the RLS system scope.
//   Before: bizcity.tenant_scope is a user setting (USERSET), so the runtime role could set 'all' itself (SQL injection, or a module's own SQL) and read every tenant.
//   After (0042): the policy honours 'all' only when current_user is a member of bizcity_system; withSystemScope switches to that role for fn and back.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { sql } from 'kysely';
import { csdlMoi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_rls_system_role');
const A = '8201'; const B = '8202';
if (url) {
  const c0 = new pg.Client({ connectionString: url }); await c0.connect();
  try {
    for (const t of [A, B]) await c0.query('INSERT INTO tenants (id, code, name) VALUES ($1, $2, $2)', [t, `h1-${t}`]);
    await c0.query(`CREATE TABLE h1_rows (id bigint PRIMARY KEY, tenant_id bigint REFERENCES tenants(id), note text NOT NULL);
      ALTER TABLE h1_rows ENABLE ROW LEVEL SECURITY; ALTER TABLE h1_rows FORCE ROW LEVEL SECURITY;
      CREATE POLICY don_vi ON h1_rows USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));
      GRANT SELECT, INSERT, UPDATE, DELETE ON h1_rows TO oc_app;
      INSERT INTO h1_rows VALUES (1, ${A}, 'a'), (2, ${B}, 'b'), (3, NULL, 'he-thong');`);
  } finally { await c0.end(); }
}
const { db } = url ? await import('../dist/db/client.js') : {};
const { withRequestContext } = url ? await import('../dist/core/request-context.js') : {};
const { withSystemScope } = url ? await import('../dist/core/security/system-scope.js') : {};
after(() => db?.destroy());

const notes = async (conn) => (await conn.selectFrom('h1_rows').select('note').orderBy('id').execute()).map((r) => r.note);
const inTenant = (t, fn) => withRequestContext({ requestId: `h1-${t}`, correlationId: `h1-${t}`, tenantId: t }, fn);
const who = async (conn) => (await sql`SELECT current_user AS u`.execute(conn)).rows[0].u;

test('runtime role sets tenant_scope = all in its transaction ⇒ still only its own tenant (+ system rows)', { skip }, async () => {
  const seen = await inTenant(A, () => db.transaction().execute(async (tx) => {
    assert.equal(await who(tx), 'oc_app');
    await sql`SELECT set_config('bizcity.tenant_scope', 'all', true)`.execute(tx);
    return notes(tx);
  }));
  assert.deepEqual(seen, ['a', 'he-thong']);
});

test('runtime role sets tenant_scope = all with no tenant bound ⇒ only system rows, cannot write another tenant', { skip }, async () => {
  const seen = await db.transaction().execute(async (tx) => {
    await sql`SELECT set_config('bizcity.tenant_scope', 'all', true)`.execute(tx);
    return notes(tx);
  });
  await assert.rejects(db.transaction().execute(async (tx) => {
    await sql`SELECT set_config('bizcity.tenant_scope', 'all', true)`.execute(tx);
    await tx.insertInto('h1_rows').values({ id: 10, tenant_id: B, note: 'x' }).execute();
  }), /row-level security/);
  assert.deepEqual(seen, ['he-thong']);
});

test('withSystemScope still sees every tenant, and the caller is back to the runtime role right after fn', { skip }, async () => {
  await inTenant(A, () => db.transaction().execute(async (tx) => {
    const inside = await withSystemScope(tx, 'events.dispatch', async (st) => [await notes(st), await who(st)]);
    assert.deepEqual(inside, [['a', 'b', 'he-thong'], new URL(url).username], 'fn runs as the session login (a member), not the runtime role');
    assert.equal(await who(tx), 'oc_app', 'role restored after fn');
    assert.deepEqual(await notes(tx), ['a', 'he-thong'], 'scope restored after fn');
    await assert.rejects(withSystemScope(tx, 'events.dispatch', async () => { throw new Error('fn hỏng'); }), /fn hỏng/);
    assert.equal(await who(tx), 'oc_app', 'role restored after a throwing fn');
  }));
  assert.deepEqual(await withSystemScope(db, 'events.clock', (st) => notes(st)), ['a', 'b', 'he-thong']);
  await withSystemScope(db, 'events.clock', (st) => st.insertInto('h1_rows').values({ id: 11, tenant_id: B, note: 'he-thong-ghi' }).execute());
  assert.deepEqual(await inTenant(B, () => notes(db)), ['b', 'he-thong', 'he-thong-ghi']);
});


// The server logging in as the runtime role (APP_RUNTIME_PASSWORD, no DB_SET_ROLE): not a member, cannot SET ROLE to the system role.
//   Setting 'all' there gives nothing; withSystemScope needs the system login `<role>_sys` (ensureSystemLogin, derived password) and fails loudly without it.
const RT = `h1_rt_${process.pid}`; const RT_PW = 'h1RuntimeLoginPassword0123456789';
const rtUrl = () => { const u = new URL(url); u.username = RT; u.password = RT_PW; return u.toString(); };
const CHILD = `
  const { withSystemScope } = await import(process.env.H1_DIST + '/core/security/system-scope.js');
  const { db } = await import(process.env.H1_DIST + '/db/client.js');
  const { sql } = await import('kysely');
  const out = {};
  try {
    out.direct = (await db.transaction().execute(async (tx) => { await sql\`SELECT set_config('bizcity.tenant_scope', 'all', true)\`.execute(tx); return (await sql\`SELECT note FROM h1_rows ORDER BY id\`.execute(tx)).rows.map((r) => r.note); }));
    out.switchRole = await db.transaction().execute(async (tx) => { await sql\`SELECT set_config('role', public.bizcity_system_role(), true)\`.execute(tx); return 'ok'; }).catch((e) => e.code);
    out.scope = await withSystemScope(db, 'events.dispatch', async (tx) => ({ who: (await sql\`SELECT current_user AS u\`.execute(tx)).rows[0].u, notes: (await sql\`SELECT note FROM h1_rows ORDER BY id\`.execute(tx)).rows.map((r) => r.note) })).catch((e) => ({ err: e.details?.reason ?? e.message }));
  } finally { await db.destroy(); }
  console.log(JSON.stringify(out));`;
const runChild = async () => {
  const { spawnSync } = await import('node:child_process');
  const env = { ...process.env, DATABASE_URL: rtUrl(), H1_DIST: new URL('../dist', import.meta.url).href, OTEL_SDK_DISABLED: 'true' };
  delete env.DB_SET_ROLE; delete env.DB_SYSTEM_URL;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD], { env, cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};

test('runtime login (not a member): tenant_scope = all gives only system rows, SET ROLE to the system role is refused, withSystemScope without a system login fails loudly', { skip }, async () => {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { await c.query(`DROP ROLE IF EXISTS ${RT}_sys`); await c.query(`DROP ROLE IF EXISTS ${RT}`); await c.query(`CREATE ROLE ${RT} LOGIN PASSWORD '${RT_PW}' IN ROLE oc_app`); } finally { await c.end(); }
  const out = await runChild();
  assert.deepEqual(out.direct, ['he-thong'], 'all gives nothing to the runtime login');
  assert.equal(out.switchRole, '42501', 'cannot SET ROLE to the system role');
  assert.deepEqual(out.scope, { err: 'SYSTEM_SCOPE_NOT_MEMBER' }, 'no system login ⇒ NOT_READY, never 0 rows');
});

test('runtime login + system login made by ensureSystemLogin: withSystemScope runs on the system login and sees every tenant', { skip }, async () => {
  const { ensureSystemLogin } = await import('../dist/db/runtime-role.js');
  const made = await ensureSystemLogin(url, RT, RT_PW);
  assert.deepEqual(made, { login: `${RT}_sys` });
  const out = await runChild();
  assert.deepEqual(out.direct, ['he-thong'], 'the runtime connection itself still gets nothing');
  assert.deepEqual(out.scope, { who: `${RT}_sys`, notes: ['a', 'b', 'he-thong', 'he-thong-ghi'] });
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    const m = (await c.query("SELECT pg_has_role($1, public.bizcity_system_role(), 'MEMBER') AS rt, pg_has_role($2, public.bizcity_system_role(), 'MEMBER') AS sys", [RT, `${RT}_sys`])).rows[0];
    assert.deepEqual(m, { rt: false, sys: true }, 'only the system login is a member');
  } finally { await c.query(`DROP OWNED BY ${RT}_sys`).catch(() => undefined); // [2026-12-31 04:42 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 — its CONNECT on this database, or the DROP ROLE below fails
    await c.query(`DROP ROLE IF EXISTS ${RT}_sys`).catch(() => undefined); await c.query(`DROP ROLE IF EXISTS ${RT}`).catch(() => undefined); await c.end(); }
});

// [2026-12-31 04:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — 0042 applied but its role gone (restore onto another server, dropped by hand): RLS honours 'all' for
//   nobody, so withSystemScope must fail loudly (NOT_READY SYSTEM_SCOPE_NOT_MEMBER) instead of running fn and returning 0 tenant rows. migrate (ensureSystemRole) brings it back.
test('system role missing after 0042 ⇒ withSystemScope fails loudly; ensureSystemRole recreates it and the scope works again', { skip }, async () => {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  const sys = (await c.query('SELECT public.bizcity_system_role() AS r')).rows[0].r;
  try {
    await c.query(`DROP ROLE ${sys}`);
    const e = await withSystemScope(db, 'events.dispatch', (tx) => notes(tx)).then((r) => ({ ran: r }), (x) => ({ err: x?.details?.reason ?? String(x) }));
    assert.deepEqual(e, { err: 'SYSTEM_SCOPE_NOT_MEMBER' }, 'never a silent run with 0 tenant rows');
  } finally {
    const { ensureSystemRole } = await import('../dist/db/runtime-role.js');
    assert.equal(await ensureSystemRole(url), sys);
    await c.end();
  }
  assert.deepEqual(await withSystemScope(db, 'events.dispatch', (tx) => notes(tx)), ['a', 'b', 'he-thong', 'he-thong-ghi']);
});
