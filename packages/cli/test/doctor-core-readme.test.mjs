// [2026-12-27 09:51 AM Johnny Chu - Chu Hoàng Anh] LANES 956 FND-03 — doctor `core-readme`: README của app ghi đúng bản lõi đang cài.
//   không README ⇒ skip · có README không có khối ⇒ warn (kèm khối cần thêm) · ghi bản khác ⇒ fail · ghi đúng (có / không "v") ⇒ pass ·
//   hai khối, một khối sai ⇒ fail · chưa có lõi ⇒ skip. Chỉ đọc: README không đổi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CHECKS, coreReadme } from '../src/doctor.mjs';

function app(t, readme) {
  const d = mkdtempSync(path.join(tmpdir(), 'doctor-readme-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  if (readme !== undefined) writeFileSync(path.join(d, 'README.md'), readme);
  return d;
}
const khoi = (v) => `<!-- bizcity:core-version -->${v}<!-- /bizcity:core-version -->`;

test('FND-03: core-readme đứng ngay sau check core', () => {
  const ids = CHECKS.map((c) => c.id);
  assert.equal(ids.indexOf('core-readme'), ids.indexOf('core') + 1);
});

test('FND-03: không README ⇒ skip; README thiếu khối ⇒ warn có cách sửa', (t) => {
  assert.equal(coreReadme(app(t), '0.9.15').status, 'skip');
  const r = coreReadme(app(t, '# App\n\nNo version here.\n'), '0.9.15');
  assert.equal(r.status, 'warn');
  assert.ok(r.remedy.includes(khoi('0.9.15')), r.remedy);
  assert.equal(coreReadme(app(t, '# App\n'), undefined).status, 'skip');
});

test('FND-03: khối ghi bản khác bản đang cài ⇒ fail; đúng ⇒ pass; README không bị sửa', (t) => {
  const d = app(t, `# App\n\nCore: ${khoi('0.9.11')}\n`);
  const r = coreReadme(d, '0.9.15');
  assert.equal(r.status, 'fail');
  assert.match(r.message, /says core 0\.9\.11, installed core is 0\.9\.15/);
  assert.equal(readFileSync(path.join(d, 'README.md'), 'utf8'), `# App\n\nCore: ${khoi('0.9.11')}\n`);
  assert.equal(coreReadme(app(t, `Core ${khoi('0.9.15')}`), '0.9.15').status, 'pass');
  assert.equal(coreReadme(app(t, `Core <!-- bizcity:core-version --> v0.9.15 <!-- /bizcity:core-version -->`), '0.9.15').status, 'pass');
});

test('FND-03: hai khối, một khối cũ ⇒ fail (không lấy khối đầu cho qua)', (t) => {
  const r = coreReadme(app(t, `${khoi('0.9.15')}\n\nUpgrade from ${khoi('0.9.9')}\n`), '0.9.15');
  assert.equal(r.status, 'fail');
  assert.match(r.message, /0\.9\.9/);
});
