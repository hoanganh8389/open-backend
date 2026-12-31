#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer platform
// [2026-12-31 08:26 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B1 / B5 — web-shell không phụ thuộc @bizcity/contracts (gói hợp đồng cần zod lúc chạy; app không bundler
//   phải thêm import map). Nên web-shell giữ bản sao gọn của mã tra cứu: bảng mã sinh từ danh mục lỗi + hàm đọc mã / Chép / Báo lỗi. Máy kiểm này giữ bản sao KHỚP:
//   ① bảng `packages/web-shell/src/ma-tra-cuu-map.ts` = sinh lại từ `packages/contracts/dist/errors.js` (ERROR_CATALOG, ERROR_STEPS);
//   ② hàm của `packages/web-shell/dist/ma-tra-cuu-model.js` cho ĐÚNG kết quả như `packages/contracts/dist/ma-tra-cuu.js` trên mọi mã danh mục × nhiều HTTP status
//      và trên bản ghi sinh ngẫu nhiên (hạt cố định): loaiLoi, docMaTuPhanHoi, noiDungChep, noiDungBaoLoi, tomTatMa, lamSachDuongDan.
//   node tools/kiem-ma-tra-cuu.mjs             kiểm ① + ② (cần `pnpm run build`)
//   node tools/kiem-ma-tra-cuu.mjs --write     sinh lại bảng ① (sau khi đổi danh mục lỗi của contracts)
//   node tools/kiem-ma-tra-cuu.mjs --self-test bảng lệch / hàm lệch phải bị bắt
//   Thoát: 0 ĐẠT · 1 KHÔNG ĐẠT · 2 thiếu dist.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP = path.join(ROOT, 'packages', 'web-shell', 'src', 'ma-tra-cuu-map.ts');
const C_ERR = path.join(ROOT, 'packages', 'contracts', 'dist', 'errors.js');
const C_MTC = path.join(ROOT, 'packages', 'contracts', 'dist', 'ma-tra-cuu.js');
const W_MTC = path.join(ROOT, 'packages', 'web-shell', 'dist', 'ma-tra-cuu-model.js');

/** Nội dung bảng mã của web-shell sinh từ danh mục lỗi của contracts. */
export function sinhBang(catalog, steps) {
  const rows = Object.keys(catalog).sort().map((code) => {
    const s = catalog[code];
    const kt = s.category === 'server' || s.category === 'platform';
    return `  ${code}: { kt: ${kt}, cau: ${JSON.stringify(s.message)} },`;
  });
  return [
    '// @bizcity-layer U web-shell',
    '// SINH TỰ ĐỘNG — không sửa tay. Nguồn: @bizcity/contracts ERROR_CATALOG + ERROR_STEPS. Sinh lại: node tools/kiem-ma-tra-cuu.mjs --write',
    '// (S006-I6-MTC: web-shell không phụ thuộc @bizcity/contracts; cổng kiem:truoc-merge chạy tools/kiem-ma-tra-cuu.mjs để bảng và hàm không lệch.)',
    '/**',
    ' * Per error code of the core catalog: whether it is a technical error (`kt`, category server / platform) and its default message.',
    ' * @bizcity-role CTR TRS',
    ' */',
    'export const MA_LOI: Readonly<Record<string, { kt: boolean; cau: string }>> = {',
    ...rows,
    '};',
    '/**',
    ' * Steps of the posting path an error can name (`details.context.step`).',
    ' * @bizcity-role CTR TRS',
    ' */',
    `export const BUOC_LOI: readonly string[] = ${JSON.stringify([...steps])};`,
    '',
  ].join('\n');
}

/** Bộ sinh số giả ngẫu nhiên có hạt (mulberry32) để lần chạy nào cũng cùng ca. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Ca thử cho docMaTuPhanHoi: mã danh mục / mã lạ / sai khuôn, status, đường dẫn bẩn, traceId đúng / sai, reason, step, remedy đúng / sai khuôn. */
export function caNgauNhien(codes, steps, n = 400, seed = 7) {
  const r = rng(seed), pick = (xs) => xs[Math.floor(r() * xs.length)];
  const statuses = [0, 200, 400, 401, 403, 404, 409, 418, 422, 429, 500, 501, 502, 503, 504];
  const paths = ['/api/v1/x', '/api/v1/documents/HD-001/post?a=1#h', '/', '', '/api/v1/khach/Nguyễn Văn/ghi', '/a/b-c/123/d'];
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const err = r() < 0.1 ? null : {
      code: pick([...codes, 'LA_LAM', 'sai khuon', undefined]),
      requestId: pick(['req-1a2b3c', 'x'.repeat(130), 'có dấu', undefined]),
      traceId: pick(['0AF7651916CD43DD8448EB211C80319C', '0af7651916cd43dd8448eb211c80319c', 'ngan', undefined]),
      details: r() < 0.2 ? 'chuỗi' : {
        reason: pick(['PERIOD_CLOSED', 'chu thuong', undefined]),
        context: { step: pick([...steps, 'buoc-la', undefined]) },
        remedy: pick([undefined, { steps: [{ text: 'Mở kỳ' }], owner: 'owner', verify: {} }, { steps: [], owner: 'x', verify: {} }, { steps: [{ text: 1 }], owner: 'x', verify: {} }]),
      },
    };
    out.push({ status: pick(statuses), method: pick(['get', 'POST', 'patch']), path: pick(paths), screen: pick(paths), error: err, headerRequestId: pick([null, 'req-header', 'có dấu']), now: new Date(Date.UTC(2026, 11, 31, 0, 0, i)) });
  }
  return out;
}

