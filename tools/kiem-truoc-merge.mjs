#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — cổng trước merge chung cho mọi lane: một lệnh chạy mọi máy kiểm công cụ (không chạy bộ test CSDL).
//   Thay chuỗi `&&` trong `test:chuoi`: chuỗi cũ chỉ nhìn mã thoát, nên một máy kiểm in "KHÔNG ĐẠT" mà thoát 0 vẫn lọt (L-265, #1128).
//   Một máy kiểm KHÔNG ĐẠT khi: mã thoát ≠ 0, HOẶC đầu ra có "KHÔNG ĐẠT" / "BỊ CHẶN", HOẶC có "FAIL" mà không phải "0 FAIL".
//
//   pnpm run kiem:truoc-merge                         mọi máy kiểm (cần dist: chạy `pnpm run build` trước)
//   node tools/kiem-truoc-merge.mjs --nhom truoc      chỉ nhóm không cần dist (test:chuoi chạy trước build)
//   node tools/kiem-truoc-merge.mjs --nhom sau        chỉ nhóm cần dist (test:chuoi chạy sau build)
//   node tools/kiem-truoc-merge.mjs --strict          máy kiểm bị SKIP (thiếu bizcity-platform) cũng tính KHÔNG ĐẠT
//   node tools/kiem-truoc-merge.mjs --base <ref>      gốc so sánh của kiem-lean-code --changed (mặc định merge-base của HEAD với origin/main)
//   node tools/kiem-truoc-merge.mjs --danh-sach <json>   thay danh sách (chỉ để test): [{ ten, tep, doi?, nhom?, muc?, canNen? }]
//
//   Mức: "chan" = chặn merge · "bao" = chạy và in kết quả, không chặn (chủ / điều phối chưa cho chặn — ghi lý do ở cột ghiChu).
//   Máy kiểm cần CSDL (canCsdl) chạy khi có TEST_DATABASE_URL; không có ⇒ SKIP kèm lý do; máy kiểm thoát 3 (còn test bị bỏ qua) ⇒ SKIP (SKIP ≠ ĐẠT).
//   Máy kiểm cần bizcity-platform (canNen) chạy khi có BIZCITY_PLATFORM_DIR hoặc ../bizcity-platform; không có ⇒ SKIP (SKIP ≠ ĐẠT).
//   Thoát: 0 ĐẠT · 1 KHÔNG ĐẠT · 2 tham số sai.
//
//   kiem-lean-code cần bộ phân tích ở tools/lean-code (ngoài workspace, ADR-0002).
//   [2026-12-31 04:03 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CODE (a, OB-L0 duyệt) — thiếu `tools/lean-code/node_modules` ⇒ cổng tự `npm ci` theo lockfile đã ghim (không thêm phụ thuộc), rồi chạy;
//   trước đây mọi worktree mới đều SKIP và nợ tăng 3 tuần không ai thấy (L-322). Cài hỏng ⇒ SKIP kèm lý do, không bao giờ ĐẠT. Mức vẫn "bao".
//   Dòng cuối luôn in: `FAIL chặn <n> · SKIP <n> · PASS <n>` (+ số máy kiểm mức báo hỏng).
//   Không có trong cổng (cần tham số / CSDL / chậm, chỉ báo cáo): kiem-ke-thua, kiem-ban-phat-hanh, kiem-repo-khach chạy tay (cần app / bản phát hành;
//   trong cổng nó chạy qua bien-nhan-tai-dung --check cho templates/* + examples/*, LEAN-07),
//   kiem-lean, kiem-luoc-do (cần CSDL), kiem-uif-ung-dung --app (cần app), kiem-thu-vien (chỉ báo cáo, ~17 s).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = (f) => path.join(ROOT, 'tools', f);

