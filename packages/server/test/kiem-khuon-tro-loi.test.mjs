// [2026-12-31 04:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-341 — bắt rẻ phần "không vendor lõi" của AT-01: tệp của templates/tarball-app
//   không được nhắc `../../` hay `packages/(platform|server|module-sdk)/` (kể cả trong chú thích). AT-01 chỉ chạy khi có tarball (chậm, ngoài cổng),
//   nên một chú thích stamp trong README làm main đỏ mà kiem:truoc-merge vẫn ĐẠT (#1323 / OB07-R2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/kiem-khuon-tro-loi.mjs', import.meta.url));

test('L-341: khuôn tarball-app trong repo không trỏ vào mã lõi (cùng luật AT-01)', () => {
  const r = spawnSync(process.execPath, [TOOL], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /— ĐẠT$/m);
});

test('L-341: một chú thích nhắc packages/server/test/… trong README ⇒ KHÔNG ĐẠT, chỉ ra tệp + dòng; node_modules bỏ qua', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'khuon-tro-loi-'));
  writeFileSync(path.join(dir, 'README.md'), '# x\n\n<!-- stamp — packages/server/test/a.test.mjs chạy lệnh này -->\n');
  mkdirSync(path.join(dir, 'node_modules', 'y'), { recursive: true });
  writeFileSync(path.join(dir, 'node_modules', 'y', 'i.js'), "require('../../packages/platform/x')");
  const r = spawnSync(process.execPath, [TOOL, '--dir', dir], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /README\.md:3 /);
  assert.doesNotMatch(r.stdout, /node_modules/);
  assert.match(r.stdout, /1 chỗ — KHÔNG ĐẠT$/m);
});
