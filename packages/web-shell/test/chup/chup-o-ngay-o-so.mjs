// [2026-12-29 12:13 PM Johnny Chu - Chu Hoàng Anh] S047-48-LOI — đo trên Edge headless: lớp ô của app (nạp TRƯỚC CSS lõi, như app thật) thắng luật nhìn
//   của ô ngày / ô số; app không đặt lớp ⇒ ô vẫn trông như lõi; ô ngày lỗi vẫn viền đỏ. Không phải test (pnpm test không chạy).
//   node packages/web-shell/test/chup/chup-o-ngay-o-so.mjs   (EDGE=… nếu Edge ở chỗ khác; không có Edge ⇒ SKIP)
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const F = await import('../../dist/filter-kit.js');
const K = await import('../../dist/form-kit.js');
const edge = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!existsSync(edge)) { console.log('chup-o-ngay-o-so: SKIP — không có Edge'); process.exit(0); }
const noop = () => {};
const body = renderToStaticMarkup(h('div', null,
  h('div', { id: 'app' }, h(F.DateInput, { value: '2026-12-29', inputClassName: 'input' }), h(K.NumInput, { value: 5, onChange: noop, className: 'input' })),
  h('div', { id: 'tran' }, h(F.DateInput, { value: '2026-12-29' }), h(K.NumInput, { value: 5, onChange: noop }))));
const appCss = '.input{height:40px;padding:0 3px;border:2px solid rgb(1, 2, 3);border-radius:0;background:rgb(250, 240, 230)}';
const tokens = ':root{--control-sm:28px;--space-2:8px;--input:rgb(9, 9, 9);--radius-sm:4px;--card:#fff;--foreground:#000;--destructive:rgb(200, 0, 0)}';
const html = `<!doctype html><html><head><style>${tokens}</style><style>${appCss}</style></head><body>${body}
<style>${F.FILTER_KIT_CSS}</style><style>${K.FORM_KIT_CSS}</style>
<script>
const st = (sel) => { const c = getComputedStyle(document.querySelector(sel)); return { h: c.height, bw: c.borderTopWidth, bc: c.borderTopColor, pl: c.paddingLeft, pr: c.paddingRight }; };
document.body.setAttribute('data-ket-qua', JSON.stringify({ appNgay: st('#app .bz-date input'), appSo: st('#app .bz-num-input'), tranNgay: st('#tran .bz-date input'), tranSo: st('#tran .bz-num-input') }));
</script></body></html>`;
const dir = mkdtempSync(path.join(tmpdir(), 'chup-o-'));
const f = path.join(dir, 'o.html'); writeFileSync(f, html);
const r = spawnSync(edge, ['--headless=new', '--disable-gpu', '--dump-dom', pathToFileURL(f).href], { encoding: 'utf8' });
const m = /data-ket-qua="([^"]*)"/.exec(r.stdout ?? '');
if (!m) { console.log('chup-o-ngay-o-so: KHÔNG ĐẠT — không đọc được kết quả', r.stderr?.slice(0, 300)); process.exit(1); }
const k = JSON.parse(m[1].replace(/&quot;/g, '"'));
const loi = [];
for (const [ten, x] of [['ô ngày có lớp app', k.appNgay], ['ô số có lớp app', k.appSo]]) {
  if (x.h !== '40px' || x.bw !== '2px' || x.bc !== 'rgb(1, 2, 3)' || x.pl !== '3px') loi.push(`${ten}: ${JSON.stringify(x)} (mong lớp .input của app thắng)`);
}
if (k.appNgay.pr !== '26px') loi.push(`ô ngày có lớp app: padding-right ${k.appNgay.pr} (mong 26px chừa nút lịch)`);
for (const [ten, x] of [['ô ngày trần', k.tranNgay], ['ô số trần', k.tranSo]]) {
  if (x.h !== '28px' || x.bw !== '1px' || x.bc !== 'rgb(9, 9, 9)') loi.push(`${ten}: ${JSON.stringify(x)} (mong kiểu lõi như cũ)`);
}
console.log(JSON.stringify(k));
console.log(loi.length ? 'chup-o-ngay-o-so: KHÔNG ĐẠT\n- ' + loi.join('\n- ') : 'chup-o-ngay-o-so: ĐẠT — lớp app thắng luật nhìn; không lớp ⇒ như lõi; nút lịch vẫn chừa chỗ');
process.exit(loi.length ? 1 : 0);
