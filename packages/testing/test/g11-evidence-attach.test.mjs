// [2026-12-27 09:50 AM Johnny Chu - Chu Hoàng Anh] PHASE-009 G11 — `run --attach`: tệp do lệnh sinh ra thành artifact của lượt (vd native-intake-report.json cho lượt acceptance); thiếu / còn bản cũ ⇒ không PASS
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const E = await import(new URL('../dist/evidence/index.js', import.meta.url).href);
const git = (dir, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
function repo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'g11-attach-'));
  writeFileSync(path.join(dir, '.gitignore'), '.bizcity/\nout/\n');
  git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'c');
  return dir;
}
let n = 0;
const write = (rel, text, dir) => { const js = path.join(dir, `w${++n}.cjs`); writeFileSync(js, `const fs = require('fs'); fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(${JSON.stringify(rel)}, ${JSON.stringify(text)});\n`); return [process.execPath, js]; };
const run = (dir, argv, attach) => E.recordCommand({ argv, root: path.join(dir, '.bizcity/evidence'), cwd: dir, repo: 'open-kiot', toolVersion: '0.0.0-test', kind: 'acceptance', scope: { mode: 'full', name: 'intake-T1' }, report: 'off', attach, echo: false });
const manifest = (dir, id) => JSON.parse(readFileSync(path.join(dir, '.bizcity/evidence/runs', id, 'manifest.json'), 'utf8'));

test('G11: tệp lệnh sinh ra thành artifact đúng tên gốc, băm khớp, lượt PASS', async () => {
  const dir = repo(), body = JSON.stringify({ schema_version: 'bizcity_native_intake_report@1', task: { task_id: 'T1' } });
  const r = await run(dir, write('out/native-intake-report.json', body, dir), ['out/native-intake-report.json']);
  assert.equal(r.status, 'PASS', JSON.stringify(r));
  const m = manifest(dir, r.run_id), a = m.artifacts.find((x) => x.path.endsWith('native-intake-report.json'));
  assert.ok(a, 'có artifact');
  assert.equal(a.media_type, 'application/json');
  const bytes = readFileSync(path.join(dir, '.bizcity/evidence/runs', r.run_id, a.path));
  assert.equal(bytes.toString('utf8'), body, 'giữ nguyên từng byte');
  assert.equal(a.sha256, 'sha256:' + createHash('sha256').update(bytes).digest('hex'));
  assert.equal(m.kind, 'acceptance');
});

test('G11: lệnh không sinh tệp đính kèm ⇒ UNKNOWN ATTACHMENT_MISSING, không PASS', async () => {
  const dir = repo();
  const r = await run(dir, [process.execPath, '-e', '0'], ['out/native-intake-report.json']);
  assert.equal(r.status, 'UNKNOWN');
  assert.equal(r.reason.code, 'ATTACHMENT_MISSING');
});

test('G11: bản cũ có sẵn trước lượt bị gỡ, không mang sang lượt mới', async () => {
  const dir = repo();
  { const [cmd, ...args] = write('out/native-intake-report.json', '{"old":true}', dir); spawnSync(cmd, args, { cwd: dir }); }
  assert.ok(existsSync(path.join(dir, 'out/native-intake-report.json')));
  const r = await run(dir, [process.execPath, '-e', '0'], ['out/native-intake-report.json']);
  assert.equal(r.status, 'UNKNOWN');
  assert.equal(existsSync(path.join(dir, 'out/native-intake-report.json')), false);
});
