// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] SUC-06b-2/3/4 — vectơ T4 (fillTabMeta), T5 (newlyBlocked), T7 (coreDraftKeeper: gom ghi, lệch phiên bản,
//   đọc lỗi, máy chủ chưa có core.draft, khoá quá dài), T8 (keepDockDrafts), T10 (thẻ ẩn vẫn dựng thân, chuyển thẻ giữ khoá dựng). Không có DOM: hàm thuần + SSR;
//   hiệu ứng thật trong trình duyệt: test/chup/thu-khung-the.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const D = await import('../dist/dock-kit.js');
const at = (pathname, search = '') => ({ pathname, search });

test('SUC-06b T4 fillTabMeta: chỉ gắn cho thẻ chưa có meta, không ghi đè; không đổi ⇒ cùng mảng', () => {
  const tabs = [{ pathname: '/a', search: '', key: 1 }, { pathname: '/b', search: '?x=1', key: 2, meta: { ghe: 'G1' } }];
  const seen = [];
  const r = D.fillTabMeta(tabs, (a) => { seen.push(a); return { ghe: 'G2' }; });
  assert.deepEqual(r.map((t) => t.meta), [{ ghe: 'G2' }, { ghe: 'G1' }]);
  assert.deepEqual(seen, [{ pathname: '/a', search: '' }], 'metaOf chỉ chạy cho thẻ chưa có meta');
  assert.equal(D.fillTabMeta(tabs, () => undefined), tabs, 'metaOf chưa có dữ liệu ⇒ giữ nguyên mảng');
  assert.equal(D.fillTabMeta(tabs, undefined), tabs);
  assert.equal(D.fillTabMeta(r, () => ({ ghe: 'G3' })), r, 'chạy lần hai không ghi đè');
});

test('SUC-06b T5 newlyBlocked: báo một lần; hết chặn rồi chặn lại ⇒ báo lại', () => {
  let seen = new Set();
  let r = D.newlyBlocked(seen, ['/a']); assert.deepEqual(r.report, ['/a']); seen = r.seen;
  r = D.newlyBlocked(seen, ['/a']); assert.deepEqual(r.report, [], 'vẽ lại không báo lần nữa'); seen = r.seen;
  r = D.newlyBlocked(seen, ['/a', '/b']); assert.deepEqual(r.report, ['/b']); seen = r.seen;
  r = D.newlyBlocked(seen, ['/b']); assert.deepEqual(r.report, []); seen = r.seen;
  r = D.newlyBlocked(seen, ['/a', '/b']); assert.deepEqual(r.report, ['/a'], '/a hết chặn rồi bị chặn lại');
});

/** Máy chủ giả theo khuôn core.draft: id + version, lệch version ⇒ 409. */
function fakeServer({ drafts = [], down = false } = {}) {
  const rows = new Map(drafts.map((d) => [d.id, { ...d }]));
  let seq = 100;
  const calls = [];
  const head = (r) => ({ id: r.id, docType: r.docType, docRef: r.docRef, version: r.version });
  return {
    rows, calls,
    async mine() { calls.push('mine'); if (down === 'none') return null; if (down) throw new Error('mạng'); return { drafts: [...rows.values()].map(head) }; },
    async get(id) { calls.push('get:' + id); const r = rows.get(id); if (!r) throw Object.assign(new Error('404'), { status: 404 }); return { draft: { ...head(r), payload: r.payload } }; },
    async save(b) {
      calls.push('save:' + (b.id ?? 'new') + ':' + JSON.stringify(b.payload.value));
      if (b.id) {
        const r = rows.get(b.id);
        if (!r) throw Object.assign(new Error('404'), { status: 404 });
        if (r.version !== b.expectedVersion) throw Object.assign(new Error('409'), { status: 409 });
        Object.assign(r, { payload: b.payload, title: b.title, version: r.version + 1 });
        return head(r);
      }
      const r = { id: String(++seq), docType: b.docType, docRef: b.docRef ?? null, title: b.title, payload: b.payload, version: 1 };
      rows.set(r.id, r);
      return head(r);
    },
    async discard(id) { calls.push('discard:' + id); rows.delete(id); return { id, discarded: true }; },
  };
}