/** Danh sách mặc định. Thứ tự in = thứ tự ở đây. */
export const DANH_SACH = [
  // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300) (2): có TEST_DATABASE_URL ⇒ chạy ob08-console + lf09 trên Postgres thật (hai server trong một tiến trình); chặn.
  //   Không có ⇒ SKIP kèm lý do, không bao giờ ĐẠT. Đứng ĐẦU danh sách: chậm nhất (~20 s), chạy song song với các máy kiểm khác thay vì chạy sau cùng
  { ten: 'kiem-console-csdl', tep: T('kiem-console-csdl.mjs'), nhom: 'sau', canCsdl: true, ghiChu: 'chạy trên Postgres thử (TEST_DATABASE_URL); thiếu ⇒ SKIP' },
  // [2026-12-31 09:34 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-386 — toàn bộ test web-shell (~150 s, chạy song song với máy kiểm khác); #1329 làm i18n-shell đỏ mà cổng vẫn ĐẠT; chặn
  { ten: 'kiem-web-shell-test', tep: T('kiem-web-shell-test.mjs'), nhom: 'sau', canCsdl: true, ghiChu: 'toàn bộ packages/web-shell/test trên Postgres thử; thiếu TEST_DATABASE_URL ⇒ SKIP' },
  // [2027-01-01 06:10 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — test quick start của README (khớp lời in init, ghim đúng bản): ob09-r2-quickstart-readme đỏ trên main mà cổng ĐẠT vì cổng không chạy test nào của cli
  { ten: 'kiem-quickstart-test', tep: T('kiem-web-shell-test.mjs'), doi: ['--ten', 'kiem-quickstart-test', '--mau', 'packages/cli/test/{ob09-r2-quickstart-readme,l394-quickstart-pins}.test.mjs'], nhom: 'sau', canCsdl: true, ghiChu: 'README quick start: khối khớp lời in init + URL ghim đúng bản (L-394); thiếu TEST_DATABASE_URL ⇒ SKIP' },
  // [2027-01-01 10:46 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — test liên quan tới thay đổi (bizcity-test --select --impact), mức báo; đo thời gian trên vài PR rồi mới chặn
  { ten: 'kiem-test-lien-quan', tep: T('kiem-test-lien-quan.mjs'), doi: ['--base', '{base}'], nhom: 'sau', muc: 'bao', chuaChay: 3, inKhiBao: true, ghiChu: 'mức báo (L-424): chỉ lập kế hoạch, không chạy test (bộ chọn còn quá rộng)' }, // [2027-01-02 05:08 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — chỉ kế hoạch, không cần CSDL
  { ten: 'kiem-mau-ghim --self-test', tep: T('kiem-mau-ghim.mjs'), doi: ['--self-test'] },
  { ten: 'kiem-mau-ghim --check', tep: T('kiem-mau-ghim.mjs'), doi: ['--check'] },
  { ten: 'kiem-khung', tep: T('kiem-khung.mjs') },
  { ten: 'kiem-tien --check', tep: T('kiem-tien.mjs'), doi: ['--check'] },
  { ten: 'kiem-dem --check', tep: T('kiem-dem.mjs'), doi: ['--check'] },
  { ten: 'kiem-dau', tep: T('kiem-dau.mjs') },
  // [2026-12-31 07:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-385 — thứ tự `build` gốc theo phụ thuộc workspace (#1350: server dựng trước catalog ⇒ cây sạch gãy); chặn, vài ms
  { ten: 'kiem-thu-tu-build --self-test', tep: T('kiem-thu-tu-build.mjs'), doi: ['--self-test'] },
  { ten: 'kiem-thu-tu-build', tep: T('kiem-thu-tu-build.mjs') },
  // [2026-12-31 08:57 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 — a migration the PR adds is numbered above the newest of its folder on the merge-base; chặn
  { ten: 'kiem-so-migration --self-test', tep: T('kiem-so-migration.mjs'), doi: ['--self-test'] },
  { ten: 'kiem-so-migration', tep: T('kiem-so-migration.mjs'), doi: ['--base', '{base}'] },
  // [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-299 — dấu xung đột merge (`<<<<<<<` / `>>>>>>>` / `|||||||` đầu dòng) trong tệp chữ được git theo dõi; chặn.
  //   #1245: một lần merge main để sót dấu trong CHANGELOG.md, đã commit + push mà cổng vẫn ĐẠT
  { ten: 'kiem-dau-xung-dot', tep: T('kiem-dau-xung-dot.mjs') },
  // [2026-12-31 04:02 AM Johnny Chu - Chu Hoàng Anh] OB-L3 OLD-NAME — chữ người dùng thấy (CLI, khuôn app, gợi ý lỗi, console) không còn tên cũ open-silk; định danh ổn định được phép; chặn
  { ten: 'kiem-ten-cu --self-test', tep: T('kiem-ten-cu.mjs'), doi: ['--self-test'] },
  { ten: 'kiem-ten-cu', tep: T('kiem-ten-cu.mjs') },
  { ten: 'kiem-lien-ket', tep: T('kiem-lien-ket.mjs') },
  { ten: 'kiem-bao-mat --check', tep: T('kiem-bao-mat.mjs'), doi: ['--check'] },
  { ten: 'kiem-ranh-gioi --check', tep: T('kiem-ranh-gioi.mjs'), doi: ['--check'] },
  { ten: 'kiem-ranh-gioi --strict', tep: T('kiem-ranh-gioi.mjs'), doi: ['--strict'] },
  { ten: 'kiem-loi-da-gap --check', tep: T('kiem-loi-da-gap.mjs'), doi: ['--check'] },
  { ten: 'kiem-man --check', tep: T('kiem-man.mjs'), doi: ['--check'] },
  { ten: 'kiem-lint --in-test', tep: T('kiem-lint.mjs'), doi: ['--in-test'] },
  { ten: 'scoreboard --check', tep: T('scoreboard.mjs'), doi: ['--check'] },
  { ten: 'scoreboard-dx --check', tep: T('scoreboard-dx.mjs'), doi: ['--check'] },
  { ten: 'backend-maturity --check', tep: T('backend-maturity.mjs'), doi: ['--check'] },
  { ten: 'kiem-uif-ung-dung --self-test', tep: T('kiem-uif-ung-dung.mjs'), doi: ['--self-test'] },
  // [2026-12-29 11:56 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — biên nhận dùng lại lõi của mọi app trong repo (kiem-repo-khach ① ② ③ ④ trên nguồn packages/); chặn
  { ten: 'bien-nhan-tai-dung --check', tep: T('bien-nhan-tai-dung.mjs'), doi: ['--check'] },
  // [2026-12-30 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — khuôn trong repo (templates/*, examples/*) khớp digest ghi trong manifest (TPL-4); chặn. #1193 đổi
  //   minimal-app + personal-assets mà không chạy `digest --write`: khuon-mau.test.mjs bắt được nhưng chỉ chạy trong bộ test đầy đủ, cổng không có máy kiểm này (~2 s)
  // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300) (1): mảng actions của createServer chỉ trải hằng, không gọi factory `*Actions(` (#1244 làm main đỏ); không cần CSDL; chặn
  { ten: 'kiem-action-mot-lan --self-test', tep: T('kiem-action-mot-lan.mjs'), doi: ['--self-test'] },
  { ten: 'kiem-action-mot-lan', tep: T('kiem-action-mot-lan.mjs') },
  { ten: 'opensilk-template list', tep: T('opensilk-template.mjs'), doi: ['list'] },
  // [2026-12-31 04:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-341 — luật 'không vendor lõi' của AT-01 trên khuôn tarball-app (vài ms; AT-01 cần tarball nên ở ngoài cổng); chặn
  { ten: 'kiem-khuon-tro-loi', tep: T('kiem-khuon-tro-loi.mjs') },
  { ten: 'kiem-chu-thanh-phan --strict', tep: T('kiem-chu-thanh-phan.mjs'), doi: ['--strict'], muc: 'bao', ghiChu: 'chủ chưa cho chặn (ADR-0025 Q-0025-2)' },
  // [2026-12-29 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — kiem-i18n CHẶN (OB-L0, sau #1146 trả 2 phát hiện); thiếu bộ kiểm ⇒ SKIP, không bao giờ ĐẠT
  { ten: 'kiem-i18n --check', tep: T('kiem-i18n.mjs'), doi: ['--check'], canNen: true, ghiChu: 'cần bộ kiểm của bizcity-platform: BIZCITY_PLATFORM_DIR=<bản sao bizcity-platform main>' },
  { ten: 'kiem-lean-code --check', tep: T('kiem-lean-code.mjs'), doi: ['--check'], canNen: true, muc: 'bao', caiNpm: path.join(ROOT, 'tools', 'lean-code'), ghiChu: 'mức báo: nợ cũ toàn repo; cổng tự npm ci tools/lean-code khi thiếu' },
  // [2026-12-31 03:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED (chủ duyệt 2026-12-31) — chỉ tệp PR đụng (so với gốc = merge-base với origin/main): nợ mới / nợ tăng ⇒ CHẶN.
  //   Nợ đã có trong tệp đụng tới mà sổ chưa ghi cũng tính: lane đụng tệp nào trả nợ tệp đó (tools/lean-code/README.md). Quét đủ (--check) ở trên vẫn mức báo.
  { ten: 'kiem-lean-code --changed', tep: T('kiem-lean-code.mjs'), doi: ['--changed', '{base}'], canNen: true, caiNpm: path.join(ROOT, 'tools', 'lean-code'), ghiChu: 'chặn: nợ mới / tăng so với bản ở gốc trong tệp PR đụng; nợ cũ như ở gốc không chặn, trả dần (tools/lean-code/README.md)' }, // [2026-12-31 06:24 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-VS-BASE
  // Cần dist (sau `pnpm run build`).
  { ten: 'kiem-css --check', tep: T('kiem-css.mjs'), doi: ['--check'], nhom: 'sau' },
  { ten: 'kiem-uif', tep: T('kiem-uif.mjs'), nhom: 'sau' },
  // [2026-12-31 07:48 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — migration module / ví dụ / khuôn không đổi vai (cùng hàm của runModuleMigrations, đọc dist); chặn
  { ten: 'kiem-module-doi-vai --self-test', tep: T('kiem-module-doi-vai.mjs'), doi: ['--self-test'], nhom: 'sau' },
  { ten: 'kiem-module-doi-vai', tep: T('kiem-module-doi-vai.mjs'), nhom: 'sau' },
  // [2026-12-31 08:26 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B1 — mã tra cứu của web-shell (bản sao, vì web-shell không phụ thuộc @bizcity/contracts) khớp contracts: bảng = bản sinh lại, hàm cho cùng kết quả; chặn
  { ten: 'kiem-ma-tra-cuu --self-test', tep: T('kiem-ma-tra-cuu.mjs'), doi: ['--self-test'], nhom: 'sau' },
  { ten: 'kiem-ma-tra-cuu', tep: T('kiem-ma-tra-cuu.mjs'), nhom: 'sau' },
  { ten: 'kiem-mo-hinh', tep: T('kiem-mo-hinh.mjs'), nhom: 'sau' },
  { ten: 'api-surface --check', tep: T('api-surface.mjs'), doi: ['--check'], nhom: 'sau' },
  { ten: 'be-mat --check', tep: T('be-mat.mjs'), doi: ['--check'], nhom: 'sau' },
];

