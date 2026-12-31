#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300) bắt rẻ (1): mảng `actions` của createServer chỉ trải HẰNG cấp module, không gọi factory `*Actions(`.
//   Sổ action là của cả tiến trình: một action KHÁC đối tượng mà cùng mã ⇒ "Trùng mã action". #1244 gọi `migrationConsoleActions(o, S)` trong mảng ⇒ server thứ hai
//   trong một tiến trình ném lỗi, main đỏ; cổng không bắt vì chỉ bộ test CSDL (ob08-console) dựng hai server. Máy kiểm này không cần CSDL: đọc
//   packages/server/src/index.ts, tìm `const actions = [ … ]`, mọi lời gọi `<tên>Actions(` trong đó phải nằm trong CHO_PHEP (mỗi mục có lý do), và thân hàm cho phép
//   không được gọi defineAction / factory `*Actions(` khác. Tuỳ chọn của từng server gắn theo request (bindFileList, bindMigrationConsole), không dựng action mới.
//
//   node tools/kiem-action-mot-lan.mjs              kiểm packages/server/src/index.ts; có lỗi ⇒ thoát 1
//   node tools/kiem-action-mot-lan.mjs --self-test  chạy mẫu đỏ (dạng #1244) / mẫu xanh trong tệp này
//   --tep <tệp> kiểm tệp khác (chỉ để test)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAC_DINH = path.join(ROOT, 'packages', 'server', 'src', 'index.ts');

/** Factory được phép gọi trong mảng actions, kèm lý do. Thêm mục = phải chứng minh hàm trả action HẰNG (dựng một lần cho cả tiến trình). */
export const CHO_PHEP = new Map([
  ['notificationActions', 'hàm cục bộ của index.ts: trả bốn action hằng của core/notify-rules (notifyMineAction, notifyReadAction, notifyPrefsAction, notifyPrefsSetAction), chỉ lọc theo `own`; không dựng action mới'],
]);

/** Thay chú thích và nội dung chuỗi bằng khoảng trắng (giữ nguyên vị trí, xuống dòng) để đếm ngoặc / tìm lời gọi. Thuần. */
export function boChuThich(src) {
  let out = '';
  for (let i = 0; i < src.length;) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); const j = e < 0 ? src.length : e + 2; for (; i < j; i++) out += src[i] === '\n' ? '\n' : ' '; continue; }
    if (c === '"' || c === "'" || c === '`') {
      out += c; i++;
      while (i < src.length && src[i] !== c) { if (src[i] === '\\') { out += '  '; i += 2; continue; } out += src[i] === '\n' ? '\n' : ' '; i++; }
      if (i < src.length) { out += c; i++; }
      continue;
    }
    out += c; i++;
  }
  return out;
}

/** Vị trí [mở, đóng] của ngoặc khớp bắt đầu ở `mo` (đã bỏ chú thích / chuỗi). Thuần. */
function khopNgoac(s, mo) {
  const cap = { '[': ']', '(': ')', '{': '}' };
  const st = [];
  for (let i = mo; i < s.length; i++) {
    if (cap[s[i]]) st.push(cap[s[i]]);
    else if (s[i] === ']' || s[i] === ')' || s[i] === '}') { if (st.pop() !== s[i]) return -1; if (!st.length) return i; }
  }
  return -1;
}

