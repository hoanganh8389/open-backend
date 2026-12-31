// [2026-12-31 05:43 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C (L-333, owner approved option C on top of H1) — instance backup as the README's owner, with FORCE RLS.
//   The README's migrate login is a NON-superuser owner. Core tables have FORCE ROW LEVEL SECURITY, so that owner is under RLS like everyone else:
//   plain pg_dump stops ("query would be affected by row-level security policy"), and pg_dump --enable-row-security alone dumps only the system rows.
//   Option C: pg_dump runs with --enable-row-security and bizcity.tenant_scope = 'all' (PGOPTIONS) as a member of the system role (0042), the manifest
//   counts every table in that same scope, and a backup whose counts are lower than what the owner sees in system scope is refused.
//   Real Postgres, pg tools inside the test container (TEST_PG_CONTAINER); every operation in its own process (fixtures/backup-op.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, csdlTrong, skip as noDb, xoaCsdl } from '../../platform/test/_csdl.mjs';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !noDb && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = noDb || (!coDocker && `không có container ${CT} có pg_dump (đặt TEST_PG_CONTAINER)`);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const OP = fileURLToPath(new URL('./fixtures/backup-op.mjs', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'bkrls-'));
const OWN = `bkrls_own_${process.pid}`; const OWN_PW = `bkrls${process.pid}pw`;
const as = (u, user, pass) => { const x = new URL(u); x.username = user; x.password = pass; return x.toString(); };
const q = async (url, sql, args = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };
const op = (url, arg, extra = {}) => {
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true', ...extra };
  delete env.DB_SET_ROLE;
  const r = spawnSync(process.execPath, [OP, JSON.stringify(arg)], { env, encoding: 'utf8', timeout: 300_000 });
  try { return JSON.parse(r.stdout); } catch { throw new Error(`backup-op gave no JSON (exit ${r.status}): ${(r.stderr || r.stdout).slice(-800)}`); }
};
let src;
after(async () => {
  rmSync(dir, { recursive: true, force: true });
  if (noDb) return;
  const admin = new pg.Client({ connectionString: base }); await admin.connect();
  try {
    if (src) await xoaCsdl(admin, new URL(src).pathname.slice(1), true).catch(() => {});
    for (const d of (await admin.query("SELECT datname FROM pg_database WHERE datdba = (SELECT oid FROM pg_roles WHERE rolname = $1)", [OWN]).catch(() => ({ rows: [] }))).rows) await xoaCsdl(admin, d.datname, true).catch(() => {});
    await admin.query(`DROP OWNED BY ${OWN}`).catch(() => {}); await admin.query(`DROP ROLE IF EXISTS ${OWN}`).catch(() => {});
  } finally { await admin.end(); }
});

test('README owner (no superuser), FORCE RLS, two tenants: backup keeps every row, the manifest counts them, verify restores the same counts', { skip, timeout: 900_000 }, async () => {
  src = await csdlTrong('oc_t_bkrls');
  const db = new URL(src).pathname.slice(1);
  await q(base, `CREATE ROLE ${OWN} LOGIN CREATEROLE CREATEDB NOSUPERUSER NOBYPASSRLS PASSWORD '${OWN_PW}'`);
  await q(base, `ALTER DATABASE ${db} OWNER TO ${OWN}`);
  await q(src, `ALTER SCHEMA public OWNER TO ${OWN}`);
  const own = as(src, OWN, OWN_PW);
  const m0 = op(own, { op: 'migrate' });
  assert.equal(m0.ok, true, JSON.stringify(m0.error));
  // data of two tenants, written by a superuser (bypasses RLS): what an install has after a few days
  await q(src, "INSERT INTO tenants (id, code, name) VALUES (9101, 'bk-a', 'A'), (9102, 'bk-b', 'B')");
  await q(src, "INSERT INTO audit_logs (id, tenant_id, actor, action, object_type) SELECT 900000 + g, CASE WHEN g % 2 = 0 THEN 9101 ELSE 9102 END, 'bk', 'thu', 'bk' FROM generate_series(1, 20) g");
  const truth = Number((await q(src, 'SELECT count(*)::int AS n FROM audit_logs'))[0].n);
  assert.ok((await q(src, "SELECT relforcerowsecurity AS f FROM pg_class WHERE relname = 'audit_logs'"))[0].f, 'audit_logs has FORCE RLS');

  // [2026-12-31 06:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C (L-333) — the silent-loss case: row security on, scope forgotten ⇒ the dump holds 0 tenant rows. Before C it was written as a good backup.
  const lost = op(own, { op: 'create', dir, keep: 3, prefix: 'bkrls-lost' }, { TEST_DUMP_NO_SCOPE: '1' });
  assert.equal(lost.ok, false, 'a dump without the tenant rows is never written as a backup');
  assert.equal(lost.error.code, 'UAR_BACKUP_INVALID');
  assert.match(lost.error.message, /BACKUP_ROW_COUNT/);
  assert.ok(lost.error.details.some((d) => d.startsWith(`public.audit_logs: dump 0 row(s), database ${truth}`)), JSON.stringify(lost.error.details));

  const r = op(own, { op: 'create', dir, keep: 3, prefix: 'bkrls' });
  assert.equal(r.ok, true, `backup as the README owner: ${JSON.stringify(r.error)}`);
  const m = JSON.parse(readFileSync(`${r.data.file}.manifest.json`, 'utf8'));
  assert.equal(m.rows['public.audit_logs'], truth, 'the manifest counts every tenant, not only the system rows');
  assert.equal(m.rows['public.tenants'], Number((await q(src, 'SELECT count(*)::int AS n FROM tenants'))[0].n));

  const v = op(own, { op: 'verify', file: r.data.file, adminUrl: own });
  assert.equal(v.ok, true, `verify as the same owner: ${JSON.stringify(v.error)}`);
  assert.equal(v.data.restoredRows, Object.values(m.rows).reduce((a, n) => a + n, 0), 'restored row count = manifest');
});
