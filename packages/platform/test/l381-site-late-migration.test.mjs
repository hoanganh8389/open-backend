// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 08:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 — multi-site `migrateSites` decided "up to date" by comparing the site's schema_version
//   (newest applied name) with the newest file name. A pending file numbered BELOW the newest applied one (a branch merged late, a fix numbered into a gap)
//   was skipped without a word on every site, while `migrate apply` on one database applies it (by membership). It must decide by the set of pending files.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { base, csdlMoi, csdlTrong, HAU_TO, tenCsdlRieng } from './_csdl.mjs';

const pg = createRequire(import.meta.url)('pg');
const PARENT = `oc_t_l381_cha_${HAU_TO}`;
const LATE = '0041_zz_l381_late.sql';

delete process.env.CONTROL_MIGRATIONS_DIR;
delete process.env.SITE_TEMPLATE_DB;
const ctlName = tenCsdlRieng('oc_t_l381_ctl');
Object.assign(process.env, {
  SITE_MODE: 'multi', SITE_ADMIN_HOST: 'quan-tri.l381.test', SITE_SECRET_KEY: 'k'.repeat(40), SITE_APP_PARENT_ROLE: PARENT,
  ...(base ? { CONTROL_DATABASE_URL: Object.assign(new URL(base), { pathname: `/${ctlName}` }).toString(), PROVISION_DATABASE_URL: base } : {}),
});
const appUrl = await csdlMoi('oc_t_l381_app');
if (appUrl) process.env.DATABASE_URL = appUrl;
const ctlUrl = await csdlTrong('oc_t_l381_ctl');
const siteUrl = await csdlTrong('oc_t_l381_site');
const skip = !base && 'không có TEST_DATABASE_URL';

const { runMigrations, requiredSchemaVersion } = await import('../dist/db/migrate.js');
const { PLATFORM_MIGRATIONS_DIR } = await import('../dist/db/paths.js');
const Reg = await import('../dist/db/site-registry.js');
const P = await import('../dist/db/site-provisioner.js');
const { migrateSites } = await import('../dist/db/site-migrate.js');
const { setSiteModeForTest } = await import('../dist/db/site.js');

const q1 = async (url, sql, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };
const cleanup = [];
after(async () => { for (const f of cleanup.reverse()) await f().catch(() => undefined); });

/** A copy of the core migration folder; `late` adds a file numbered below the newest one. */
function coreDir(late) {
  const d = mkdtempSync(path.join(os.tmpdir(), 'oc-l381-'));
  cpSync(PLATFORM_MIGRATIONS_DIR, d, { recursive: true });
  if (late) writeFileSync(path.join(d, LATE), 'CREATE TABLE IF NOT EXISTS l381_late (id int);\n');
  cleanup.push(async () => rmSync(d, { recursive: true, force: true }));
  return d;
}
const slug = `l381-${HAU_TO || 'x'}`;

test('L-381: a site whose newest migration is current still gets a pending file numbered below it', { skip }, async () => {
  const full = coreDir(false);
  const newestFile = readdirSync(full).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().at(-1);
  assert.ok(LATE < newestFile, `${LATE} sorts below ${newestFile}`);
  await runMigrations(() => {}, { connectionString: siteUrl, dir: full });
  const siteDb = new URL(siteUrl).pathname.slice(1);
  await q1(base, `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${PARENT}') THEN CREATE ROLE ${PARENT} NOLOGIN; END IF; END $$`).catch((e) => { if (e.code !== '23505' && e.code !== '42710') throw e; });
  await Reg.configureSiteRegistryForTest(ctlUrl, 'k'.repeat(40));
  P.configureProvisionerForTest({ adminUrl: base, parentRole: PARENT, templateDb: undefined });
  setSiteModeForTest('multi');
  cleanup.push(async () => { await Reg.closeSiteRegistry(); await q1(base, `DROP ROLE IF EXISTS ${PARENT}`); });
  await Reg.ensureControlSchema();
  await q1(ctlUrl, `INSERT INTO sites (id, slug, status, db_host, db_name, schema_version) VALUES ('01JL381SITE000000000000000', $1, 'active', 'localhost', $2, $3)`, [slug, siteDb, newestFile]);

  const withLate = coreDir(true);
  assert.equal(requiredSchemaVersion(withLate), newestFile, 'the newest file name did not change, so schema_version alone cannot see the late file');
  const report = await migrateSites({ dir: withLate, skipBackup: true, drainMs: 0 });
  const r = report.sites.find((x) => x.slug === slug);
  assert.equal(r?.outcome, 'migrated', `outcome ${r?.outcome} ${r?.error ?? ''} — a pending file below the newest one must not be skipped`);
  assert.deepEqual(r.applied, [LATE]);
  assert.equal((await q1(siteUrl, "SELECT to_regclass('l381_late') IS NOT NULL AS ok"))[0].ok, true, 'the late file ran on the site');
  assert.equal((await q1(ctlUrl, 'SELECT status FROM sites WHERE slug = $1', [slug]))[0].status, 'active', 'the site is back in service');

  const again = await migrateSites({ dir: withLate, skipBackup: true, drainMs: 0 });
  assert.equal(again.sites.find((x) => x.slug === slug)?.outcome, 'up-to-date', 'nothing pending ⇒ up to date, no upgrade window');
});

