// [2026-12-31 04:46 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the database's system role (0042) on a real PostgreSQL: privileges, lifecycle, name length.
//   (1) An owner without CREATEROLE: 0042 stops with BIZCITY_SYSTEM_ROLE_CREATE, rolls back (policy unchanged, 0042 still pending, no role); after the documented
//       remedy (a superuser creates the role and grants it WITH ADMIN OPTION) the same migrate passes. ensureSystemRole stops the same way when the role is gone.
//   (2) The role lives on the whole server, so it must leave with its database: dropping the test database (xoaCsdl), the down migration and a site purge
//       (dropSystemAccess) each leave 0 roles for that database.
//   (3) The name is 24 characters whatever the database name (63 bytes at most), and the same for the same database name.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import pg from 'pg';
import { base, csdlTrong, skip, tenCsdlRieng, xoaCsdl } from './_csdl.mjs';

const { runMigrations } = await import('../dist/db/migrate.js');
const { PLATFORM_MIGRATIONS_DIR } = await import('../dist/db/paths.js');
const { ensureSystemRole, ensureSystemLogin, dropSystemAccess } = await import('../dist/db/runtime-role.js');

const roleOf = (db) => `bizcity_sys_${createHash('md5').update(`bizcity-system@1:${db}`).digest('hex').slice(0, 12)}`;
const dbOf = (u) => new URL(u).pathname.slice(1);
const as = (u, user, pass) => { const x = new URL(u); x.username = user; x.password = pass; return x.toString(); };
async function q(u, text, values = []) {
  const c = new pg.Client({ connectionString: u }); await c.connect();
  try { return (await c.query(text, values)).rows; } finally { await c.end(); }
}
const roleExists = async (r) => (await q(base, 'SELECT count(*)::int AS n FROM pg_roles WHERE rolname = $1', [r]))[0].n === 1;
const migrate = (u) => runMigrations(() => {}, { connectionString: u, sources: [{ name: 'platform', dir: PLATFORM_MIGRATIONS_DIR }] });

const OWN = `h1own_${process.pid}`; const OWN_PW = createHash('sha256').update(`h1own-${process.pid}`).digest('hex').slice(0, 32);
after(async () => {
  if (skip) return;
  await q(base, `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${OWN}') THEN EXECUTE 'DROP OWNED BY ${OWN}'; EXECUTE 'DROP ROLE ${OWN}'; END IF; END $$`).catch(() => {});
});

test('(1) owner without CREATEROLE: 0042 stops with BIZCITY_SYSTEM_ROLE_CREATE and rolls back; after the remedy it applies; ensureSystemRole stops the same way', { skip, timeout: 240_000 }, async () => {
  const u = await csdlTrong('oc_t_h1_nocreaterole');
  const db = dbOf(u); const sys = roleOf(db);
  await q(base, `CREATE ROLE ${OWN} LOGIN NOCREATEROLE NOSUPERUSER NOBYPASSRLS NOCREATEDB PASSWORD '${OWN_PW}'`);
  await q(base, `ALTER DATABASE ${db} OWNER TO ${OWN}`);
  await q(u, `ALTER SCHEMA public OWNER TO ${OWN}`);
  const own = as(u, OWN, OWN_PW);
  try {
    await assert.rejects(migrate(own), (e) => { assert.match(String(e?.message), /BIZCITY_SYSTEM_ROLE_CREATE: .*\(needs CREATEROLE\)/); return true; }, 'coded stop');
    assert.deepEqual(await q(u, "SELECT name FROM schema_migrations WHERE name LIKE '0042%'"), [], '0042 still pending');
    assert.equal(await roleExists(sys), false, 'no system role');
    const def = (await q(u, "SELECT pg_get_functiondef('public.bizcity_tenant_visible(bigint)'::regprocedure) AS d"))[0].d;
    assert.ok(!/bizcity_system_role/.test(def), 'policy is the one before 0042');
    assert.equal((await q(u, "SELECT to_regproc('public.bizcity_system_role') AS f"))[0].f, null, 'no half-applied function');
    // the remedy the error names
    await q(base, `CREATE ROLE ${sys} NOLOGIN`);
    await q(base, `GRANT ${sys} TO ${OWN} WITH ADMIN OPTION`);
    // [2027-01-02 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-433 — what is pending from 0042 on is read from the migration folder, not written down: a later core migration (0043 …) is pending too and must not break this test
    const fromSystemRole = readdirSync(PLATFORM_MIGRATIONS_DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f) && f >= '0042_').sort();
    assert.equal(fromSystemRole[0], '0042_platform_vai_pham_vi_he_thong.sql', '0042 is the first one still pending');
    assert.deepEqual(await migrate(own), fromSystemRole);
    assert.equal((await q(own, "SELECT public.bizcity_system_role() AS r, pg_has_role(current_user, public.bizcity_system_role(), 'MEMBER') AS m"))[0].m, true);
    // the role gone again (a restore onto another server): ensureSystemRole cannot make it without CREATEROLE ⇒ coded stop, not a silent null
    await q(base, `DROP ROLE ${sys}`);
    await assert.rejects(ensureSystemRole(own), (e) => { assert.equal(e?.code, 'RUNTIME_ROLE_INVALID', String(e?.message)); assert.match(e.message, /BIZCITY_SYSTEM_ROLE_CREATE/); return true; });
  } finally {
    const admin = new pg.Client({ connectionString: base }); await admin.connect();
    try { await xoaCsdl(admin, db, true); } finally { await admin.end(); }
  }
  assert.equal(await roleExists(sys), false);
});

