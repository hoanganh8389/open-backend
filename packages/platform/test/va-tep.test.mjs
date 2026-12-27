// [2026-12-27 09:42 AM Johnny Chu - Chu Hoàng Anh] LANES 1009(4) — va-tep: vá tệp ném lỗi khi mẫu không khớp (L-123), giữ dấu `\` (L-113, L-134), tất cả hoặc không.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/va-tep.mjs', import.meta.url));

function thuMuc(t) {
  const d = mkdtempSync(path.join(tmpdir(), 'va-tep-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}
function chay(dir, ds, ...them) {
  const spec = path.join(dir, 'sua.json');
  writeFileSync(spec, JSON.stringify(ds));
  return spawnSync(process.execPath, [TOOL, spec, '--goc', dir, ...them], { encoding: 'utf8' });
}

test('L-123: mẫu sai một ký tự (backtick đặt chỗ có `tools/`) ⇒ thoát 1, tệp không đổi', (t) => {
  const d = thuMuc(t);
  const goc = 'Sổ nợ `tools/kiem-dem.no.json` có 4 mục.\n';
  writeFileSync(path.join(d, 'a.md'), goc);
  const r = chay(d, [{ tep: 'a.md', tu: '`kiem-dem.no.json` có 4 mục', thanh: '`kiem-dem.no.json` có 2 mục' }]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /VA-1\.khong-khop .*xuất hiện 0 lần, cần 1/);
  assert.equal(readFileSync(path.join(d, 'a.md'), 'utf8'), goc);
});

test('mẫu khớp nhiều hơn số đã nói ⇒ thoát 1; nói đúng "so" thì vá đủ', (t) => {
  const d = thuMuc(t);
  writeFileSync(path.join(d, 'a.md'), 'x 4 mục, y 4 mục\n');
  assert.equal(chay(d, [{ tep: 'a.md', tu: '4 mục', thanh: '2 mục' }]).status, 1);
  assert.equal(readFileSync(path.join(d, 'a.md'), 'utf8'), 'x 4 mục, y 4 mục\n');
  const r = chay(d, [{ tep: 'a.md', tu: '4 mục', thanh: '2 mục', so: 2 }]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(path.join(d, 'a.md'), 'utf8'), 'x 2 mục, y 2 mục\n');
});

test('tất cả hoặc không: lần sửa thứ hai (tệp khác) hỏng ⇒ tệp thứ nhất cũng không bị ghi', (t) => {
  const d = thuMuc(t);
  writeFileSync(path.join(d, 'a.md'), 'một\n');
  writeFileSync(path.join(d, 'b.md'), 'hai\n');
  const r = chay(d, [{ tep: 'a.md', tu: 'một', thanh: 'MỘT' }, { tep: 'b.md', tu: 'ba', thanh: 'BA' }]);
  assert.equal(r.status, 1);
  assert.equal(readFileSync(path.join(d, 'a.md'), 'utf8'), 'một\n');
  assert.equal(chay(d, [{ tep: 'x.md', tu: 'a', thanh: 'b' }]).status, 1, 'tệp không có ⇒ lỗi');
});

test('L-113 / L-134: dấu `\\` và xuống dòng trong mẫu giữ nguyên (đọc từ tệp JSON, không qua shell)', (t) => {
  const d = thuMuc(t);
  writeFileSync(path.join(d, 'a.mjs'), "const re = /^\\d{4}-v9\\.9\\.9$/;\nconst s = 'a\\nb';\n");
  const r = chay(d, [
    { tep: 'a.mjs', tu: '/^\\d{4}-v9\\.9\\.9$/', thanh: '/^\\d{4}-v9\\.9\\.10$/' },
    { tep: 'a.mjs', tu: "'a\\nb'", thanh: "'a\\nc'" },
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(path.join(d, 'a.mjs'), 'utf8'), "const re = /^\\d{4}-v9\\.9\\.10$/;\nconst s = 'a\\nc';\n");
});

test('--thu chỉ kiểm, không ghi; "tu" rỗng hoặc bằng "thanh" ⇒ lỗi VA-2', (t) => {
  const d = thuMuc(t);
  writeFileSync(path.join(d, 'a.md'), 'abc\n');
  const r = chay(d, [{ tep: 'a.md', tu: 'b', thanh: 'B' }], '--thu');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\(thử\) a\.md/);
  assert.equal(readFileSync(path.join(d, 'a.md'), 'utf8'), 'abc\n');
  assert.match(chay(d, [{ tep: 'a.md', tu: '', thanh: 'x' }]).stderr, /VA-2\.rong/);
  assert.match(chay(d, [{ tep: 'a.md', tu: 'b', thanh: 'b' }]).stderr, /VA-2\.rong/);
  assert.match(chay(d, []).stderr, /VA-2\.rong/);
});
