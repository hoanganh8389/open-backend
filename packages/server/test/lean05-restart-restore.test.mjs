// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:06 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05 — gate M2: restart, backup and restore keep state AND access rules, on real PostgreSQL, with the server
//   running as the runtime role (DB_SET_ROLE=oc_app: not the table owner, no BYPASSRLS), every step in its own process like the operator runs it:
//   seed (deploy step) → check → restart = a new process → check → exportInstance → restoreInstance into an EMPTY database → check BEFORE the runtime role is
//   granted again (restore drops ACLs: the server must not work and must not leak) → migrate({ runtimeRole }) → check.
//   Each check: owner signs in, reads and writes; the reader (no permission) gets 403 on read and write; a wrong password is refused; the row of the other
//   tenant never shows; the runtime role sees 0 rows with no tenant bound. No docker / pg_dump container ⇒ SKIP (not PASS).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, csdlMoi, tenCsdl } from '../../platform/test/_csdl.mjs';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !!base && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = !base ? 'no TEST_DATABASE_URL' : !coDocker ? `no container ${CT} with pg_dump (set TEST_PG_CONTAINER)` : false;
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const PROBE = fileURLToPath(new URL('./fixtures/lean05-probe.mjs', import.meta.url));
const ROLE = 'oc_app';
const dir = mkdtempSync(path.join(tmpdir(), 'lean05-'));
const src = await csdlMoi('oc_t_lean05');
const tgtName = tenCsdl('oc_t_lean05_restored');
const tgt = base ? Object.assign(new URL(base), { pathname: `/${tgtName}` }).toString() : null;
const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
after(async () => { rmSync(dir, { recursive: true, force: true }); if (base) await admin(`DROP DATABASE IF EXISTS ${tgtName} WITH (FORCE)`).catch(() => {}); });

/** One step in its own process. `role` set ⇒ DB_SET_ROLE (the running server); unset ⇒ the login role (deploy / operator step). */
const step = (url, arg, role) => {
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true', TEST_PG_CONTAINER: CT };
  delete env.DB_SET_ROLE; delete env.APP_RUNTIME_ROLE;
  if (role) env.DB_SET_ROLE = role;
  const r = spawnSync(process.execPath, [PROBE, JSON.stringify(arg)], { env, encoding: 'utf8', timeout: 300_000 });
  try { return JSON.parse(r.stdout); } catch { throw new Error(`${arg.op}: no JSON (exit ${r.status}): ${(r.stderr || r.stdout).slice(-800)}`); }
};
const ok = (r, what) => { assert.equal(r.ok, true, `${what}: ${JSON.stringify(r.error)}`); return r.data; };

/** The access rules every check must find, whatever the data. */
function rulesHold(c, what) {
  assert.equal(c.ownerLogin, 200, `${what}: owner signs in (${c.ownerLoginCode})`);
  assert.equal(c.list, 200, `${what}: owner reads`);
  assert.equal(c.ownerCanWrite, true, `${what}: owner keeps documents:write`);
  assert.ok(!c.titles.includes('fresh-only secret'), `${what}: the row of tenant "fresh" never shows to "main"`);
  assert.equal(c.total, c.titles.length, `${what}: count=exact agrees with the rows`);
  assert.equal(c.readerLogin, 200, `${what}: reader signs in`);
  assert.equal(c.readerList, 403, `${what}: reader with no permission cannot read`);
  assert.equal(c.readerWrite, 403, `${what}: reader with no permission cannot write`);
  assert.equal(c.wrongPassword, 401, `${what}: wrong password refused`);
  assert.deepEqual(c.raw, { role: ROLE, super: false, bypassrls: false, rowsWithoutTenant: 0 }, `${what}: runtime role is plain and sees no row with no tenant bound`);
  assert.equal(c.readyGrants, 'pass', `${what}: readiness grants check passes`);
}

