// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] SUC-06b — thử TƯƠNG TÁC THẬT của khung thẻ trong trình duyệt (Edge headless): T2 chuyển hướng (resolve + onRedirect),
//   T3 nhớ theo chủ (storeOwner: null không ghi, đổi chủ nạp thẻ của chủ mới), T4 metaKey, T5 onBlocked một lần, T6 bấm lại liên kết dựng lại thẻ,
//   T7 useKeptDraftAsync (chưa đọc xong không ghi, đọc xong có restored), T8 đóng thẻ ⇒ keepDockDrafts giữ nháp cửa sổ, T10 thẻ ẩn giữ chữ đang gõ.
//   Không phải test của `pnpm test` (cần Edge); chỉ đọc, không ghi gì ngoài thư mục tạm.
//
//   pnpm --filter @bizcity/web-shell build && node packages/web-shell/test/chup/thu-khung-the.mjs
//   EDGE="C:/…/msedge.exe" node …   # Edge khác mặc định; không có Edge ⇒ SKIP (không phải PASS)
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, '../..');
const edge = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!existsSync(edge)) { console.log('SKIP: không có Edge — chưa thử tương tác'); process.exit(0); }

const PAGE = `<!doctype html><meta charset="utf-8">
<script src="/umd/react.js"></script><script src="/umd/react-dom.js"></script>
<script type="importmap">{"imports":{"react":"/shim/react.js","react/jsx-runtime":"/shim/jsx.js"}}</script>
<div id="app"></div><pre id="kq"></pre>
<script type="module">
import * as D from '/dist/dock-kit.js';
const h = React.createElement;
const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
localStorage.clear(); sessionStorage.clear();
const mem = new Map(); const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, v); } };
mem.set('t:A', JSON.stringify([{ pathname: '/cu' }, { pathname: '/kho' }, { pathname: '/xoa-roi' }]));
mem.set('t:B', JSON.stringify([{ pathname: '/ban' }]));
const ALIAS = { '/cu': '/moi' }; const CO = new Set(['/', '/moi', '/kho', '/ban', '/ncc', '/quy']);
const resolve = (a) => { const p = ALIAS[a.pathname] ?? a.pathname; return CO.has(p) ? { ...a, pathname: p } : null; };
const log = { redirect: [], blocked: [], closed: [], mounts: {} };
const titles = new Map([...CO].map((p) => [p, { label: 'Màn ' + p }]));
let nav = 0;
const drafts = new Map();
let delayRead = null;
const asyncKeeper = { read: (k) => new Promise((r) => { delayRead = () => r(drafts.get(k)); }), write: async (k, v) => { drafts.set(k, v); }, remove: async (k) => { drafts.delete(k); } };
const dock = D.createDockStore();
function Body({ tab }) {
  React.useEffect(() => { log.mounts[tab.pathname] = (log.mounts[tab.pathname] ?? 0) + 1; }, []);
  const [txt, setTxt] = React.useState('');
  const d = D.useDockWindow(() => {}, { key: '1', dirty: txt !== '', label: 'Phiếu ' + tab.pathname }, tab.pathname === '/ncc' ? { kind: 'po', draft: () => ({ txt }) } : undefined);
  const kept = D.useKeptDraftAsync(tab.pathname === '/quy' ? 'q:1' : undefined, txt, { keeper: asyncKeeper, delay: 10 });
  return h('div', null, h('input', { 'aria-label': 'o ' + tab.pathname, value: txt, onChange: (e) => setTxt(e.target.value) }),
    h('span', { className: 'ready-' + tab.pathname.slice(1) }, String(kept.ready) + '|' + JSON.stringify(kept.restored ?? null)));
}
let setApp;
function App() {
  const [s, set] = React.useState({ cur: { pathname: '/cu', search: '', nav: 'n0' }, owner: 'A', seat: undefined, blocked: [] });
  setApp = set;
  const go = (href, replace) => { const [p, q = ''] = href.split('?'); set((x) => ({ ...x, cur: { pathname: p, search: q ? '?' + q : '', nav: 'n' + (++nav), ...(replace ? { replace: true } : {}) } })); };
  return h(D.DockProvider, { store: dock, current: s.cur.pathname }, h(D.TabWorkspace, {
    current: s.cur, titles, store, storeKey: 't', storeOwner: s.owner, resolve,
    onNavigate: (href) => go(href, false), onRedirect: (href) => { log.redirect.push(href); go(href, true); },
    metaOf: () => s.seat, metaKey: s.seat ? 'S' : undefined,
    status: (tab) => (s.blocked.includes(tab.pathname) ? { label: 'Khác ghế', blocked: true } : undefined),
    onBlocked: (p) => log.blocked.push(...p),
    onClosed: (p) => { log.closed.push(...p); void D.keepDockDrafts(dock, { read: (k) => drafts.get(k), write: (k, v) => { drafts.set(k, v); }, remove: () => {} }, { tabs: p }); },
    onTabsChange: (t) => { window.__tabs = t; },
    render: (tab) => h(Body, { tab }),
  }));
}
ReactDOM.createRoot($('#app')).render(h(App));
const goto = async (href, replace) => { const [p, q = ''] = href.split('?'); setApp((x) => ({ ...x, cur: { pathname: p, search: q ? '?' + q : '', nav: 'n' + (++nav), ...(replace ? { replace: true } : {}) } })); await wait(); };
const tabs = () => (window.__tabs ?? []).map((t) => t.pathname);
const typeIn = async (label, v) => { const el = $('input[aria-label="' + label + '"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); await wait(); };
const out = [];
const ok = (name, cond, got) => out.push({ name, kq: cond ? 'PASS' : 'FAIL', got: JSON.stringify(got).slice(0, 160) });
try {
  await wait(250);
  ok('T1/T2 mở /cu ⇒ chuyển hướng replace sang /moi; thẻ khôi phục /cu⇒/moi, /xoa-roi bị bỏ', log.redirect.join() === '/moi' && tabs().join() === '/moi,/kho', [log.redirect, tabs()]);
  ok('T3 chủ A: chưa ghi gì mới ngoài khoá t:A', [...mem.keys()].sort().join() === 't:A,t:B', [...mem.keys()]);
  await goto('/khong-co');
  ok('T2 màn không có ⇒ về / (replace), không mở thẻ /khong-co', log.redirect.at(-1) === '/' && !tabs().includes('/khong-co'), [log.redirect, tabs()]);
  await goto('/ncc?moi=po&ncc=5');
  await typeIn('o /ncc', 'đang gõ');
  await goto('/kho');
  ok('mở thẻ mới chỉ dựng thân một lần (trước đây hai lần)', log.mounts['/ncc'] === 1 && log.mounts['/'] === 1, log.mounts);
  ok('T10 sang thẻ khác: ô nhập của /ncc vẫn giữ chữ', $('input[aria-label="o /ncc"]').value === 'đang gõ', $('input[aria-label="o /ncc"]').value);
  await goto('/ncc?moi=po&ncc=5');
  ok('T6 bấm lại liên kết cùng tham số ⇒ dựng lại thẻ /ncc (mount lần 2)', log.mounts['/ncc'] === 2, log.mounts);
  await typeIn('o /ncc', 'phiếu 5');
  await goto('/ncc?moi=po&ncc=5&the=2', true);
  ok('T6 thay địa chỉ (replace) ⇒ giữ thân, chữ còn', log.mounts['/ncc'] === 2 && $('input[aria-label="o /ncc"]').value === 'phiếu 5', log.mounts);
  setApp((x) => ({ ...x, seat: { ghe: 'G1' } })); await wait();
  ok('T4 metaKey đổi ⇒ thẻ chưa có meta được gắn ghế', (window.__tabs ?? []).every((t) => t.meta && t.meta.ghe === 'G1'), (window.__tabs ?? []).map((t) => t.meta));
  setApp((x) => ({ ...x, blocked: ['/kho'] })); await wait(); setApp((x) => ({ ...x, blocked: ['/kho'] })); await wait();
  ok('T5 thẻ /kho bị chặn ⇒ onBlocked một lần', log.blocked.join() === '/kho', log.blocked);
  setApp((x) => ({ ...x, blocked: [] })); await wait(); setApp((x) => ({ ...x, blocked: ['/kho'] })); await wait();
  ok('T5 hết chặn rồi chặn lại ⇒ báo lại', log.blocked.join() === '/kho,/kho', log.blocked);
  const x = $$('.bz-ws-tab').find((el) => el.textContent.includes('/ncc'))?.querySelector('.bz-ws-x');
  x.dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(150);
  ok('T8 đóng thẻ /ncc ⇒ giữ nháp cửa sổ đang sửa (po:1)', log.closed.includes('/ncc') && JSON.stringify(drafts.get('po:1')) === JSON.stringify({ txt: 'phiếu 5' }), [log.closed, drafts.get('po:1')]);
  drafts.set('q:1', 'đã giữ');
  await goto('/quy');
  await typeIn('o /quy', 'gõ trước khi đọc xong');
  await wait(60);
  ok('T7 chưa đọc xong ⇒ không ghi đè bản đã giữ', drafts.get('q:1') === 'đã giữ' && $('.ready-quy').textContent === 'false|null', [drafts.get('q:1'), $('.ready-quy').textContent]);
  delayRead(); await wait();
  ok('T7 đọc xong ⇒ restored = bản đã giữ, ready', $('.ready-quy').textContent === 'true|"đã giữ"', $('.ready-quy').textContent);
  await wait(60);
  ok('T7 sau khi đọc xong mới ghi giá trị đang gõ', drafts.get('q:1') === 'gõ trước khi đọc xong', drafts.get('q:1'));
  setApp((x) => ({ ...x, owner: null })); await wait();
  const before = mem.get('t:A');
  await goto('/ban');
  ok('T3 storeOwner null ⇒ bỏ danh sách đang có (giữ thẻ đang xem), không ghi khoá nào', tabs().join() === '/quy,/ban' && mem.get('t:A') === before && !mem.has('t:null'), [tabs(), [...mem.keys()]]);
  setApp((x) => ({ ...x, owner: 'B' })); await wait();
  ok('T3 đổi sang chủ B ⇒ thẻ của B, không lẫn thẻ của A', tabs().join() === '/ban', tabs());
} catch (e) { out.push({ name: 'lỗi kịch bản', kq: 'FAIL', got: String(e && e.stack || e) }); }
document.getElementById('kq').textContent = 'KQ' + JSON.stringify(out) + 'KQ';
</script>`;