/** Đọc đầu ra: trả lý do KHÔNG ĐẠT, hoặc null. "0 FAIL" (đếm) không phải lỗi; "1 FAIL", "10 FAIL", "FAIL ..." là lỗi. */
export function lyDoTrongChu(chu) {
  if (/KHÔNG ĐẠT/.test(chu)) return 'in "KHÔNG ĐẠT"';
  if (/BỊ CHẶN/.test(chu)) return 'in "BỊ CHẶN"';
  if (/(?<!\b0\s)\bFAIL\b/.test(chu)) return 'in "FAIL"';
  return null;
}

// [2026-12-31 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-389 — dist của chuỗi build: kiểm TRƯỚC (thiếu / cũ hơn nguồn ⇒ dừng, không chạy gì) và SAU (mất / đổi trong lúc chạy ⇒ FAIL).
//   Cổng từng ĐẠT 42 trên bản build dở (server / testing / web-shell không có dist), và một lần đỏ chỉ vì lần build thứ hai cùng worktree xoá module-sdk/dist giữa chừng.
/** Thư mục gói theo thứ tự `pnpm --filter <tên> run build` của script build gốc (gói không tìm thấy ⇒ null). */
export function goiChuoiBuild(root) {
  const goc = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ten = [...String(goc.scripts?.build ?? '').matchAll(/pnpm\s+(?:-r\s+)?--filter\s+(\S+)\s+(?:run\s+)?build\b/g)].map((m) => m[1]);
  const pk = path.join(root, 'packages'); const theoTen = new Map();
  for (const d of existsSync(pk) ? readdirSync(pk) : []) { const f = path.join(pk, d, 'package.json'); if (existsSync(f)) theoTen.set(JSON.parse(readFileSync(f, 'utf8')).name, `packages/${d}`); }
  return ten.map((t) => ({ ten: t, thuMuc: theoTen.get(t) ?? null }));
}
/** Số tệp + mtime mới nhất dưới dir (đệ quy); không có ⇒ null. */
function moiNhat(dir) {
  if (!existsSync(dir)) return null;
  let so = 0, mt = 0;
  const di = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) di(p); else { so++; mt = Math.max(mt, statSync(p).mtimeMs); } } };
  di(dir);
  return { so, mt };
}
/** Dấu vết dist của mỗi gói trong chuỗi build. */
export function dauVetDist(root) {
  return goiChuoiBuild(root).map((g) => (g.thuMuc ? { ...g, dist: moiNhat(path.join(root, g.thuMuc, 'dist')), src: moiNhat(path.join(root, g.thuMuc, 'src')) } : { ...g, dist: null, src: null }));
}
/** Vấn đề trước khi chạy: gói không thấy, thiếu dist, dist cũ hơn nguồn. Thuần. */
export function loiDistTruoc(vet) {
  return vet.flatMap((g) => !g.thuMuc ? [`${g.ten}: không thấy gói trong packages/`]
    : !g.dist?.so ? [`${g.thuMuc}: thiếu dist — chạy pnpm run build (kiểm mã thoát)`]
    : g.src && g.src.mt > g.dist.mt ? [`${g.thuMuc}: dist cũ hơn nguồn — build lại sau khi merge / sửa`] : []);
}
/** Vấn đề sau khi chạy: dist mất hoặc đổi (số tệp / mtime) so với lúc bắt đầu. Thuần. */
export function loiDistSau(truoc, sau) {
  return truoc.flatMap((g, i) => { const a = g.dist, b = sau[i]?.dist; return a && (!b || a.so !== b.so || a.mt !== b.mt) ? [`${g.thuMuc}: dist đổi trong lúc chạy (${b ? `${a.so} → ${b.so} tệp` : 'bị xoá'}) — có lần build khác cùng worktree? kết quả không dùng được`] : []; });
}

