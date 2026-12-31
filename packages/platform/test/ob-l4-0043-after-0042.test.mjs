// [2026-12-31 07:06 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — core migration 0043 (was numbered 0041) reaches a database built from main,
//   which already has 0042 (H1) and not this file. Both roads must apply exactly 0043: the one-database runner (`migrate apply`, by membership) and the
//   multi-site runner (`migrateSites`, which decides "up to date" by comparing the newest applied name with the newest file name — a file numbered BELOW
//   the newest applied one would be skipped there without a word; that is why the file is 0043, and L-381 fixes the class).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { base, csdlMoi, csdlTrong, HAU_TO, tenCsdlRieng } from './_csdl.mjs';

const pg = createRequire(import.meta.url)('pg');
const NEW = '0043_platform_pham_vi_chu.sql';
const PARENT = `oc_t_m43_cha_${HAU_TO}`;

// Multi-site settings BEFORE dist is loaded (env is read at load time), as in s046-luot-d2.
delete process.env.CONTROL_MIGRATIONS_DIR;
delete process.env.SITE_TEMPLATE_DB;
const ctlName = tenCsdlRieng('oc_t_m43_ctl');
Object.assign(process.env, {
  SITE_MODE: 'multi', SITE_ADMIN_HOST: 'quan-tri.m43.test', SITE_SECRET_KEY: 'k'.repeat(40), SITE_APP_PARENT_ROLE: PARENT,
  ...(base ? { CONTROL_DATABASE_URL: Object.assign(new URL(base), { pathname: `/${ctlName}` }).toString(), PROVISION_DATABASE_URL: base } : {}),
});
const appUrl = await csdlMoi('oc_t_m43_app');
if (appUrl) process.env.DATABASE_URL = appUrl;
const ctlUrl = await csdlTrong('oc_t_m43_ctl');
const oneUrl = await csdlTrong('oc_t_m43_one');
const siteUrl = await csdlTrong('oc_t_m43_site');
const skip = !base && 'không có TEST_DATABASE_URL';

const { runMigrations } = await import('../dist/db/migrate.js');
const { PLATFORM_MIGRATIONS_DIR } = await import('../dist/db/paths.js');
const Reg = await import('../dist/db/site-registry.js');
const P = await import('../dist/db/site-provisioner.js');
const { migrateSites } = await import('../dist/db/site-migrate.js');
const { setSiteModeForTest } = await import('../dist/db/site.js');

const q1 = async (url, sql, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };
const cleanup = [];
after(async () => { for (const f of cleanup.reverse()) await f().catch(() => undefined); });

/** The core migration folder as main has it: every file except 0043 (main's newest is 0042). */
function mainDir() {
  const d = mkdtempSync(path.join(os.tmpdir(), 'oc-m43-'));
  cpSync(PLATFORM_MIGRATIONS_DIR, d, { recursive: true, filter: (src) => !path.basename(src).startsWith('0043_') });
  cleanup.push(async () => rmSync(d, { recursive: true, force: true }));
  return d;
}
const typeOf = async (url, table, column) => (await q1(url, 'SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2', [table, column]))[0]?.data_type;
const newest = async (url) => (await q1(url, "SELECT max(name) AS v FROM schema_migrations WHERE name ~ '^[0-9]{4}_'"))[0].v;

test('main has 0042 but not 0043; this branch adds 0043 as the newest core file', () => {
  const files = readdirSync(PLATFORM_MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  assert.equal(files.at(-1), NEW, '0043 is the newest core migration');
  assert.ok(files.includes('0042_platform_vai_pham_vi_he_thong.sql'));
  assert.ok(!files.some((f) => f.startsWith('0041_')), 'no core file is numbered 0041');
});

test('one database built from main (…0042) gets exactly 0043 from runMigrations', { skip }, async () => {
  const main = mainDir();
  const first = await runMigrations(() => {}, { connectionString: oneUrl, dir: main });
  assert.equal(first.at(-1), '0042_platform_vai_pham_vi_he_thong.sql', 'the database is at main');
  assert.equal(await typeOf(oneUrl, 'user_role_assignments', 'scope_id'), 'bigint', 'main: scope_id still bigint');
  assert.deepEqual(await runMigrations(() => {}, { connectionString: oneUrl, dir: PLATFORM_MIGRATIONS_DIR }), [NEW]);
  assert.equal(await typeOf(oneUrl, 'user_role_assignments', 'scope_id'), 'text');
  assert.equal(await typeOf(oneUrl, 'entity_tasks', 'seat_scope_id'), 'text');
  assert.equal(await newest(oneUrl), NEW);
  assert.deepEqual(await runMigrations(() => {}, { connectionString: oneUrl, dir: PLATFORM_MIGRATIONS_DIR }), [], 'second run applies nothing');
});

test('a site built from main (schema_version …0042) gets exactly 0043 from migrateSites — not "up to date"', { skip }, async () => {
  const main = mainDir();
  await runMigrations(() => {}, { connectionString: siteUrl, dir: main });
  const siteDb = new URL(siteUrl).pathname.slice(1);
  await q1(base, `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${PARENT}') THEN CREATE ROLE ${PARENT} NOLOGIN; END IF; END $$`).catch((e) => { if (e.code !== '23505' && e.code !== '42710') throw e; });
  await Reg.configureSiteRegistryForTest(ctlUrl, 'k'.repeat(40));
  P.configureProvisionerForTest({ adminUrl: base, parentRole: PARENT, templateDb: undefined });
  setSiteModeForTest('multi');
  cleanup.push(async () => { await Reg.closeSiteRegistry(); await q1(base, `DROP ROLE IF EXISTS ${PARENT}`); });
  await Reg.ensureControlSchema();
  const was = await newest(siteUrl);
  assert.equal(was, '0042_platform_vai_pham_vi_he_thong.sql');
  await q1(ctlUrl, `INSERT INTO sites (id, slug, status, db_host, db_name, schema_version) VALUES ('01JM43SITE0000000000000000', $1, 'active', 'localhost', $2, $3)`, [`m43-${HAU_TO || 'x'}`, siteDb, was]);
  const report = await migrateSites({ dir: PLATFORM_MIGRATIONS_DIR, skipBackup: true, drainMs: 0 });
  const r = report.sites.find((x) => x.slug === `m43-${HAU_TO || 'x'}`);
  assert.equal(r?.outcome, 'migrated', `outcome ${r?.outcome} ${r?.error ?? ''}`);
  assert.deepEqual(r.applied, [NEW]);
  assert.equal(r.schemaVersion, NEW);
  assert.equal(await typeOf(siteUrl, 'user_role_assignments', 'scope_id'), 'text');
  assert.equal((await q1(ctlUrl, 'SELECT schema_version, status FROM sites WHERE db_name = $1', [siteDb]))[0].schema_version, NEW);
});