const dongCua = (src, i) => src.slice(0, i).split('\n').length;
const GOI = /(?<![\w$])([A-Za-z_$][\w$]*Actions)\s*\(/g;

// [2026-12-31 07:24 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-343 — the action list may be built by createServer's helper `serverActions` (OB-L2 LEAN-SERVER-INDEX):
//   find the list in `const actions = [ … ]` or in the `return [ … ]` of `function serverActions(`, and follow every local helper the list calls (one copy of the
//   checks per helper body, recursively), so a factory moved into a helper is still caught.
/** Thân `{ … }` của `function <ten>(` trong s (đã bỏ chú thích), hoặc null. Thuần. */
function thanHam(s, ten) {
  const h = new RegExp(`\\bfunction\\s+${ten.replace(/\$/g, '\\$')}\\s*\\(`).exec(s);
  if (!h) return null;
  const tMo = s.indexOf('{', khopNgoac(s, h.index + h[0].length - 1));
  const tDong = khopNgoac(s, tMo);
  return tMo < 0 || tDong < 0 ? null : { mo: tMo, dong: tDong, dau: h.index };
}

/** [mở, đóng] của mảng action: `const actions = [` hoặc `return [` đầu tiên trong thân `function serverActions(`. Thuần. */
function timMang(s) {
  const m = /\bconst\s+actions\s*=\s*\[/.exec(s);
  if (m) return m.index + m[0].length - 1;
  const t = thanHam(s, 'serverActions');
  if (!t) return -1;
  const r = /\breturn\s*\[/.exec(s.slice(t.mo, t.dong));
  return r ? t.mo + r.index + r[0].length - 1 : -1;
}

// a call of a bare name: not a member (`x.f(`), but a spread (`...f(`) is a call
const GOI_HAM = /(?<![\w$])(?<!(?<!\.\.)\.)([A-Za-z_$][\w$]*)\s*\(/g;

/** Kiểm mã nguồn createServer. Trả { loi: [{ dong, ly }], goi: [{ ten, dong }] }. Thuần. */
export function kiem(src, choPhep = CHO_PHEP) {
  const s = boChuThich(src);
  const loi = [];
  const mo = timMang(s);
  if (mo < 0) return { loi: [{ dong: 0, ly: 'không tìm thấy `const actions = [` trong createServer (hay `return [` trong serverActions) — cập nhật máy kiểm theo mã mới' }], goi: [] };
  const dong = khopNgoac(s, mo);
  if (dong < 0) return { loi: [{ dong: dongCua(src, mo), ly: 'mảng actions không đóng ngoặc' }], goi: [] };
  const goi = [];
  const daXem = new Set();
  const quet = (tu, den, noi) => {
    const doan = s.slice(tu, den + 1);
    for (const g of doan.matchAll(GOI)) {
      const d = dongCua(src, tu + g.index);
      goi.push({ ten: g[1], dong: d });
      if (!choPhep.has(g[1])) loi.push({ dong: d, ly: `gọi factory \`${g[1]}(…)\` ${noi}: mỗi server dựng action MỚI cùng mã ⇒ server thứ hai trong một tiến trình ném "Trùng mã action" (L-300). Trải một hằng cấp module, gắn tuỳ chọn của server theo request (kiểu bindMigrationConsole)` });
    }
    for (const g of doan.matchAll(GOI_HAM)) {
      const ten = g[1];
      if (daXem.has(ten) || choPhep.has(ten) || /Actions$/.test(ten)) continue;
      const t = thanHam(s, ten);
      if (!t) continue;
      daXem.add(ten);
      if (/\bdefineAction\s*\(/.test(s.slice(t.mo, t.dong + 1))) loi.push({ dong: dongCua(src, t.dau), ly: `\`${ten}\` (hàm phụ dựng mảng actions) gọi defineAction: dựng action mới mỗi lần gọi` });
      quet(t.mo, t.dong, `trong \`${ten}\` (hàm phụ dựng mảng actions)`);
    }
  };
  quet(mo, dong, 'trong mảng actions');
  for (const [ten] of choPhep) {
    const h = new RegExp(`\\bfunction\\s+${ten}\\s*\\(`).exec(s);
    if (!h) { loi.push({ dong: 0, ly: `CHO_PHEP có \`${ten}\` nhưng index.ts không còn hàm này — gỡ mục khỏi danh sách` }); continue; }
    const tMo = s.indexOf('{', khopNgoac(s, h.index + h[0].length - 1));
    const tDong = khopNgoac(s, tMo);
    const than = s.slice(tMo, tDong + 1);
    if (/\bdefineAction\s*\(/.test(than)) loi.push({ dong: dongCua(src, h.index), ly: `\`${ten}\` (cho phép) gọi defineAction: dựng action mới mỗi lần gọi` });
    for (const g of than.matchAll(GOI)) loi.push({ dong: dongCua(src, tMo + g.index), ly: `\`${ten}\` (cho phép) gọi factory \`${g[1]}(…)\`` });
  }
  return { loi, goi };
}

/** Mẫu cho --self-test: [tên, mã, số lỗi mong đợi, (tuỳ chọn) chữ phải có trong một lỗi]. */
export const MAU = [
  ['đỏ: dạng #1244 (factory dựng action theo tuỳ chọn server)', `async function notificationActions(own) { return [n.a].filter((a) => !own.has(a.id)); }
const actions = [aboutMetaAction, ...MODULE_ACTIONS,
  // [2026-12-30] stamp [x]
  ...(opts.console ? (await import('@bizcity/platform/core/migration-console')).migrationConsoleActions(
    { profile, sources: opts.migrations ?? [] }, { migrate }).filter((a) => !own.has(a.id)) : []),
  ...(opts.notifications ? await notificationActions(own) : [])];`, 1],
  ['xanh: hằng cấp module + tuỳ chọn gắn theo request', `async function notificationActions(own) { return [n.a].filter((a) => !own.has(a.id)); }
bindMigrationConsole(app, { profile });
const actions = [aboutMetaAction, ...MODULE_ACTIONS, ...(opts.console ? M.MIGRATION_CONSOLE_ACTIONS.filter((a) => !own.has(a.id)) : []),
  "makeActions(", ...(opts.notifications ? await notificationActions(own) : [])];`, 0],
  ['đỏ: hàm cho phép dựng action mới', `function notificationActions(own) { return [defineAction({ id: 'x' })]; }
const actions = [...(await notificationActions(own))];`, 1],
  ['đỏ: không tìm thấy mảng', 'mountActions(app, list);', 1],
  ['đỏ: serverActions trả mảng, hàm phụ cục bộ gọi factory (L-343)', `async function notificationActions(own) { return [n.a].filter((a) => !own.has(a.id)); }\nfunction consoleList(o) { return [...(await import('m')).migrationConsoleActions({ profile }, { migrate })]; }
async function serverActions(opts, core) { const own = new Set(); return [core.aboutMetaAction, ...await consoleList(opts)]; }`, 1, 'migrationConsoleActions'],
  ['xanh: serverActions trả mảng, hàm phụ chỉ trải hằng (L-343)', `async function notificationActions(own) { return [n.a].filter((a) => !own.has(a.id)); }
function baseList(opts, core) { return [core.aboutMetaAction, ...core.MODULE_ACTIONS]; }
async function serviceList(opts, own) { return [...(opts.notifications ? await notificationActions(own) : [])]; }
async function serverActions(opts, core) { const own = new Set(); return [...baseList(opts, core), ...await serviceList(opts, own), ...(opts.actions ?? [])]; }`, 0],
  ['đỏ: serverActions gọi factory ngay trong mảng (L-343)', `async function notificationActions(own) { return [n.a].filter((a) => !own.has(a.id)); }\nasync function serverActions(opts) { return [...(opts.console ? M.migrationConsoleActions(opts) : [])]; }`, 1, 'migrationConsoleActions'],
];

function main(argv) {
  if (argv.includes('--self-test')) {
    let hong = 0;
    for (const [ten, ma, mong, chua] of MAU) {
      const loi = kiem(ma).loi;
      const n = loi.length;
      const ok = n === mong && (!chua || loi.some((l) => l.ly.includes(chua)));
      if (!ok) hong++;
      console.log(`${ok ? '✓' : '✗'} ${ten}: ${n} lỗi (mong ${mong})`);
    }
    console.log(`kiem-action-mot-lan --self-test: ${MAU.length - hong}/${MAU.length} mẫu đúng — ${hong ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
    return hong ? 1 : 0;
  }
  const i = argv.indexOf('--tep');
  const tep = i >= 0 ? path.resolve(argv[i + 1]) : MAC_DINH;
  const { loi, goi } = kiem(readFileSync(tep, 'utf8'));
  const ten = path.relative(ROOT, tep).replaceAll('\\', '/');
  for (const l of loi) console.log(`  ${ten}:${l.dong} ${l.ly}`);
  const cho = goi.filter((g) => CHO_PHEP.has(g.ten)).map((g) => g.ten);
  console.log(`kiem-action-mot-lan: ${goi.length} lời gọi factory trong mảng actions (cho phép: ${cho.join(', ') || 'không'}) · lỗi ${loi.length} — ${loi.length ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
  return loi.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