const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const co = (k) => process.argv.includes(k);

// [2026-12-31 04:03 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CODE (a, OB-L0 duyệt)
/**
 * `dir` có package-lock.json mà chưa có node_modules ⇒ `npm ci` theo lockfile (một lần mỗi thư mục, kể cả khi chạy song song).
 * @returns {Promise<string|null>} null = sẵn sàng (đã có hoặc vừa cài); chuỗi = lý do cài hỏng (máy kiểm ⇒ SKIP, không ĐẠT)
 */
const daCai = new Map();
export function caiNeuThieu(dir) {
  if (!daCai.has(dir)) daCai.set(dir, Promise.resolve().then(() => caiMotLan(dir)));
  return daCai.get(dir);
}
function caiMotLan(dir) {
  if (existsSync(path.join(dir, 'node_modules'))) return null;
  if (!existsSync(path.join(dir, 'package-lock.json'))) return `thiếu ${path.basename(dir)}/package-lock.json — không cài`;
  console.log(`kiem-truoc-merge: cài bộ phân tích theo lockfile: npm ci --prefix ${path.relative(ROOT, dir) || dir}`);
  const r = spawnSync(`npm ci --no-audit --no-fund --prefix "${dir}"`, { shell: true, encoding: 'utf8', timeout: 600_000 });
  if (r.status === 0 && existsSync(path.join(dir, 'node_modules'))) return null;
  const duoi = `${r.stderr ?? ''}${r.stdout ?? ''}`.trim().split(/\r?\n/).filter(Boolean).pop() ?? String(r.error ?? '');
  return `npm ci hỏng (thoát ${r.status}): ${duoi.slice(0, 160)}`;
}