test('SUC-06b T7 coreDraftKeeper: ghi mới ⇒ một phiếu dở docType riêng, docRef = khoá; đọc lại đúng giá trị; huỷ', async () => {
  const s = fakeServer({ drafts: [{ id: '7', docType: 'ketoan.mua-hang', docRef: 'po:1', version: 1, payload: { x: 1 } }] });
  const k = D.coreDraftKeeper(s, { docType: 'ketoan.dialog', title: (key) => 'Hộp ' + key });
  assert.equal(await k.read('po:1'), undefined, 'phiếu dở cùng docRef nhưng khác docType không phải bản giữ');
  await k.write('po:1', { so: 5 });
  const row = [...s.rows.values()].find((r) => r.docType === 'ketoan.dialog');
  assert.deepEqual([row.docRef, row.title, row.payload], ['po:1', 'Hộp po:1', { key: 'po:1', value: { so: 5 } }]);
  const k2 = D.coreDraftKeeper(s, { docType: 'ketoan.dialog' });
  assert.deepEqual(await k2.read('po:1'), { so: 5 }, 'máy khác (keeper mới) đọc được');
  await k2.remove('po:1');
  assert.equal([...s.rows.values()].some((r) => r.docType === 'ketoan.dialog'), false);
  assert.equal(await k2.read('po:1'), undefined);
});

test('SUC-06b T7 coreDraftKeeper: ghi dồn cùng khoá đi tuần tự, chỉ ghi giá trị mới nhất, đúng phiên bản', async () => {
  const s = fakeServer();
  const k = D.coreDraftKeeper(s, { docType: 'app.dialog' });
  const p1 = k.write('a', 1); const p2 = k.write('a', 2); const p3 = k.write('a', 3);
  await Promise.all([p1, p2, p3]);
  const saves = s.calls.filter((c) => c.startsWith('save'));
  assert.deepEqual(saves, ['save:new:1', 'save:101:3'], 'giá trị 2 bị gom, không ghi');
  assert.equal(s.rows.get('101').version, 2);
  assert.deepEqual(await k.read('a'), 3);
});

test('SUC-06b T7 coreDraftKeeper: lệch phiên bản (sửa ở máy khác) ⇒ đọc lại danh sách, ghi lại một lần', async () => {
  const s = fakeServer({ drafts: [{ id: '9', docType: 'app.dialog', docRef: 'a', version: 1, payload: { value: 0 } }] });
  const k = D.coreDraftKeeper(s, { docType: 'app.dialog' });
  await k.write('a', 1);
  s.rows.get('9').version = 5; // máy khác vừa lưu
  await k.write('a', 2);
  assert.equal(s.rows.get('9').payload.value, 2);
  assert.equal(s.rows.get('9').version, 6);
});

test('SUC-06b T7 coreDraftKeeper: đọc lỗi ⇒ undefined; máy chủ chưa có core.draft ⇒ không làm gì; khoá rỗng / quá 64 ký tự ⇒ bỏ qua', async () => {
  const down = fakeServer({ down: true });
  const k = D.coreDraftKeeper(down, { docType: 'app.dialog' });
  assert.equal(await k.read('a'), undefined);
  await k.write('a', 1); // không ném
  const none = fakeServer({ down: 'none' });
  const k2 = D.coreDraftKeeper(none, { docType: 'app.dialog' });
  await k2.write('a', 1);
  assert.equal(none.calls.some((c) => c.startsWith('save')), false);
  const ok = fakeServer();
  const k3 = D.coreDraftKeeper(ok, { docType: 'app.dialog' });
  await k3.write('x'.repeat(65), 1); await k3.write('', 1);
  assert.equal(ok.calls.length, 0);
});

