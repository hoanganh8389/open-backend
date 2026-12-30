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

/** Kiểm mã nguồn createServer. Trả { loi: [{ dong, ly }], goi: [{ ten, dong }] }. Thuần. */
export function kiem(src, choPhep = CHO_PHEP) {
  const s = boChuThich(src);
  const loi = [];
  const m = /\bconst\s+actions\s*=\s*\[/.exec(s);
  if (!m) return { loi: [{ dong: 0, ly: 'không tìm thấy `const actions = [` trong createServer — cập nhật máy kiểm theo mã mới' }], goi: [] };
  const mo = m.index + m[0].length - 1;
  const dong = khopNgoac(s, mo);
  if (dong < 0) return { loi: [{ dong: dongCua(src, mo), ly: 'mảng actions không đóng ngoặc' }], goi: [] };
  const goi = [];
  for (const g of s.slice(mo, dong + 1).matchAll(GOI)) {
    const d = dongCua(src, mo + g.index);
    goi.push({ ten: g[1], dong: d });
    if (!choPhep.has(g[1])) loi.push({ dong: d, ly: `gọi factory \`${g[1]}(…)\` trong mảng actions: mỗi server dựng action MỚI cùng mã ⇒ server thứ hai trong một tiến trình ném "Trùng mã action" (L-300). Trải một hằng cấp module, gắn tuỳ chọn của server theo request (kiểu bindMigrationConsole)` });
  }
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

/** Mẫu cho --self-test: [tên, mã, số lỗi mong đợi]. */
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
];

function main(argv) {
  if (argv.includes('--self-test')) {
    let hong = 0;
    for (const [ten, ma, mong] of MAU) {
      const n = kiem(ma).loi.length;
      const ok = n === mong;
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