// [2026-12-31 03:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED — gốc so sánh của máy kiểm có đối số `{base}`
/**
 * Gốc so sánh: `base` (ref bất kỳ) đã phân giải, hoặc merge-base của HEAD với origin/main (thiếu ⇒ main).
 * @returns {string|null} sha, hoặc null khi không xác định được (máy kiểm ⇒ SKIP, không ĐẠT)
 */
export function gocSoSanh(cwd, base) {
  const git = (...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() || null : null; };
  if (base) return git('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  for (const ref of ['origin/main', 'main']) { const sha = git('merge-base', 'HEAD', ref); if (sha) return sha; }
  return null;
}

function chay(muc, env, goc) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [muc.tep, ...(muc.doi ?? []).map((d) => (d === '{base}' ? goc : d))], { cwd: ROOT, env });
    let chu = '';
    p.stdout.on('data', (d) => { chu += d; });
    p.stderr.on('data', (d) => { chu += d; });
    p.on('error', (e) => resolve({ ma: -1, chu: String(e), ms: Date.now() - t0 }));
    p.on('close', (ma) => resolve({ ma: ma ?? -1, chu, ms: Date.now() - t0 }));
  });
}

async function main() {
  const nhom = arg('--nhom') ?? 'tat-ca';
  if (!['truoc', 'sau', 'tat-ca'].includes(nhom)) { console.error(`kiem-truoc-merge: --nhom ${nhom} không hợp lệ (truoc | sau | tat-ca)`); process.exit(2); }
  let ds = DANH_SACH;
  const dsTep = arg('--danh-sach');
  if (dsTep) {
    const goc = path.dirname(path.resolve(dsTep));
    ds = JSON.parse(readFileSync(dsTep, 'utf8')).map((m) => ({ ...m, tep: path.resolve(goc, m.tep), ...(m.caiNpm ? { caiNpm: path.resolve(goc, m.caiNpm) } : {}) }));
  }
  ds = ds.filter((m) => nhom === 'tat-ca' || (m.nhom ?? 'truoc') === nhom);
  const nen = process.env.BIZCITY_PLATFORM_DIR ?? path.join(ROOT, '..', 'bizcity-platform');
  const coNen = existsSync(nen);
  const env = { ...process.env };
  const goc = gocSoSanh(ROOT, arg('--base')); // [2026-12-31 03:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED
  // [2026-12-31 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-389 — danh sách thật (hoặc --goc-dist) và có máy kiểm cần dist ⇒ kiểm dist trước khi chạy
  const gocDist = arg('--goc-dist') ? path.resolve(arg('--goc-dist')) : (dsTep ? null : ROOT);
  const vetTruoc = gocDist && ds.some((m) => m.nhom === 'sau') ? dauVetDist(gocDist) : null;
  if (vetTruoc) {
    const loi = loiDistTruoc(vetTruoc);
    if (loi.length) { for (const l of loi) console.log(`✗ dist  ${l}`); console.log(`kiem-truoc-merge (${nhom}): FAIL chặn ${loi.length} · SKIP 0 · PASS 0 · báo hỏng 0 — KHÔNG ĐẠT (chưa chạy máy kiểm nào: bản build chưa đủ)`); process.exit(1); }
    console.log(`✓ dist: ${vetTruoc.length} gói của chuỗi build có dist mới hơn nguồn`);
  }

  const kq = new Array(ds.length);
  let i = 0;
  const lam = async () => {
    while (i < ds.length) {
      const k = i++;
      const m = ds[k];
      if (m.canCsdl && !process.env.TEST_DATABASE_URL) { kq[k] = { m, trang: 'SKIP', lyDo: 'không có TEST_DATABASE_URL — chưa chạy test CSDL' }; continue; }
      if (m.canNen && !coNen) { kq[k] = { m, trang: 'SKIP', lyDo: 'không thấy bizcity-platform (BIZCITY_PLATFORM_DIR)' }; continue; }
      const caiHong = m.caiNpm ? await caiNeuThieu(m.caiNpm) : null; // [2026-12-31 04:03 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CODE (a, OB-L0 duyệt)
      if (caiHong) { kq[k] = { m, trang: 'SKIP', lyDo: caiHong }; continue; }
      // [2026-12-31 03:11 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED — cần gốc mà không xác định được ⇒ SKIP (không ĐẠT)
      if ((m.doi ?? []).includes('{base}') && !goc) { kq[k] = { m, trang: 'SKIP', lyDo: `không xác định được gốc so sánh (${arg('--base') ?? 'merge-base với origin/main'})` }; continue; }
      const r = await chay(m, env, goc);
      // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (OB-L0 chốt (b)) — mã thoát "chưa chạy" của máy kiểm (chuaChay) ⇒ CHƯA CHẠY: ô báo khi muc 'bao', chặn khi 'chan'; không phải SKIP
      if (m.chuaChay !== undefined && r.ma === m.chuaChay) { kq[k] = { m, r, trang: 'CHƯA CHẠY', lyDo: r.chu.trim().split(/\r?\n/).pop().replace(/^[^:]+:\s*/, '').slice(0, 240) }; continue; }
      // Máy kiểm của bizcity-platform thoát 2 = không thấy bộ kiểm (bản sao cũ / thiếu công cụ) ⇒ chưa đo, SKIP (≠ ĐẠT).
      if (m.canCsdl && r.ma === 3) { kq[k] = { m, r, trang: 'SKIP', lyDo: r.chu.trim().split(/\r?\n/).pop().slice(0, 200) }; continue; }
      if (m.canNen && r.ma === 2) { kq[k] = { m, r, trang: 'SKIP', lyDo: 'thoát 2: bizcity-platform thiếu bộ kiểm' }; continue; }
      // [2026-12-29 03:35 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — bộ phân tích chưa cài (vd `depcruise: missing`) ⇒ chưa đo: SKIP, không ĐẠT, không KHÔNG ĐẠT.
      if (m.canNen && /: missing\b/.test(r.chu)) { kq[k] = { m, r, trang: 'SKIP', lyDo: 'bộ phân tích chưa cài — (cd tools/lean-code && npm ci)' }; continue; }
      const lyDo = r.ma !== 0 ? `thoát ${r.ma}` : lyDoTrongChu(r.chu);
      kq[k] = { m, r, trang: lyDo ? 'KHÔNG ĐẠT' : 'ĐẠT', lyDo };
    }
  };
  const songSong = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
  await Promise.all(Array.from({ length: songSong }, lam));

  let hong = 0, bo = 0, bao = 0, dat = 0;
  // [2026-12-31 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-389 — dist mất / đổi trong lúc chạy ⇒ FAIL chặn (kết quả đo trên cây khác)
  if (vetTruoc) for (const l of loiDistSau(vetTruoc, dauVetDist(gocDist))) { console.log(`✗ dist  ${l}`); hong++; }
  for (const { m, r, trang, lyDo } of kq) {
    const chan = (m.muc ?? 'chan') === 'chan';
    const nhan = (trang === 'KHÔNG ĐẠT' || trang === 'CHƯA CHẠY') && !chan ? `${trang} (báo, không chặn)` : trang;
    console.log(`${trang === 'ĐẠT' ? '✓' : trang === 'SKIP' ? '·' : chan ? '✗' : '!'} ${m.ten.padEnd(32)} ${nhan}${r ? ` · ${r.ms} ms` : ''}${lyDo ? ` · ${lyDo}` : ''}${m.ghiChu && trang !== 'ĐẠT' ? ` · ${m.ghiChu}` : ''}`);
    if ((trang === 'KHÔNG ĐẠT' || trang === 'CHƯA CHẠY') && chan) {
      hong++;
      const duoi = r.chu.trim().split(/\r?\n/).slice(-8).map((l) => `    ${l.slice(0, 240)}`).join('\n');
      if (duoi) console.log(duoi);
      if ((m.nhom ?? 'truoc') === 'sau' && /dist/.test(r.chu)) console.log('    Cách sửa: chạy `pnpm run build` trước nhóm cần dist.');
    } else if (trang === 'KHÔNG ĐẠT' || trang === 'CHƯA CHẠY') {
      bao++;
      // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — inKhiBao: máy kiểm mức báo in phần cuối (vd tên tệp test hỏng) như mục chặn
      if (m.inKhiBao && trang === 'KHÔNG ĐẠT') { const duoi = r.chu.trim().split(/\r?\n/).slice(-8).map((l) => `    ${l.slice(0, 240)}`).join('\n'); if (duoi) console.log(duoi); }
    }
    else if (trang === 'SKIP') { bo++; if (co('--strict')) hong++; }
    else dat++;
  }
  const ketLuan = hong ? 'KHÔNG ĐẠT' : 'ĐẠT';
  // [2026-12-29 03:35 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — dòng đếm cuối theo OB-L0: FAIL chặn · SKIP · PASS (SKIP không bao giờ cộng vào PASS).
  console.log(`kiem-truoc-merge (${nhom}): FAIL chặn ${hong} · SKIP ${bo} · PASS ${dat} · báo hỏng ${bao} — ${ketLuan}`);
  process.exit(hong ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
