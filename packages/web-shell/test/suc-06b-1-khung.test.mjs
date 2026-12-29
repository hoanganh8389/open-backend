// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:41 AM Johnny Chu - Chu Hoàng Anh] SUC-06b-1 — vectơ cho chỗ cắm T1 (resolve khi khôi phục), T2 (resolve địa chỉ đang mở), T3 (storeKey null),
//   T6 (mở lại bằng liên kết; chỗ cắm chỉ thêm: storeOwner thay cho storeKey null, Tab.nav thay cho tuỳ chọn relink) của TabWorkspace (docs/phases/PHASE-008-SILK-UI-CONSOLIDATION/30-SUC-06B-SHELL-SEAMS.md §2). Không có DOM: hàm thuần + lần dựng đầu (SSR);
//   phần hiệu ứng (chuyển hướng, ghi nhớ) do UAT của app kiểm ở PR dùng lõi (TAI-LAI, UAT81)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const D = await import('../dist/dock-kit.js');
const html = (el) => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const at = (pathname, search = '') => ({ pathname, search });
const paths = (tabs) => tabs.map((t) => t.pathname);
const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); }, m }; };

// quy địa chỉ kiểu app: đường cũ ⇒ mới, màn không có ⇒ null
const ALIASES = { '/mua-hang/phieu-mua': '/mua-hang/tong-hop', '/mua-hang/tra-ncc': '/mua-hang/tong-hop', '/cu': '/moi' };
const CO_MAN = new Set(['/', '/mua-hang/tong-hop', '/moi', '/quy', '/kho']);
const resolve = (a) => { const p = ALIASES[a.pathname] ?? a.pathname; return CO_MAN.has(p) ? { ...a, pathname: p } : null; };

test('SUC-06b T1 parseTabs + resolve: đổi đường cũ, bỏ màn không có, bỏ trùng SAU khi đổi (giữ thẻ đầu), giữ meta', () => {
  const raw = [
    { pathname: '/mua-hang/phieu-mua', search: '?mo=1&k=2', meta: { seat: 'S1' } },
    { pathname: '/khong-co' },
    { pathname: '/mua-hang/tra-ncc', search: '?k=9' },
    { pathname: '/quy' },
  ];
  const t = D.parseTabs(raw, ['mo'], resolve);
  assert.deepEqual(t.map((x) => [x.pathname, x.search, x.meta]), [['/mua-hang/tong-hop', '?k=2', { seat: 'S1' }], ['/quy', '', undefined]]);
  assert.equal(new Set(t.map((x) => x.key)).size, 2, 'mỗi thẻ một khoá dựng');
});

test('SUC-06b T1 resolve nhận địa chỉ đã bỏ tham số lệnh và meta; được đổi tham số / meta', () => {
  const seen = [];
  const t = D.parseTabs([{ pathname: '/cu', search: '?mo=7&x=1', meta: 1 }], ['mo'], (a) => { seen.push(a); return { pathname: '/moi', search: '?y=2', meta: 2 }; });
  assert.deepEqual(seen, [{ pathname: '/cu', search: '?x=1', meta: 1 }]);
  assert.deepEqual(t.map((x) => [x.pathname, x.search, x.meta]), [['/moi', '?y=2', 2]]);
});

test('SUC-06b T1 không truyền resolve ⇒ như cũ (K1)', () => {
  const raw = [{ pathname: '/cu' }, { pathname: '/khong-co' }, { pathname: '/cu' }];
  assert.deepEqual(paths(D.parseTabs(raw)), ['/cu', '/khong-co']);
});

test('SUC-06b T1 loadTabs + resolve; kho máy và kho từ xa gộp sau khi cùng qua resolve', () => {
  const st = memStore({ k: JSON.stringify([{ pathname: '/cu' }, { pathname: '/khong-co' }, { pathname: '/kho' }]) });
  const local = D.loadTabs(st, 'k', [], resolve);
  assert.deepEqual(paths(local), ['/moi', '/kho']);
  const remote = D.parseTabs([{ pathname: '/mua-hang/phieu-mua' }, { pathname: '/cu' }, { pathname: '/xoa-roi' }], [], resolve);
  assert.deepEqual(paths(remote), ['/mua-hang/tong-hop', '/moi']);
  assert.deepEqual(paths(D.mergeTabs(remote, local, 20)), ['/mua-hang/tong-hop', '/moi', '/kho']);
});

test('SUC-06b T2 routeTab: không resolve ⇒ mở; đường cũ ⇒ chuyển hướng (giữ tham số); không có màn ⇒ về trang đầu; trang đầu không bị đẩy về chính nó', () => {
  assert.deepEqual(D.routeTab(at('/bat-ky'), undefined), { to: 'open' });
  assert.deepEqual(D.routeTab(at('/quy', '?a=1'), resolve), { to: 'open' });
  assert.deepEqual(D.routeTab(at('/cu', '?moi=order&ncc=5'), resolve), { to: 'redirect', href: '/moi?moi=order&ncc=5' });
  assert.deepEqual(D.routeTab(at('/khong-co'), resolve, '/'), { to: 'home', href: '/' });
  assert.deepEqual(D.routeTab(at('/'), () => null, '/'), { to: 'open' });
  assert.deepEqual(D.routeTab(at('/khong-co'), resolve, '/tong-quan'), { to: 'home', href: '/tong-quan' });
});