test('LEAN-05: restart, backup and restore keep the data and the access rules (server as the runtime role)', { skip, timeout: 900_000 }, async () => {
  const t0 = Date.now();
  ok(step(src, { op: 'seed' }), 'seed');

  const a1 = ok(step(src, { op: 'check', write: 'before restart' }, ROLE), 'first start');
  assert.equal(a1.write, 200, 'first start: owner writes');
  rulesHold(a1, 'first start');
  assert.deepEqual(a1.titles, ['before restart']);

  const a2 = ok(step(src, { op: 'check', write: 'after restart' }, ROLE), 'restart');
  assert.equal(a2.write, 200, 'restart: owner writes');
  rulesHold(a2, 'restart');
  assert.deepEqual(a2.titles, ['after restart', 'before restart'], 'restart: what was written before the restart is still there');

  const file = path.join(dir, 'lean05.dump');
  const man = ok(step(src, { op: 'export', file }), 'export');
  assert.equal((man.rows['public.obc_note'] ?? man.rows.obc_note), 3, 'export counts both tenants\' rows (2 main + 1 fresh)');

  await admin(`DROP DATABASE IF EXISTS ${tgtName} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${tgtName}`);
  const rest = ok(step(tgt, { op: 'restore', file }), 'restore');
  assert.deepEqual(rest.artifactDiff, [], 'same release artifact');

  // pg_restore --no-acl: the runtime role holds nothing yet ⇒ the server must not serve, and must not fall back to a role that skips RLS
  const t1 = step(tgt, { op: 'check' }, ROLE);
  const served = t1.ok && t1.data.ownerLogin === 200 && t1.data.list === 200;
  assert.equal(served, false, `restored, runtime role not granted yet: the server must not serve (${JSON.stringify(t1).slice(0, 300)})`);
  assert.ok(!t1.ok || !(t1.data.titles ?? []).length, 'and it leaks no row');
  const before = t1.ok ? `owner sign-in ${t1.data.ownerLogin} (${t1.data.ownerLoginCode})` : `${t1.error.code}`;
  // [2026-12-29 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05-F1 (LOI-DA-GAP) — the answer names the cause and the fix: NOT_READY 503, reason RUNTIME_ROLE_NO_GRANTS,
  //   remedy "bizcity migrate apply … APP_RUNTIME_ROLE" (was 422 POSTING_FAILED); readiness says the same
  assert.equal(t1.ok, true, `pre-grant check ran: ${JSON.stringify(t1.error)}`);
  assert.deepEqual([t1.data.ownerLogin, t1.data.ownerLoginCode, t1.data.ownerLoginReason], [503, 'NOT_READY', 'RUNTIME_ROLE_NO_GRANTS'], 'pre-grant sign-in: NOT_READY with the reason');
  assert.match(String(t1.data.ownerLoginRemedy), /bizcity migrate apply.*APP_RUNTIME_ROLE/, 'pre-grant sign-in: the remedy names the command');
  assert.equal(t1.data.ready, false, 'pre-grant readiness: not ready');
  assert.match(String(t1.data.readyGrants), /^fail/, 'pre-grant readiness: the grants check fails');

  const mig = ok(step(tgt, { op: 'migrate', role: ROLE }), 'migrate (grants the runtime role again)');
  assert.deepEqual(mig.applied, [], 'restore brought every migration; migrate only grants');

  const b1 = ok(step(tgt, { op: 'check', write: 'after restore' }, ROLE), 'after restore');
  assert.equal(b1.write, 200, 'after restore: owner writes');
  rulesHold(b1, 'after restore');
  assert.deepEqual(b1.titles, ['after restart', 'after restore', 'before restart'], 'after restore: the rows from before the backup are there');

  // [2026-12-29 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05-F1 — not every 42501 is "no grants": a role that keeps its other grants and loses ONE table
  //   must not get the restore remedy (the readiness grants check also stays pass)
  ok(step(tgt, { op: 'revoke-one', table: 'obc_note', role: ROLE }), 'revoke one table');
  const c1 = ok(step(tgt, { op: 'check' }, ROLE), 'one table revoked');
  assert.equal(c1.ownerLogin, 200, 'one table revoked: sign-in still works');
  assert.notEqual(c1.list, 200, 'one table revoked: that table cannot be read');
  assert.notEqual(c1.listCode, 'NOT_READY', 'one table revoked: the 42501 keeps its own answer, not the restore remedy');
  assert.equal(c1.readyGrants, 'pass', 'one table revoked: not reported as "no grants"');
  console.log(`LEAN-05 drill: ${((Date.now() - t0) / 1000).toFixed(1)} s · export ${(man.rows['public.obc_note'] ?? man.rows.obc_note)} note row(s) · restored ${rest.restoredTables} table(s), ${rest.restoredRows} row(s) · before the grant: ${before}`);
});
