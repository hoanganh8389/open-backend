// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 12:13 PM Johnny Chu - Chu Hoàng Anh] S047-48-LOI — DateInput `inputClassName` lên chính ô; luật nhìn ô ngày / ô số độ ưu tiên 0 (`:where`), luật cấu trúc giữ.
//   Đo trên trình duyệt thật: test/chup/chup-o-ngay-o-so.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const F = await import('../dist/filter-kit.js');
const K = await import('../dist/form-kit.js');
const html = (el) => renderToStaticMarkup(el);

test('S047-48 DateInput: inputClassName lên ô, className lên khung bọc; không truyền ⇒ ô không có lớp (như cũ)', () => {
  const s = html(h(F.DateInput, { value: '2026-12-29', className: 'khung', inputClassName: 'input o-ngay' }));
  assert.match(s, /<span class="bz-date bz-date-date khung"/);
  assert.match(s, /<input class="input o-ngay"[^>]*data-kind="date"/);
  const c = html(h(F.DateInput, { value: '' }));
  assert.match(c, /<input type="text"/, 'không có thuộc tính class trên ô (K1)');
});

test('S047-48 CSS: luật nhìn ô ngày / ô số trong :where (độ ưu tiên 0); cấu trúc và báo lỗi giữ độ ưu tiên', () => {
  const fk = F.FILTER_KIT_CSS, mk = K.FORM_KIT_CSS;
  assert.match(fk, /:where\(\.bz-date input\)\{height:/);
  assert.match(fk, /:where\(\.bz-date-date\)\{width:9\.5em\}/);
  assert.doesNotMatch(fk, /(^|\n)\.bz-date input\{/, 'không còn luật nhìn ô ngày độ ưu tiên thường');
  assert.match(fk, /(^|\n)\.bz-date\{display:inline-flex/, 'khung bọc giữ');
  assert.match(fk, /(^|\n)\.bz-date-date input,\.bz-date-datetime input\{padding-right:26px\}/, 'chừa chỗ nút lịch giữ');
  assert.match(fk, /(^|\n)\.bz-date-err input\{border-color:var\(--destructive\)/, 'viền đỏ khi lỗi giữ');
  assert.match(mk, /:where\(\.bz-num-input\)\{height:/);
  assert.doesNotMatch(mk, /(^|\n)\.bz-num-input\{/);
  assert.match(mk, /(^|\n)\.bz-num-step \.bz-num-input\{flex:1/, 'ghép nút ▲▼ giữ');
});
