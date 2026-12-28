// [2026-12-29 03:03 AM Johnny Chu - Chu Hoàng Anh] CER-06A / MODULE_DOWNGRADE — `bizcity module install <gói>` từ chối hạ cấp. Tiến trình thật (mỗi lệnh một tiến trình), Postgres thật.
//   Đỏ-trước (main 98192b05, release 6c9e576f): cài gói 1.0.0 sau khi đã nâng lên 1.1.0 được nhận như "upgrade 1.1.0 → 1.0.0" — module_registry và
//   module-artifacts.lock.json về 1.0.0 trong khi CSDL đã ở bản mới. Sau sửa: thoát 1, lỗi nêu MODULE_DOWNGRADE, không đổi thư mục / lock / sổ module.
//   Cùng luật với discover của module-sdk ("hạ cấp … không được phép") và docs/guides/FIRST-MODULE.md ("a downgrade").
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlTrong, skip, tenCsdl } from '../../platform/test/_csdl.mjs';
import { packModule } from '../src/module-pack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'app');
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');
let TMP, APP, url, env;

const q = async (sql, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, params)).rows; } finally { await c.end(); } };
function cli(args) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: APP, env, encoding: 'utf8', timeout: 180_000 });
  let res = null; try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
/** Module nguồn `notes` ở phiên bản `version`, đóng gói bằng `module pack`. */
function pack(version) {
  const src = path.join(TMP, 'src', version, 'notes');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, 'bizcity.module.json'), JSON.stringify({ contract: 'bizcity_module@1', id: 'clifixture.notes', kind: 'module', key: 'notes', version,
    label: 'notes', description: `Downgrade fixture ${version}.`, owners: ['@lane-t'], standard: '^1.0', requires: { capabilities: [] }, actions: ['notes.ping.get'] }, null, 2));
  writeFileSync(path.join(src, 'module.mjs'), `import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineModule, defineAction, z } from '@bizcity/module-sdk';
const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));
const ping = defineAction({ id: 'notes.ping.get', title: 'Ping', permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: z.object({ ok: z.boolean() }), expose: { http: { method: 'GET', path: '/api/v1/notes/ping' } }, async handler() { return { ok: true }; } });
export default { ...defineModule({ manifest, actions: [ping] }), dir: fileURLToPath(new URL('.', import.meta.url)) };
`);
  const r = packModule(src, { out: path.join(TMP, 'packs', version), sourceCommit: 'c'.repeat(40) });
  assert.deepEqual(r.errors, []);
  return r;
}
const regRow = async () => (await q("SELECT version, build_hash FROM module_registry WHERE key = 'notes'"))[0];
const lockOf = () => JSON.parse(readFileSync(path.join(APP, 'module-artifacts.lock.json'), 'utf8')).modules.find((m) => m.key === 'notes');

before(async () => {
  if (skip) return;
  TMP = mkdtempSync(path.join(HERE, '.tmp-down-'));
  APP = path.join(TMP, 'app');
  cpSync(FIXTURE, APP, { recursive: true, filter: (src) => !src.includes(`${path.sep}data`) });
  url = await csdlTrong('oc_t_mod_downgrade');
  env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'mod-down-'.padEnd(48, 's'), APP_RUNTIME_ROLE: tenCsdl('mod_down_app') };
  for (const k of ['DB_SET_ROLE', 'METRICS_TOKEN', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN', 'TEST_DATABASE_URL']) delete env[k];
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test('module install: 1.0.0 → 1.1.0 nâng được; cài lại gói 1.0.0 ⇒ MODULE_DOWNGRADE, thư mục / lock / sổ module giữ 1.1.0', { skip, timeout: 600_000 }, async () => {
  assert.equal(cli(['migrate', 'apply']).status, 0);
  const v1 = pack('1.0.0'), v2 = pack('1.1.0');
  const i1 = cli(['module', 'install', v1.out, '--by', 'mod-down']);
  assert.equal(i1.status, 0, i1.out + i1.err); assert.ok(i1.res.data.installed.includes('notes'), JSON.stringify(i1.res.data));
  const i2 = cli(['module', 'install', v2.out, '--by', 'mod-down']);
  assert.equal(i2.status, 0, i2.out + i2.err); assert.deepEqual(i2.res.data.upgraded, [{ key: 'notes', from: '1.0.0', to: '1.1.0' }]);
  const D2 = v2.artifact.sha256;
  assert.deepEqual(await regRow(), { version: '1.1.0', build_hash: D2 });

  const down = cli(['module', 'install', v1.out, '--by', 'mod-down']);
  assert.equal(down.status, 1, down.out + down.err);
  const errs = down.res?.error?.details?.errors ?? [];
  assert.ok(errs.some((e) => /^notes: hạ cấp 1\.1\.0 → 1\.0\.0 .*MODULE_DOWNGRADE/.test(e)), JSON.stringify(down.res));
  assert.equal(down.res.error.details.stage, 'plan', 'từ chối trước khi giải nén / cài');
  assert.deepEqual(await regRow(), { version: '1.1.0', build_hash: D2 }, 'sổ module giữ 1.1.0');
  assert.deepEqual([lockOf().version, lockOf().sha256], ['1.1.0', D2], 'lock giữ 1.1.0');
  assert.equal(existsSync(path.join(APP, 'modules', 'notes', 'bizcity.module.json')), true);
  assert.equal(JSON.parse(readFileSync(path.join(APP, 'modules', 'notes', 'bizcity.module.json'), 'utf8')).version, '1.1.0', 'thư mục giữ mã 1.1.0');
});
