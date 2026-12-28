// [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 (PHASE-009 doc 63 §6 A4, APR100 F1 / F3) — `bizcity module install <file.tgz|folder>` + host dẫn xuất. Tiến trình thật, Postgres thật:
//   app mẫu (hai module tĩnh) cài sạch với host dẫn xuất · đóng module mẫu ⇒ cài từ .tgz vào app sạch: thư mục modules/<khoá>, sổ module_registry (build_hash = băm gói,
//   history có nguồn artifact), module-artifacts.lock.json · gói bị sửa ⇒ từ chối TRƯỚC khi ghi gì · cùng bản khác băm ⇒ MODULE_IMMUTABLE (production) · thiếu năng lực
//   ⇒ từ chối, có `degradation` ⇒ cài và báo degraded · bộ nạp artifact chạy cả khi NODE_ENV=production, mã bị sửa sau khi cài ⇒ không nạp.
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
function cli(args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: APP, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 180_000 });
  let res = null; try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
/** Một module nguồn tĩnh (chỉ dùng SDK công khai), đóng gói bằng `module pack`. */
function packSource(name, manifest, { label = 'v1' } = {}) {
  const src = path.join(TMP, 'src', name, manifest.key);
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, 'bizcity.module.json'), JSON.stringify({ contract: 'bizcity_module@1', id: `clifixture.${manifest.key}`, kind: 'module', version: '1.0.0',
    label: manifest.key, description: `CER-A4 fixture (${label}).`, owners: ['@lane-t'], standard: '^1.0', requires: { capabilities: [] }, actions: [`${manifest.key}.ping.get`], ...manifest }, null, 2));
  writeFileSync(path.join(src, 'module.mjs'), `import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineModule, defineAction, z } from '@bizcity/module-sdk';
const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));
const ping = defineAction({ id: '${manifest.key}.ping.get', title: 'Ping ${label}', permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: z.object({ ok: z.boolean() }), expose: { http: { method: 'GET', path: '/api/v1/${manifest.key}/ping' } }, async handler() { return { ok: true }; } });
export default { ...defineModule({ manifest, actions: [ping] }), dir: fileURLToPath(new URL('.', import.meta.url)) };
`);
  const r = packModule(src, { out: path.join(TMP, 'packs', name), sourceCommit: 'b'.repeat(40) });
  assert.deepEqual(r.errors, []);
  return r;
}
const regRow = async (key) => (await q('SELECT version, build_hash, status, history FROM module_registry WHERE key = $1', [key]))[0];
const lock = () => (existsSync(path.join(APP, 'module-artifacts.lock.json')) ? JSON.parse(readFileSync(path.join(APP, 'module-artifacts.lock.json'), 'utf8')) : null);

