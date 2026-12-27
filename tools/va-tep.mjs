#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-27 09:42 AM Johnny Chu - Chu Hoàng Anh] LANES 1009(4) — vá tệp chỉ qua công cụ ném lỗi khi mẫu không khớp (L-123; thay `sed` / `node -e` — L-113, L-134).
//   Danh sách sửa đọc từ TỆP JSON (không qua dòng lệnh shell ⇒ không mất dấu `\`, không lệch dấu nháy):
//     [{ "tep": "docs/X.md", "tu": "chữ cũ", "thanh": "chữ mới", "so": 1 }, …]     "so" = số lần "tu" phải xuất hiện (mặc định 1)
//   VA-1.khong-khop   "tu" xuất hiện khác "so" lần (0 lần = mẫu sai, như L-123) ⇒ dừng
//   VA-2.rong         "tu" rỗng, hoặc "tu" = "thanh" (không đổi gì) ⇒ dừng
//   VA-3.sau-ghi      đọc lại sau khi ghi: "thanh" phải có mặt đủ lần, tệp đúng nội dung đã tính ⇒ không thì dừng
//   Tất cả hoặc không: mọi lần sửa của mọi tệp được kiểm trên bản trong bộ nhớ TRƯỚC khi ghi tệp đầu tiên.
//   Các lần sửa cùng một tệp chạy theo thứ tự, lần sau thấy kết quả lần trước.
//   node tools/va-tep.mjs <danh-sach.json>              vá; in mỗi tệp một dòng; lỗi ⇒ thoát 1, không tệp nào bị ghi
//   node tools/va-tep.mjs <danh-sach.json> --thu        chỉ kiểm, không ghi
//   node tools/va-tep.mjs <danh-sach.json> --goc <dir>  đường dẫn "tep" tính từ <dir> (mặc định: thư mục hiện tại)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dem = (s, tu) => {
  let n = 0;
  for (let i = s.indexOf(tu); i !== -1; i = s.indexOf(tu, i + tu.length)) n++;
  return n;
};
const ngan = (s) => {
  const t = s.replace(/\s+/g, ' ');
  return t.length > 80 ? `${t.slice(0, 77)}…` : t;
};

/**
 * Tính kết quả vá trong bộ nhớ. Ném Error có `.code` (VA-1 / VA-2) ở lần sửa đầu tiên không khớp.
 * @returns {Map<string, { cu: string, moi: string, sua: { thanh: string, so: number }[] }>}
 */
export function tinhVa(dsSua, goc) {
  if (!Array.isArray(dsSua) || dsSua.length === 0) throw Object.assign(new Error('danh sách sửa phải là mảng có ít nhất một phần tử'), { code: 'VA-2.rong' });
  const tep = new Map();
  dsSua.forEach((s, i) => {
    const noi = `sửa #${i + 1} (${s?.tep ?? '?'})`;
    if (!s || typeof s.tep !== 'string' || typeof s.tu !== 'string' || typeof s.thanh !== 'string') throw Object.assign(new Error(`${noi}: cần "tep", "tu", "thanh" là chuỗi`), { code: 'VA-2.rong' });
    if (s.tu === '') throw Object.assign(new Error(`${noi}: "tu" rỗng`), { code: 'VA-2.rong' });
    if (s.tu === s.thanh) throw Object.assign(new Error(`${noi}: "tu" bằng "thanh" — không đổi gì`), { code: 'VA-2.rong' });
    const so = s.so ?? 1;
    if (!Number.isInteger(so) || so < 1) throw Object.assign(new Error(`${noi}: "so" phải là số nguyên ≥ 1`), { code: 'VA-2.rong' });
    const p = path.resolve(goc, s.tep);
    if (!tep.has(p)) {
      if (!existsSync(p)) throw Object.assign(new Error(`${noi}: không có tệp ${s.tep}`), { code: 'VA-1.khong-khop' });
      const cu = readFileSync(p, 'utf8');
      tep.set(p, { cu, moi: cu, sua: [] });
    }
    const t = tep.get(p);
    const n = dem(t.moi, s.tu);
    if (n !== so) throw Object.assign(new Error(`${noi}: mẫu "${ngan(s.tu)}" xuất hiện ${n} lần, cần ${so} — không tệp nào bị ghi`), { code: 'VA-1.khong-khop' });
    t.moi = t.moi.split(s.tu).join(s.thanh);
    t.sua.push({ thanh: s.thanh, so });
  });
  return tep;
}

function chay(argv) {
  const file = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--goc');
  const gi = argv.indexOf('--goc');
  const goc = gi >= 0 ? argv[gi + 1] : process.cwd();
  if (!file) {
    console.error('va-tep: thiếu tệp danh sách sửa — node tools/va-tep.mjs <danh-sach.json> [--thu] [--goc <dir>]');
    return 2;
  }
  let tep;
  try {
    tep = tinhVa(JSON.parse(readFileSync(file, 'utf8')), goc);
  } catch (e) {
    console.error(`va-tep: ${e.code ?? 'VA-2.rong'} ${e.message}`);
    return 1;
  }
  for (const [p, t] of tep) {
    const rel = path.relative(goc, p).replaceAll('\\', '/');
    if (argv.includes('--thu')) { console.log(`va-tep: (thử) ${rel} — ${t.sua.length} lần sửa khớp`); continue; }
    writeFileSync(p, t.moi);
    const doc = readFileSync(p, 'utf8');
    const thieu = t.sua.find((x) => dem(doc, x.thanh) < x.so);
    if (doc !== t.moi || thieu) {
      console.error(`va-tep: VA-3.sau-ghi ${rel}: đọc lại không đúng nội dung đã tính${thieu ? ` (thiếu "${ngan(thieu.thanh)}")` : ''}`);
      return 1;
    }
    console.log(`va-tep: ${rel} — ${t.sua.length} lần sửa`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = chay(process.argv.slice(2));