test('SUC-06b T8 keepDockDrafts: giữ cửa sổ khai kept + có key + đang sửa, đúng thẻ đóng; khoá dockDraftKey', async () => {
  const store = D.createDockStore();
  const win = (id, o) => ({ id, label: id, minimized: false, dirty: false, minimize() {}, restore() {}, close() {}, ...o });
  const add = (id, { kept, ...o }) => { store.add(win(id, o)); if (kept) D.setDockKept(store, id, kept); };
  add('w1', { key: '12', tab: '/mua?x=1', dirty: true, kept: { kind: 'po', draft: () => ({ so: 1 }) } });
  add('w2', { key: '13', tab: '/mua', dirty: false, kept: { kind: 'po', draft: () => ({ so: 2 }) } });
  add('w3', { tab: '/mua', dirty: true, kept: { kind: 'po', draft: () => ({ so: 3 }) } });
  add('w4', { key: '9', tab: '/kho', dirty: true, kept: { kind: 'pk', draft: () => ({ so: 4 }) } });
  add('w5', { key: '8', tab: '/mua', dirty: true });
  const got = new Map();
  const keeper = { read: (k) => got.get(k), write: (k, v) => { got.set(k, v); }, remove: (k) => { got.delete(k); } };
  assert.deepEqual(await D.keepDockDrafts(store, keeper, { tabs: ['/mua'] }), ['po:12'], 'chỉ cửa sổ đang sửa, có key, có kept, thuộc thẻ /mua');
  assert.deepEqual(got.get('po:12'), { so: 1 });
  assert.deepEqual(await D.keepDockDrafts(store, keeper), ['po:12', 'pk:9'], 'đăng xuất: mọi thẻ');
  assert.deepEqual(await D.keepDockDrafts(store, keeper, { tabs: ['/mua'], all: true }), ['po:12', 'po:13']);
  assert.equal(D.dockDraftKey('po', '12'), 'po:12');
});

test('SUC-06b T8 keepDockDrafts với keeper bất đồng bộ (coreDraftKeeper)', async () => {
  const s = fakeServer();
  const store = D.createDockStore();
  store.add({ id: 'w', key: '1', label: 'PO 1', tab: '/mua', minimized: true, dirty: true, minimize() {}, restore() {}, close() {} });
  D.setDockKept(store, 'w', { kind: 'po', draft: () => ({ dong: 3 }) });
  await D.keepDockDrafts(store, D.coreDraftKeeper(s, { docType: 'app.dialog' }), { tabs: ['/mua'] });
  assert.deepEqual([...s.rows.values()].map((r) => [r.docRef, r.payload.value]), [['po:1', { dong: 3 }]]);
});

test('SUC-06b T10 TabWorkspace dựng thân mọi thẻ (thẻ không xem chỉ ẩn); chuyển thẻ (fromTab) giữ khoá dựng ⇒ React giữ trạng thái ô nhập', () => {
  const store = { m: new Map([['t', JSON.stringify([{ pathname: '/a' }, { pathname: '/b' }])]]), getItem(k) { return this.m.get(k) ?? null; }, setItem(k, v) { this.m.set(k, v); } };
  const s = renderToStaticMarkup(h(D.TabWorkspace, { current: at('/b'), onNavigate: () => {}, titles: new Map(), store, storeKey: 't', render: (tab) => h('input', { 'aria-label': 'o ' + tab.pathname, defaultValue: '' }) }));
  assert.match(s, /<section[^>]*role="tabpanel" hidden=""><input aria-label="o \/a"/, 'thẻ /a ẩn nhưng thân vẫn dựng');
  assert.match(s, /<section[^>]*role="tabpanel"><input aria-label="o \/b"/);
  const t = D.openTab([], at('/a', '?q=1'));
  assert.equal(D.openTab(D.openTab(t, at('/b')), at('/a', '?q=1'), { fromTab: true })[0].key, t[0].key);
});