before(async () => {
  if (skip) return;
  TMP = mkdtempSync(path.join(HERE, '.tmp-a4-'));
  APP = path.join(TMP, 'app');
  cpSync(FIXTURE, APP, { recursive: true, filter: (src) => !src.includes(`${path.sep}data`) });
  url = await csdlTrong('oc_t_cer_a4');
  process.env.DATABASE_URL = url; // import trong tiến trình test (hashModuleDir, bộ nạp artifact) đọc cấu hình lõi
  env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'cer-a4-'.padEnd(48, 's'), APP_RUNTIME_ROLE: tenCsdl('cer_a4_app') };
  for (const k of ['DB_SET_ROLE', 'METRICS_TOKEN', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN', 'TEST_DATABASE_URL']) delete env[k];
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test('CER-A4: app cài sạch với host dẫn xuất; cài từ .tgz; gói sửa / cùng bản khác băm / thiếu năng lực bị từ chối; degraded; nạp ở production', { skip, timeout: 900_000 }, async () => {
  const mig = cli(['migrate', 'apply']);
  assert.equal(mig.status, 0, mig.out + mig.err);
  // ① app có sẵn (hai module tĩnh) vẫn cài sạch khi host DẪN XUẤT được truyền
  const base = cli(['module', 'install', '--by', 'cer-a4']);
  assert.equal(base.status, 0, base.out + base.err);
  assert.deepEqual(base.res.data.installed, ['hello', 'greet']);
  assert.deepEqual(base.res.data.degraded, [], 'host được truyền ⇒ báo cáo có degraded (rỗng)');

  const notes = packSource('notes-v1', { key: 'notes' });

  // ② gói bị sửa một byte ⇒ từ chối ở bước verify, KHÔNG ghi gì (thư mục, sổ module, lock)
  const bad = path.join(TMP, 'packs', 'notes-bad');
  cpSync(notes.out, bad, { recursive: true });
  const tgzBad = path.join(bad, notes.artifact.file);
  const buf = readFileSync(tgzBad); buf[buf.length - 9] ^= 1; writeFileSync(tgzBad, buf);
  const refused = cli(['module', 'install', bad, '--by', 'cer-a4']);
  assert.equal(refused.status, 1, refused.out + refused.err);
  assert.ok(refused.res.error.details.errors.every((e) => e.startsWith('verify: ')), JSON.stringify(refused.res.error.details.errors));
  assert.equal(refused.res.error.details.stage, 'verify');
  assert.equal(existsSync(path.join(APP, 'modules', 'notes')), false, 'không giải nén gì');
  assert.equal(lock(), null, 'không ghi lock');
  assert.equal(await regRow('notes'), undefined, 'không ghi sổ module');

  // ③ dry-run từ .tgz trơn: kế hoạch, không ghi gì
  const dry = cli(['module', 'install', path.join(notes.out, notes.artifact.file), '--dry-run', '--by', 'cer-a4']);
  assert.equal(dry.status, 0, dry.out + dry.err);
  assert.deepEqual(dry.res.data.planned.find((p) => p.key === 'notes'), { key: 'notes', step: 'install' });
  assert.equal(existsSync(path.join(APP, 'modules', 'notes')), false);
  assert.equal(lock(), null);

  // ④ cài từ .tgz trơn: thư mục + sổ (băm = gói, history có nguồn) + lock
  const ok = cli(['module', 'install', path.join(notes.out, notes.artifact.file), '--by', 'cer-a4']);
  assert.equal(ok.status, 0, ok.out + ok.err);
  assert.deepEqual(ok.res.data.installed, ['notes']);
  const row = await regRow('notes');
  assert.equal(row.build_hash, notes.artifact.sha256, 'build_hash = artifact.sha256');
  const h = row.history.at(-1);
  assert.equal(h.action, 'install');
  assert.deepEqual(h.source, { kind: 'artifact', file: 'notes-1.0.0.tgz', sha256: notes.artifact.sha256, integrity: notes.artifact.integrity });
  const entry = lock().modules.find((m) => m.key === 'notes');
  assert.equal(entry.sha256, notes.artifact.sha256); assert.equal(entry.dir, 'modules/notes'); assert.equal(entry.installedBy, 'cer-a4');
  const { hashModuleDir } = await import('@bizcity/platform/core/module-registry');
  assert.equal(hashModuleDir(path.join(APP, 'modules', 'notes')), notes.artifact.sha256);
  // từ thư mục pack (có biên nhận, có commit nguồn): cùng gói ⇒ unchanged, nguồn giữ commit
  const again = cli(['module', 'install', notes.out, '--by', 'cer-a4']);
  assert.equal(again.status, 0, again.out + again.err);
  assert.deepEqual(again.res.data.unchanged.includes('notes'), true);
  // `module install` không đối số: module cài từ gói nằm trong danh sách (từ lock)
  const all = cli(['module', 'install', '--by', 'cer-a4']);
  assert.equal(all.status, 0, all.out + all.err);
  assert.deepEqual(all.res.data.unchanged.sort(), ['greet', 'hello', 'notes']);

  // ⑤ cùng phiên bản, khác mã ⇒ MODULE_IMMUTABLE ở production; thư mục và sổ giữ nguyên
  const changed = packSource('notes-v1b', { key: 'notes' }, { label: 'v1b' });
  assert.notEqual(changed.artifact.sha256, notes.artifact.sha256);
  const imm = cli(['module', 'install', changed.out, '--by', 'cer-a4']);
  assert.equal(imm.status, 1, imm.out + imm.err);
  assert.match(imm.res.error.message, /MODULE_IMMUTABLE/);
  assert.equal(hashModuleDir(path.join(APP, 'modules', 'notes')), notes.artifact.sha256, 'thư mục cũ còn nguyên');
  assert.equal((await regRow('notes')).build_hash, notes.artifact.sha256);
  assert.equal(lock().modules.find((m) => m.key === 'notes').sha256, notes.artifact.sha256);

  // ⑥ năng lực host không có ⇒ từ chối (không thư mục, không lock, không sổ); có `degradation` ⇒ cài + báo degraded
  const needs = packSource('ledger-user', { key: 'ledger-user', requires: { capabilities: ['ledger.submit'] } });
  const miss = cli(['module', 'install', needs.out, '--by', 'cer-a4']);
  assert.equal(miss.status, 1, miss.out + miss.err);
  assert.match(miss.res.error.message, /ledger\.submit/);
  assert.equal(existsSync(path.join(APP, 'modules', 'ledger-user')), false, 'trả lại: không để thư mục');
  assert.equal(lock().modules.some((m) => m.key === 'ledger-user'), false);
  assert.equal(await regRow('ledger-user'), undefined);
  const soft = packSource('ledger-soft', { key: 'ledger-soft', requires: { capabilities: ['ledger.submit'] }, degradation: { 'ledger.submit': 'block' } });
  const deg = cli(['module', 'install', soft.out, '--by', 'cer-a4']);
  assert.equal(deg.status, 0, deg.out + deg.err);
  assert.deepEqual(deg.res.data.installed, ['ledger-soft']);
  const d = deg.res.data.degraded.find((x) => x.key === 'ledger-soft');
  assert.equal(d.reasons[0].need, 'ledger.submit'); assert.equal(d.reasons[0].mode, 'block');

  // ⑦ bộ nạp artifact chạy ở production; mã bị sửa sau khi cài ⇒ không nạp (kèm lý do)
  const prevEnv = process.env.NODE_ENV; process.env.NODE_ENV = 'production';
  try {
    const A = await import('@bizcity/module-sdk/artifacts');
    const loaded = await A.loadModuleArtifacts({ appDir: APP });
    assert.deepEqual(loaded.loaded.map((m) => m.manifest.key).sort(), ['ledger-soft', 'notes']);
    assert.deepEqual(loaded.skipped, []);
    writeFileSync(path.join(APP, 'modules', 'notes', 'extra.txt'), 'x');
    const after = await A.loadModuleArtifacts({ appDir: APP, skip: ['ledger-soft'] });
    assert.deepEqual(after.loaded, []);
    assert.match(after.skipped[0].reason, /MODULE_ARTIFACT_CHANGED/);
    rmSync(path.join(APP, 'modules', 'notes', 'extra.txt'));
  } finally { process.env.NODE_ENV = prevEnv; }
  // CLI không cài tiếp khi một module đã cài từ gói bị sửa
  writeFileSync(path.join(APP, 'modules', 'notes', 'extra.txt'), 'x');
  const tampered = cli(['module', 'install', '--by', 'cer-a4']);
  assert.equal(tampered.status, 1, tampered.out + tampered.err);
  assert.match(tampered.res.error.message, /MODULE_ARTIFACT_CHANGED/);
});
