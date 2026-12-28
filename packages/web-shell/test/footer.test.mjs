// [2026-11-29 08:56 PM Johnny Chu - Chu Hoàng Anh] FOOTER-1 — chân trang "Open Silk phiên bản x": chữ nhỏ, góc dưới phải, số lấy từ core.meta.about thật
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

process.env.DATABASE_URL ??= 'postgres://x@localhost/x';
process.env.NODE_ENV = 'test';
const { OpenSilkFooter, openSilkLabel } = await import('../dist/footer.js');
const { readAbout } = await import('../../platform/dist/core/about.js');

// [2026-12-28 05:21 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — nhãn đổi sang Open Backend
test('nhãn: "Open Backend phiên bản x"; thiếu số ⇒ rỗng, không hiện undefined', () => {
  assert.equal(openSilkLabel({ openSilk: { version: '0.7.0' } }), 'Open Backend phiên bản 0.7.0');
  assert.equal(openSilkLabel({}), '');
  assert.equal(openSilkLabel(null), '');
});

test('vẽ: một dòng chữ nhỏ, căn phải, đúng số của lõi đang chạy (khớp core.meta.about)', () => {
  const about = readAbout();
  const out = renderToStaticMarkup(h(OpenSilkFooter, { call: async () => ({}), initial: about }));
  assert.match(out, /^<footer class="bz-footer"/);
  assert.match(out, /justify-content:flex-end/);
  assert.match(out, /font-size:12px/);
  assert.ok(out.includes(`Open Backend phiên bản ${about.openSilk.version}`));
  assert.ok(!/Open Cake|Phiên bản [0-9]/.test(out), 'không ghi tên / phiên bản app — chủ chốt chỉ tên lõi (Open Backend)');
});

test('chưa có số ⇒ giữ chỗ, không chữ lỗi', () => {
  const out = renderToStaticMarkup(h(OpenSilkFooter, { call: async () => { throw new Error('x'); } }));
  assert.ok(out.includes('bz-footer'));
  assert.ok(!/lỗi|undefined|error/i.test(out));
});

// [2026-12-27 01:27 PM Johnny Chu - Chu Hoàng Anh] L-256 — thanh Bàn soi và dòng phiên bản trong MỘT <footer>: app lưới chỉ cho `footer` trải ngang là đủ (open-kiot: thanh rơi vào cột menu)
test('một phần tử gốc: thanh Bàn soi nằm TRONG <footer class="bz-footer">, trước dòng phiên bản', () => {
  const traceId = 'df9de1e0aaaabbbbccccddddeeeeffff';
  const out = renderToStaticMarkup(h(OpenSilkFooter, {
    call: async () => ({}),
    initial: { openSilk: { version: '0.9.16' } },
    inspectorInitial: { traces: [{ traceId, root: 'HTTP GET /api/v1/actions/kiot.stock', durationMs: 12, sqlCount: 1, sqlMs: 1, errors: 0 }] },
  }));
  assert.ok(out.includes('class="bz-ins'), 'có thanh Bàn soi khi truyền inspectorInitial');
  assert.match(out, /^<footer class="bz-footer">/);
  assert.match(out, /<\/footer>$/);
  assert.equal(out.match(/<footer\b/g).length, 1);
  assert.ok(out.indexOf('class="bz-ins') < out.indexOf('bz-version'), 'thanh đứng trên dòng phiên bản');
  // gốc duy nhất: đóng </footer> ở cuối là thẻ đóng của chính phần tử mở đầu ⇒ không còn phần tử anh em ở ngoài
  assert.equal(out.lastIndexOf('</footer>'), out.length - '</footer>'.length);
});