const files = {
  '/': ['text/html', () => PAGE],
  '/umd/react.js': ['text/javascript', () => readFileSync(path.join(pkg, 'node_modules/react/umd/react.development.js'))],
  '/umd/react-dom.js': ['text/javascript', () => readFileSync(path.join(pkg, 'node_modules/react-dom/umd/react-dom.development.js'))],
  '/shim/react.js': ['text/javascript', () => 'const R = window.React; export default R; export const { createElement, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback, useId, useSyncExternalStore, Fragment, isValidElement } = R;'],
  '/shim/jsx.js': ['text/javascript', () => 'const R = window.React; export const Fragment = R.Fragment; export function jsx(t, p, k) { return R.createElement(t, k === undefined ? p : { ...p, key: k }); } export const jsxs = jsx;'],
};
const server = createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/dist/')) {
    const f = path.join(pkg, u);
    if (!f.startsWith(path.join(pkg, 'dist')) || !existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(readFileSync(f));
  }
  const x = files[u];
  if (!x) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': `${x[0]}; charset=utf-8` }); res.end(x[1]());
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const tmp = mkdtempSync(path.join(tmpdir(), 'khung-the-'));
const dom = await new Promise((resolve) => {
  const p = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${tmp}`, '--virtual-time-budget=15000', '--dump-dom', `http://127.0.0.1:${port}/`]);
  let s = ''; p.stdout.on('data', (d) => { s += d; }); p.on('close', () => resolve(s));
});
server.close();
const m = /KQ(\[.*\])KQ/s.exec(dom);
if (!m) { console.log('FAIL: không đọc được kết quả từ trình duyệt'); if (process.env.DEBUG) console.log(dom.slice(0, 3000)); process.exit(1); }
const kq = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
console.table(kq);
const fail = kq.filter((x) => x.kq !== 'PASS').length;
console.log(fail ? `FAIL: ${fail}/${kq.length}` : `PASS: ${kq.length}/${kq.length} tương tác trong Edge headless`);
process.exitCode = fail ? 1 : 0;