test('(2)+(3) a 63-byte database name: role name of 24 characters; dropping the database, the down migration and a site purge each leave 0 roles', { skip, timeout: 240_000 }, async () => {
  const stem = 'oc_t_h1len_';
  const pad = 63 - tenCsdlRieng(stem).length;
  const logical = `${stem}${'x'.repeat(pad)}`;
  const u = await csdlTrong(logical);
  const db = dbOf(u);
  assert.equal(Buffer.byteLength(db), 63, 'the longest database name PostgreSQL keeps');
  await migrate(u);
  const sys = (await q(u, 'SELECT public.bizcity_system_role() AS r'))[0].r;
  assert.equal(sys, roleOf(db), 'fixed from the database name');
  assert.equal(sys.length, 24);
  assert.equal(await roleExists(sys), true);
  // down migration: the policy back to 0039 AND the role gone
  await q(u, await readFile(new URL('../db/migrations/down/0042_platform_vai_pham_vi_he_thong.sql', import.meta.url), 'utf8'));
  assert.equal(await roleExists(sys), false, 'down drops the role');
  await q(u, "DELETE FROM schema_migrations WHERE name LIKE '0042%'");
  await migrate(u); // up again: same name, role back
  assert.equal((await q(u, 'SELECT public.bizcity_system_role() AS r'))[0].r, sys, 'same name again (reproducible)');
  // site purge: system login + system role of the site go
  const app = `h1app_${process.pid}`;
  await q(base, `CREATE ROLE ${app} LOGIN PASSWORD 'h1-app-pw'`);
  assert.deepEqual(await ensureSystemLogin(u, app, 'h1-app-pw'), { login: `${app}_sys` });
  const admin = new pg.Client({ connectionString: base }); await admin.connect();
  try {
    await xoaCsdl(admin, db, true); // the test helper drops the role too …
    assert.equal(await roleExists(sys), false, 'database dropped ⇒ its role gone');
    await q(base, `CREATE ROLE ${sys} NOLOGIN`);
    await q(base, `GRANT ${sys} TO ${app}_sys`);
    await dropSystemAccess(admin, app); // … and a site purge drops what is left: the system login and every system role it belongs to
    assert.equal(await roleExists(`${app}_sys`), false);
    assert.equal(await roleExists(sys), false);
    assert.equal((await admin.query(String.raw`SELECT count(*)::int AS n FROM pg_roles WHERE rolname = $1 OR rolname LIKE $2`, [sys, `${app}\_sys`])).rows[0].n, 0);
  } finally {
    await admin.query(`DROP ROLE IF EXISTS ${app}_sys, ${sys}, ${app}`).catch(() => undefined);
    await admin.end();
  }
});
