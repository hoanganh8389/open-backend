// [2026-12-31 02:34 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16.retry (L-314): luật đo lại của item-perf thử bằng SỐ ĐO THẬT (không cần CSDL).
//   Ca cấy tất định (scan, const) phải đỏ ở lần 1 VÀ vẫn đỏ sau khi đo lại; ca đỏ vì tải / thống kê trễ (lần 1 đỏ, lần 2 sạch) thì qua, và lần 1 vẫn được ghi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeAttempt, verdict, AT14 } from './_at14-verdict.mjs';

const SPAN = 30 * 7 - 50 - 7; // tải công bố
const clean = { median: 24, tFirst: 8.68, tLast: 8.72, span: SPAN };
// số đo thật 2026-12-31, UIF_AT14_PLANT=scan: lần 1 rồi lần 2 trên cùng CSDL (bảng đã có dữ liệu lần 1)
const scan1 = { median: 25, tFirst: 48.18, tLast: 201.22, span: SPAN };
const scan2 = { median: 23, tFirst: 258.18, tLast: 411.22, span: SPAN };
const const1 = { median: 1140, tFirst: 8.7, tLast: 8.7, span: SPAN };

test('mã đúng: một lần đo, không đo lại', () => {
  assert.deepEqual(verdict([clean]), { retry: false, fails: [] });
});

test('cấy scan: đỏ ngay lần 1, đo lại vẫn đỏ dù tỉ lệ lần 2 bị pha loãng (×1,59 < 2)', () => {
  assert.equal(judgeAttempt(scan1).length, 1, 'lần 1 phải đỏ không cần đo lại');
  assert.equal(verdict([scan1]).retry, true);
  assert.ok(scan2.tLast / scan2.tFirst < AT14.rowsGrow, 'tiền đề: tỉ lệ lần 2 một mình không bắt được');
  const v = verdict([scan1, scan2]);
  assert.equal(v.retry, false); assert.ok(v.fails.length >= 2, v.fails.join(' | '));
  assert.match(v.fails.join(' '), /lần 1: việc xấu đi.*lần 2: lần đo lại: số dòng đọc/);
});

test('cấy const: trung vị ≥ 1000 ms đỏ ở cả hai lần', () => {
  assert.equal(judgeAttempt(const1).length, 1);
  assert.match(verdict([const1, const1]).fails.join(' '), /lần 1: trung vị 1140 ms.*lần 2: trung vị 1140 ms/);
});

test('đỏ vì tải (thống kê đếm thiếu cửa sổ đầu, L-279) rồi lần 2 sạch ⇒ qua', () => {
  const lag = { median: 31, tFirst: 1.4, tLast: 8.7, span: SPAN };
  assert.equal(verdict([lag]).retry, true);
  assert.deepEqual(verdict([lag, { ...clean, tFirst: 8.7, tLast: 8.73 }]).fails, []);
});

test('chậm vì tải ở lần 1 (trung vị vượt mốc) rồi lần 2 sạch ⇒ qua', () => {
  assert.deepEqual(verdict([{ ...clean, median: 1300 }, clean]).fails, []);
});

test('không đọc được thống kê ở cả hai lần ⇒ đỏ', () => {
  const none = { median: 20, tFirst: 0, tLast: 0, span: SPAN };
  assert.equal(verdict([none, none]).fails.length, 2);
});

// kiem-uif in câu báo của assertion đỏ (có số đo) cho bộ test CSDL — thử trên đầu ra TAP thật của node --test.
test('tapErrors: lấy được câu báo + số đo của assertion đỏ từ TAP thật', async () => {
  const { spawnSync } = await import('node:child_process'); const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const { pathToFileURL } = await import('node:url');
  const { tapErrors } = await import(pathToFileURL(join(import.meta.dirname, '../../../tools/lib/tap-errors.mjs')).href);
  const d = mkdtempSync(join(tmpdir(), 'tap-err-')); const f = join(d, 'red.test.mjs');
  writeFileSync(f, "import { test } from 'node:test'; import assert from 'node:assert/strict';\n"
    + "test('AT14 do', () => { assert.deepEqual(['lần 1: trung vị 1140 ms vượt mốc 1000 ms'], [], 'đỏ ở cả 2 lần đo: lần 1: trung vị 1140 ms | lần 2: trung vị 1188 ms'); });\n"
    + "test('xanh', () => {});\n");
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; // con chạy như một bộ test riêng, không báo về test cha
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', f], { encoding: 'utf8', env });
  assert.notEqual(r.status, 0);
  const e = tapErrors(r.stdout);
  assert.equal(e.length, 1, JSON.stringify(e));
  assert.match(e[0], /^AT14 do: .*trung vị 1140 ms \| lần 2: trung vị 1188 ms/);
  assert.deepEqual(tapErrors('TAP version 13\nok 1 - x\n# pass 1\n'), []);
});
