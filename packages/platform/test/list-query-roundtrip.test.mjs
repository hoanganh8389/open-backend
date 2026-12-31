// [2026-12-31 07:17 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-339 — formatListQuery ⇒ parseListQuery phải trả lại đúng bộ lọc in / nin (xuất file đọc lại truy vấn đã lưu,
//   cleanExportQuery / meta.query làm cùng vòng này). Trước: giá trị kết thúc bằng \ đứng trước giá trị khác bị dính dấu phẩy (['a\\','b'] ⇒ ['a,b']).
//   Liên kết cũ (định dạng trước bản sửa) không có dấu \ đứng ngay trước dấu phẩy phải đọc ra y hệt như trước.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { formatListQuery, parseListQuery } = await import('../dist/core/list-query.js');

// the format / parse of list values before L-339 (packages/platform/src/core/list-query.ts at f1697e79), kept here as the old-link reference
const BS = '\\';
const oldFormatList = (vals) => vals.map((x) => String(x).split(',').join(BS + ',')).join(',');
function oldSplit(v) {
  const out = []; let cur = '';
  for (let i = 0; i < v.length; i++) {
    if (v[i] === BS && v[i + 1] === ',') { cur += ','; i++; } else if (v[i] === ',') { out.push(cur); cur = ''; } else cur += v[i];
  }
  out.push(cur);
  return out;
}

let seed = 20261231;
const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
const ALPHA = ['a', 'b', BS, ',', '.', ' ', 'đ'];
const word = () => Array.from({ length: rnd(5) }, () => ALPHA[rnd(ALPHA.length)]).join('');
const list = () => Array.from({ length: 1 + rnd(4) }, word);
const roundTrip = (op, value) => parseListQuery(formatListQuery({ filters: [{ field: 'code', op, value }] })).filters[0].value;

test('L-339: in / nin values survive format ⇒ parse, for every string over {a, b, \\, ",", ".", " ", đ} including empty ones (property, 5000 lists)', () => {
  for (let i = 0; i < 5000; i++) {
    const v = list(), op = rnd(2) ? 'in' : 'nin';
    assert.deepEqual(roundTrip(op, v), v, JSON.stringify(v));
  }
  assert.deepEqual(roundTrip('in', ['a' + BS, 'b']), ['a' + BS, 'b'], 'the reported case');
  assert.deepEqual(roundTrip('in', [BS + BS, '', ',']), [BS + BS, '', ',']);
});

test('L-339: an old link with no backslash right before a comma parses exactly as before (property, 5000 lists)', () => {
  let checked = 0;
  for (let i = 0; i < 5000; i++) {
    const v = list();
    if (v.some((x, j) => x.includes(BS + ',') || (j < v.length - 1 && x.endsWith(BS)))) continue; // the values the old format could not carry, or carried with \ before ,
    const link = oldFormatList(v);
    assert.deepEqual(parseListQuery({ 'f.code.in': link }).filters[0].value, oldSplit(link), link);
    checked++;
  }
  assert.ok(checked > 1000, `only ${checked} old links checked`);
  // a Windows-like path with backslashes not before a comma is unchanged
  assert.deepEqual(parseListQuery({ 'f.code.in': 'C:' + BS + 'x' + BS + BS + 'y,b' }).filters[0].value, ['C:' + BS + 'x' + BS + BS + 'y', 'b']);
});