/** So hàm của web-shell với hàm của contracts. Trả danh sách lệch (tối đa vài dòng). */
export function soHam(C, W, catalog, steps) {
  const lech = [];
  const same = (ten, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b) && lech.length < 8) lech.push(`${ten}: contracts=${JSON.stringify(a)} web-shell=${JSON.stringify(b)}`); };
  const codes = Object.keys(catalog);
  for (const code of [...codes, 'LA_LAM']) {
    for (const status of [0, 400, 403, 409, 418, 429, 499, 500, 503, 599]) same(`loaiLoi(${code}, ${status})`, C.loaiLoi({ code, status }), W.loaiLoi({ code, status }));
  }
  for (const ca of caNgauNhien(codes, steps)) {
    const a = C.docMaTuPhanHoi(ca), b = W.docMaLoi(ca);
    same('docMaTuPhanHoi', a, b);
    same('noiDungChep', C.noiDungChep(a), W.noiDungChep(a));
    same('noiDungBaoLoi', C.noiDungBaoLoi(a), W.noiDungBaoLoi(a));
    same('noiDungBaoLoi(pb)', C.noiDungBaoLoi(a, { version: '1', kernel: '', standard: 's' }), W.noiDungBaoLoi(a, { version: '1', kernel: '', standard: 's' }));
    same('tomTatMa', C.tomTatMa(a), W.tomTatMa(a));
    same('lamSachDuongDan', C.lamSachDuongDan(ca.path), W.lamSachDuongDan(ca.path));
  }
  return lech;
}

async function napDist() {
  for (const f of [C_ERR, C_MTC, W_MTC]) if (!existsSync(f)) { console.error(`kiem-ma-tra-cuu: thiếu ${path.relative(ROOT, f)} — chạy \`pnpm run build\` trước`); process.exit(2); }
  const [E, C, W] = await Promise.all([C_ERR, C_MTC, W_MTC].map((f) => import(pathToFileURL(f).href)));
  return { E, C, W };
}

async function selfTest() {
  const { E, C, W } = await napDist();
  let hong = 0;
  const ok = (ten, cond) => { console.log(`${cond ? '✓' : '✗'} ${ten}`); if (!cond) hong += 1; };
  const bang = sinhBang(E.ERROR_CATALOG, E.ERROR_STEPS);
  const lechMa = { ...E.ERROR_CATALOG, MODULE_DISABLED: { ...E.ERROR_CATALOG.MODULE_DISABLED, category: 'auth' } };
  ok('bảng sinh lại khác khi danh mục đổi loại một mã', sinhBang(lechMa, E.ERROR_STEPS) !== bang);
  ok('bảng sinh lại khác khi danh mục đổi câu', sinhBang({ ...E.ERROR_CATALOG, NOT_FOUND: { ...E.ERROR_CATALOG.NOT_FOUND, message: 'khác' } }, E.ERROR_STEPS) !== bang);
  ok('hàm khớp trên dist hiện tại', soHam(C, W, E.ERROR_CATALOG, E.ERROR_STEPS).length === 0);
  ok('hàm lệch (loaiLoi theo status) bị bắt', soHam(C, { ...W, loaiLoi: (e) => (e.status >= 400 && e.status < 500 ? 'tu-choi' : 'ky-thuat') }, E.ERROR_CATALOG, E.ERROR_STEPS).length > 0);
  ok('hàm lệch (Chép thiếu dòng Bước) bị bắt', soHam(C, { ...W, noiDungChep: (e) => W.noiDungChep({ ...e, step: undefined }) }, E.ERROR_CATALOG, E.ERROR_STEPS).length > 0);
  console.log(hong ? `kiem-ma-tra-cuu --self-test: KHÔNG ĐẠT (${hong})` : 'kiem-ma-tra-cuu --self-test: ĐẠT');
  process.exit(hong ? 1 : 0);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) return selfTest();
  if (argv.includes('--write')) {
    if (!existsSync(C_ERR)) { console.error('kiem-ma-tra-cuu: thiếu packages/contracts/dist — chạy `pnpm --filter @bizcity/contracts run build`'); process.exit(2); }
    const E = await import(pathToFileURL(C_ERR).href);
    writeFileSync(MAP, sinhBang(E.ERROR_CATALOG, E.ERROR_STEPS));
    console.log(`kiem-ma-tra-cuu: đã sinh ${path.relative(ROOT, MAP)} (${Object.keys(E.ERROR_CATALOG).length} mã)`);
    return;
  }
  const { E, C, W } = await napDist();
  const loi = [];
  const coSan = existsSync(MAP) ? readFileSync(MAP, 'utf8').replace(/\r\n/g, '\n') : '';
  if (coSan !== sinhBang(E.ERROR_CATALOG, E.ERROR_STEPS)) loi.push(`${path.relative(ROOT, MAP)} khác bản sinh lại từ danh mục lỗi — chạy \`node tools/kiem-ma-tra-cuu.mjs --write\` rồi build lại`);
  loi.push(...soHam(C, W, E.ERROR_CATALOG, E.ERROR_STEPS));
  for (const l of loi) console.log(`✗ ${l}`);
  console.log(loi.length ? `kiem-ma-tra-cuu: KHÔNG ĐẠT — mã tra cứu của web-shell lệch @bizcity/contracts (${loi.length})` : `kiem-ma-tra-cuu: ĐẠT — bảng ${Object.keys(E.ERROR_CATALOG).length} mã khớp danh mục; hàm của web-shell khớp contracts trên ${Object.keys(E.ERROR_CATALOG).length + 1} mã × 10 status + 400 bản ghi`);
  process.exit(loi.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
