// [2026-12-31 02:07 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER (OB-L3 J01 --local, release-blocking regression from #1269) — a reader whose
//   shell already exports the owner's DATABASE_URL follows the tarball-app quick start exactly as written. `--env-file` never overrides the
//   environment, so before the fix the server logged in as the owner with no DB_SET_ROLE: readiness `role` failed (UAR_ROLE_PRIVILEGED) and the
//   app came up READY DEGRADED with 503. The run must end READY READY with health/ready 200 `"status":"ready"`, plus the first record.
//   Core and CLI packed from this tree (tools/dong-goi.mjs); the README block runs line by line through measure-quickstart's oneRun.
//   Needs TEST_DATABASE_URL and the npm registry for third-party packages; without the database: SKIP (not a PASS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { oneRun, quickstartCommands } from '../scripts/measure-quickstart.mjs';
import { csdlTrong, skip as noDb } from '../../platform/test/_csdl.mjs';
import { runEnvText } from '../src/init.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const README = () => readFileSync(path.join(REPO, 'templates', 'tarball-app', 'README.md'), 'utf8');

test('.env.run keeps DB_SET_ROLE next to the runtime login, so an exported owner URL still drops to the runtime role', () => {
  const t = runEnvText({ databaseUrl: 'postgres://owner:pw@127.0.0.1:5432/myapp', runtimeRole: 'myapp_runtime', password: 'abc123' });
  assert.match(t, /^DATABASE_URL=postgres:\/\/myapp_runtime:abc123@127\.0\.0\.1:5432\/myapp$/m);
  assert.match(t, /^DB_SET_ROLE=myapp_runtime$/m);
});

test('quick start exports nothing before init and unsets DATABASE_URL before the server starts', () => {
  const cmds = quickstartCommands(README());
  assert.ok(!cmds.some((l) => /^export DATABASE_URL=/.test(l)), 'step 1 does not export DATABASE_URL');
  const start = cmds.findIndex((l) => /main\.mjs$/.test(l));
  assert.ok(cmds.slice(0, start).includes('unset DATABASE_URL'), 'unset DATABASE_URL before step 5');
});

test('quick start as written, with the owner DATABASE_URL already exported in the shell: READY READY, health/ready 200', { skip: noDb, timeout: 1_500_000 }, async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-qs-exp-')));
  try {
    const rel = path.join(tmp, 'rel');
    execFileSync(process.execPath, ['tools/dong-goi.mjs', VER, rel, '--goc', `file:${rel.split(path.sep).join('/')}/`], { cwd: REPO, stdio: 'pipe', timeout: 900_000, maxBuffer: 1 << 26 });
    mkdirSync(path.join(tmp, 'work')); mkdirSync(path.join(tmp, 'npm-cache'));
    const dbUrl = await csdlTrong('oc_t_qs_exported_owner');
    const r = await oneRun({ commands: quickstartCommands(README()), rel, dbUrl, cache: path.join(tmp, 'npm-cache'), work: path.join(tmp, 'work'), shellEnv: { DATABASE_URL: dbUrl }, strictReady: true });
    assert.equal(r.ok, true, `${r.failedStep}: ${r.error}\n${r.output}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

// The measure runner is strict: a DEGRADED start fails it. The one allowance (releases up to v0.9.18) covers role warn alone.
test('startVerdict: READY passes; DEGRADED fails; the pre-fix allowance covers role warn alone, never role fail or another check', async () => {
  const { startVerdict, preFixGuard } = await import('../scripts/measure-quickstart.mjs');
  const roleWarn = { state: 'DEGRADED', checks: { database: 'pass', role: 'warn: UAR_ROLE_PRIVILEGED login role owner is privileged', migrations: 'pass' } };
  assert.equal(startVerdict({ state: 'READY', checks: { database: 'pass', role: 'pass' } }), null);
  assert.match(startVerdict(roleWarn), /state DEGRADED, want READY \(role: warn/);
  assert.equal(startVerdict(roleWarn, { acceptPreFixRoleWarn: true }), null);
  assert.match(startVerdict({ state: 'DEGRADED', checks: { ...roleWarn.checks, modules: 'warn: x' } }, { acceptPreFixRoleWarn: true }), /covers role warn alone/);
  assert.match(startVerdict({ state: 'NOT_READY', checks: { database: 'pass', role: 'fail: UAR_ROLE_PRIVILEGED role owner is createrole' } }, { acceptPreFixRoleWarn: true }), /role: fail/);
  assert.doesNotThrow(() => preFixGuard({ acceptPreFixRoleWarn: true, release: 'v0.9.18' }));
  for (const o of [{ release: 'v0.9.19' }, { release: null }, { rel: '/x' }]) assert.throws(() => preFixGuard({ acceptPreFixRoleWarn: true, ...o }), /up to v0\.9\.18/);
});