const titles = new Map([['/quy', { label: 'Tiền mặt' }], ['/kho', { label: 'Kho' }], ['/moi', { label: 'Màn mới' }]]);
const ws = (p) => h(D.TabWorkspace, { onNavigate: () => {}, titles, render: (tab) => h('div', { className: 'than' }, `màn ${tab.pathname}`), ...p });
const tabsIn = (s) => [...s.matchAll(/màn (\/[^<]*)</g)].map((m) => m[1]);

test('SUC-06b T2 TabWorkspace: địa chỉ không có màn / đường cũ không mở thẻ (lần dựng đầu)', () => {
  const store = memStore({ t: JSON.stringify([{ pathname: '/quy' }]) });
  assert.deepEqual(tabsIn(html(ws({ current: at('/khong-co'), resolve, store, storeKey: 't' }))), ['/quy']);
  assert.deepEqual(tabsIn(html(ws({ current: at('/cu'), resolve, store, storeKey: 't' }))), ['/quy'], 'đường cũ chờ chuyển hướng, không mở thẻ đường cũ');
  assert.deepEqual(tabsIn(html(ws({ current: at('/kho'), resolve, store, storeKey: 't' }))), ['/quy', '/kho']);
  assert.deepEqual(tabsIn(html(ws({ current: at('/khong-co'), store, storeKey: 't' }))), ['/quy', '/khong-co'], 'không resolve ⇒ như cũ (K1)');
});

test('SUC-06b T1 TabWorkspace: thẻ khôi phục ở máy đi qua resolve', () => {
  const store = memStore({ t: JSON.stringify([{ pathname: '/cu' }, { pathname: '/khong-co' }, { pathname: '/moi' }]) });
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), resolve, store, storeKey: 't' }))), ['/moi', '/quy']);
});

test('SUC-06b T3 storeOwner: null ⇒ không đọc thẻ đã nhớ (chỉ thẻ đang xem); có chủ ⇒ đọc khoá <storeKey>:<chủ>, không lẫn chủ khác; không truyền ⇒ như cũ', () => {
  const store = memStore({
    'bizcity.tabs': JSON.stringify([{ pathname: '/kho' }]),
    'ketoan.tabs:1:A': JSON.stringify([{ pathname: '/moi' }]),
    'ketoan.tabs:1:B': JSON.stringify([{ pathname: '/kho' }]),
  });
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), store, storeOwner: null }))), ['/quy']);
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), store, storeKey: 'ketoan.tabs', storeOwner: null }))), ['/quy']);
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), store, storeKey: 'ketoan.tabs', storeOwner: '1:A' }))), ['/moi', '/quy']);
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), store, storeKey: 'ketoan.tabs', storeOwner: '1:B' }))), ['/kho', '/quy'], 'người B không thấy thẻ của A');
  assert.deepEqual(tabsIn(html(ws({ current: at('/quy'), store }))), ['/kho', '/quy'], 'mặc định vẫn đọc bizcity.tabs (K1)');
});

const nav = (pathname, search, n, o = {}) => ({ pathname, search, nav: n, ...o });
test('SUC-06b T6 openTab: chuyển thẻ giữ thân; liên kết mới cùng tham số dựng lại; replace giữ thân; liên kết khác tham số dựng lại', () => {
  const Q = '?moi=order&ncc=5';
  const t0 = D.openTab([], nav('/ncc', Q, 'n1'));
  const k0 = t0[0].key;
  assert.equal(t0[0].nav, 'n1', 'thẻ nhớ lần điều hướng đã mở nó');
  assert.equal(D.openTab(t0, nav('/ncc', Q, 'n2'), { fromTab: true })[0].key, k0, 'bấm thẻ: giữ thân');
  assert.equal(D.openTab(t0, nav('/ncc', Q, 'n1'))[0].key, k0, 'cùng lần điều hướng (vẽ lại): giữ thân');
  assert.equal(D.openTab(t0, at('/ncc', Q))[0].key, k0, 'app không đưa nav: như cũ (K1)');
  const re = D.openTab(t0, nav('/ncc', Q, 'n2'));
  assert.notEqual(re[0].key, k0, 'bấm lại liên kết: dựng lại để chạy lại lệnh');
  assert.equal(re[0].nav, 'n2');
  assert.equal(D.openTab(re, nav('/ncc', Q, 'n2'))[0].key, re[0].key, 'cùng lần bấm đó vẽ lại: không dựng lần nữa');
  assert.equal(D.openTab(t0, nav('/ncc', Q, 'n3', { replace: true }))[0].key, k0, 'thay địa chỉ (at.replace): không dựng lại');
  assert.equal(D.openTab(t0, nav('/ncc', Q, 'n3'), { replace: true })[0].key, k0, 'thay địa chỉ (o.replace): không dựng lại');
  const r = D.openTab(t0, nav('/ncc', '?the=2', 'n4', { replace: true }));
  assert.deepEqual([r[0].key, r[0].search], [k0, '?the=2'], 'màn tự ghi trạng thái lên địa chỉ: nhớ tham số, giữ thân');
  assert.notEqual(D.openTab(t0, nav('/ncc', '?ncc=6', 'n5'))[0].key, k0, 'liên kết khác tham số: dựng lại');
  const e = D.openTab([], nav('/quy', '', 'm1'));
  assert.equal(D.openTab(e, nav('/quy', '', 'm2'))[0].key, e[0].key, 'không tham số: không có lệnh để chạy lại, giữ thân');
});

test('SUC-06b T6 nav không đọc từ kho nhớ (máy / từ xa)', () => {
  const remembered = D.parseTabs([{ pathname: '/quy', search: '?a=1', nav: 'n9' }]);
  assert.equal('nav' in remembered[0], false, 'parseTabs không lấy nav');
});
