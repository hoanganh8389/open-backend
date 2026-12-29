// [2026-12-29 11:25 AM Johnny Chu - Chu Hoàng Anh] AT-30 (LEAN-07 prep) — kiem-repo-khach chạy với --loi <thư mục nguồn> phải thấy đúng những gì gói phát hành mang:
//   chỉ tệp trong "files" của từng package.json. Trước: duyệt cả test/fixtures ⇒ migration thử 0200_shop_ext.sql của server bị coi là migration lõi
//   ⇒ báo sai "tên xếp trước migration cuối của lõi" cho repo mẫu templates/extension-app. Bản chép lõi vẫn phải bị bắt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const { checkCustomerRepo } = await import(path.join(REPO, 'tools', 'kiem-repo-khach.mjs').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
const PKGS = path.join(REPO, 'packages');
const app = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'oc-khach-'));
  cpSync(path.join(REPO, 'templates', 'extension-app'), d, { recursive: true, filter: (s) => !s.includes('node_modules') });
  return d;
};

test('nguồn là cây mã: chỉ tệp gói phát hành mang (files) — repo mẫu extension-app đạt, không báo sai thứ tự migration', () => {
  const d = app();
  try {
    const r = checkCustomerRepo(d, [PKGS]);
    assert.deepEqual(r.errors, [], 'templates/extension-app trên cây mã lõi: không lỗi');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('vẫn bắt: chép tệp lõi, migration xếp trước migration lõi thật', () => {
  const d = app();
  try {
    writeFileSync(path.join(d, 'actions-copy.ts'), readFileSync(path.join(PKGS, 'platform', 'src', 'core', 'actions.ts')));
    writeFileSync(path.join(d, 'migrations', '0001_truoc_loi.sql'), 'CREATE TABLE IF NOT EXISTS mod_x_a (id bigint PRIMARY KEY, ten text NOT NULL DEFAULT \'\');\n');
    const e = checkCustomerRepo(d, [PKGS]).errors.join('\n');
    assert.match(e, /actions-copy\.ts: trùng băm với lõi .*platform\/src\/core\/actions\.ts/);
    assert.match(e, /0001_truoc_loi\.sql: tên xếp trước migration cuối của lõi/);
    assert.doesNotMatch(e, /0200_shop_ext/, 'migration thử của test lõi không phải migration lõi');
  } finally { rmSync(d, { recursive: true, force: true }); }
});