// [2026-12-31 09:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 (module case, OB-L0 2026-12-31: fold in, fail safe) — the same blind spot for module migrations
//   passed through `extra`: core unchanged, an app adds a module migration ⇒ every site reported up to date and the module file never ran. With a probe
//   (`extraPending`) the site is migrated exactly when something is pending; without one, no site is reported up to date and the report says why.
const MOD_FILES = ['0001_mod_a.sql', '0002_mod_b.sql'];
/** A stand-in for the app's module migrations: records applied files in l381_mod_applied of the site database. */
function moduleStep(files) {
  const calls = [];
  const done = async (url) => { await q1(url, 'CREATE TABLE IF NOT EXISTS l381_mod_applied (name text PRIMARY KEY)'); return new Set((await q1(url, 'SELECT name FROM l381_mod_applied')).map((r) => r.name)); };
  const extra = async (url) => { calls.push('extra'); const d = await done(url); const todo = files.filter((f) => !d.has(f)); for (const f of todo) await q1(url, 'INSERT INTO l381_mod_applied (name) VALUES ($1)', [f]); return todo; };
  const extraPending = async (url) => { calls.push('pending'); const d = await done(url); return files.filter((f) => !d.has(f)); };
  return { extra, extraPending, calls };
}
const siteRow = async () => (await q1(ctlUrl, 'SELECT status, schema_version FROM sites WHERE slug = $1', [slug]))[0];

test('L-381 module case: core unchanged, an app adds a module migration ⇒ migrateSites applies it, then reports up to date', { skip }, async () => {
  const dir = coreDir(true);
  const first = moduleStep(MOD_FILES.slice(0, 1));
  let rep = await migrateSites({ dir, skipBackup: true, drainMs: 0, extra: first.extra, extraPending: first.extraPending });
  assert.equal(rep.sites.find((x) => x.slug === slug)?.outcome, 'migrated', 'first module file reaches the site');
  rep = await migrateSites({ dir, skipBackup: true, drainMs: 0, extra: first.extra, extraPending: first.extraPending });
  assert.equal(rep.sites.find((x) => x.slug === slug)?.outcome, 'up-to-date', 'nothing pending ⇒ up to date');

  const later = moduleStep(MOD_FILES); // the app ships 0002; core files unchanged
  rep = await migrateSites({ dir, skipBackup: true, drainMs: 0, extra: later.extra, extraPending: later.extraPending });
  const r = rep.sites.find((x) => x.slug === slug);
  assert.equal(r?.outcome, 'migrated', `outcome ${r?.outcome} ${r?.error ?? ''} — a pending module file must not be reported up to date`);
  assert.deepEqual(r.applied, ['0002_mod_b.sql']);
  assert.equal((await siteRow()).status, 'active');
});

test('L-381 module case, no probe: `extra` without `extraPending` ⇒ no site is up to date; the report says MODULE_PENDING_UNKNOWN with a hint', { skip }, async () => {
  const dir = coreDir(true);
  const step = moduleStep(MOD_FILES); // everything already applied by the previous test
  const rep = await migrateSites({ dir, skipBackup: true, drainMs: 0, extra: step.extra });
  const r = rep.sites.find((x) => x.slug === slug);
  assert.equal(r?.outcome, 'migrated', `the site goes through the migrate path (${r?.outcome})`);
  assert.deepEqual(r.applied, [], 'nothing was actually pending');
  assert.equal(r.reason, 'MODULE_PENDING_UNKNOWN');
  assert.ok(step.calls.includes('extra'), 'the module step ran');
  assert.ok(rep.notes?.some((n) => n.code === 'MODULE_PENDING_UNKNOWN' && /extraPending/.test(n.hint)), `report note: ${JSON.stringify(rep.notes)}`);
  assert.equal((await siteRow()).status, 'active', 'the site is back in service');
});

test('L-381 module case: pendingModuleMigrations lists what runModuleMigrations would still apply, read-only', { skip }, async () => {
  const { pendingModuleMigrations } = await import('../dist/db/module-db.js');
  const d = mkdtempSync(path.join(os.tmpdir(), 'oc-l381-mod-'));
  cleanup.push(async () => rmSync(d, { recursive: true, force: true }));
  for (const f of MOD_FILES) writeFileSync(path.join(d, f), 'SELECT 1;\n');
  const url = await csdlTrong('oc_t_l381_mod');
  assert.deepEqual(await pendingModuleMigrations('l381m', d, { connectionString: url }), MOD_FILES, 'no tracking table ⇒ every file pending');
  await q1(url, 'CREATE TABLE schema_migrations (name text PRIMARY KEY, module text)');
  await q1(url, "INSERT INTO schema_migrations (name, module) VALUES ('l381m/0001_mod_a.sql', 'l381m'), ('other/0002_mod_b.sql', 'other')");
  assert.deepEqual(await pendingModuleMigrations('l381m', d, { connectionString: url }), ['0002_mod_b.sql'], 'only this module\'s rows count');
  assert.equal((await q1(url, 'SELECT count(*)::int AS n FROM schema_migrations'))[0].n, 2, 'nothing written');
});
