// [2026-12-31 08:56 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC — trang thử: huy hiệu lỗi kỹ thuật THẬT (InspectorBar + KhayMaTraCuu, render máy chủ) với tokens.css,
// chụp bằng Edge headless để đặt cạnh mockup ban-soi.html #i6 / #i6s / #i6m đã duyệt. Không phải test. Dữ liệu minh hoạ.
//
//   pnpm --filter @bizcity/web-shell build && node packages/web-shell/test/chup/chup-huy-hieu.mjs
// Ra: docs/ui/mockup-shots/that-i6-huy-hieu-thanh.png, that-i6-the-loi.png, that-i6s-khay-nho.png, that-i6m-dien-thoai.png
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const { InspectorBar } = await import('../../dist/inspector-bar.js');
const { INSPECTOR_CSS } = await import('../../dist/inspector-css.js');
const { MTC_CSS } = await import('../../dist/error-badge-css.js');
const { KhayMaTraCuu } = await import('../../dist/error-badge.js');
const { docMaLoi, khoMaTraCuu } = await import('../../dist/ma-tra-cuu-model.js');
const tokens = readFileSync(path.join(root, 'docs/ui/mockup-src/tokens.css'), 'utf8');

const T1 = '6860d54c11112222333344445555aaaa', T2 = 'a91c07e211112222333344445555bbbb';
const now = (m) => new Date(Date.UTC(2026, 11, 31, 7, m));
const ghi = (code, status, extra, m) => khoMaTraCuu.ghi(docMaLoi({ status, method: 'POST', path: '/api/v1/actions/ban-hang.don.duyet', screen: '/ban-hang/don/12', error: { code, ...extra }, now: now(m) }));
ghi('PERIOD_LOCKED', 409, { requestId: 'req-7f2a01', traceId: T2, details: { reason: 'PERIOD_CLOSED' } }, 2);
ghi('UPSTREAM_TIMEOUT', 504, { requestId: 'req-7f2d55' }, 19);
ghi('INTERNAL_ERROR', 500, { requestId: 'req-7f3a90', traceId: T1 }, 22);

const summary = { traceId: T1, root: 'HTTP POST /api/v1/actions/ban-hang.don.duyet', durationMs: 96, sqlCount: 4, sqlMs: 8, errors: 1 };
const detail = { ...summary, spans: [{ spanId: '1', name: summary.root, startMs: 0, durationMs: 96, error: true, attributes: { 'http.response.status_code': 500 } }], groups: [], actions: [{ spanId: '2', action: 'ban-hang.don.duyet', outcome: 'error', code: 'INTERNAL_ERROR', durationMs: 90, sql: { count: 4, ms: 8 } }] };
const call = async () => ({});
const app = (...kids) => renderToStaticMarkup(h('div', { className: 'harness' }, h('div', { className: 'app-gia' }, h('h1', null, 'Đơn bán hàng'), h('div', { className: 'ghost' }), h('div', { className: 'ghost', style: { height: 380 } })), ...kids));
const thanh = (initial) => h(InspectorBar, { call, initial: { traces: [summary], mode: 'dev', detail, ...initial } });

const trang = (w, body, nhan) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>${tokens}</style><style>${INSPECTOR_CSS}${MTC_CSS}
body{margin:0;background:var(--background)} .harness{min-height:100vh;display:grid;grid-template-rows:1fr auto;width:${w}px}
.app-gia{padding:${w < 600 ? 60 : 48}px ${w < 600 ? 14 : 28}px 22px;display:grid;gap:14px;align-content:start;opacity:.55} .app-gia h1{margin:0;font:800 26px Manrope,sans-serif}
.ghost{height:44px;background:var(--card);border:1px solid var(--border);border-radius:8px}
.nhan{position:fixed;right:12px;top:10px;font:12px Manrope,sans-serif;background:var(--warning-soft);color:var(--warning);border-radius:6px;padding:2px 8px;z-index:99;max-width:${w - 40}px}
</style></head><body><span class="nhan">${nhan}</span>${body}</body></html>`;

const out = mkdtempSync(path.join(tmpdir(), 'oc-chup-mtc-'));
const shots = path.join(root, 'docs/ui/mockup-shots');
const edge = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const NHAN = 'Mã thật · InspectorBar + KhayMaTraCuu · dữ liệu minh hoạ';
const viec = [
  ['that-i6-huy-hieu-thanh', 1800, 700, app(thanh({}))],
  ['that-i6-the-loi', 1800, 1100, app(thanh({ open: true, tab: 'errors' }))],
  ['that-i6s-khay-nho', 1200, 700, app(h(KhayMaTraCuu, { initialOpen: true }))],
  ['that-i6m-dien-thoai', 390, 844, app(thanh({ open: true, tab: 'errors' }))],
];
let chup = 0;
for (const [ten, w, hgt, body] of viec) {
  const f = path.join(out, `${ten}.html`);
  writeFileSync(f, trang(w, body, NHAN));
  if (!existsSync(edge)) continue;
  const r = spawnSync(edge, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${w},${hgt}`, `--screenshot=${path.join(shots, `${ten}.png`)}`, pathToFileURL(f).href]);
  if (r.status === 0 && existsSync(path.join(shots, `${ten}.png`))) chup++;
}
console.log(existsSync(edge) ? `ĐẠT: chụp ${chup} / ${viec.length} ảnh vào docs/ui/mockup-shots/that-i6*.png · HTML: ${out}` : `SKIP: không có Edge (đặt EDGE=…) · HTML: ${out}`);
