#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-08 09:10 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-30 (docs/uar/10-KIEN-TRUC.md §5) — `opensilk check extension`: repo khách (app / phần mở rộng
//   trên lõi hoặc trên một Distribution) chỉ THÊM thuộc tính / action / bảng của mình, không chép và không sửa lõi.
//   Dùng: node tools/kiem-repo-khach.mjs <repo> --loi <nguồn> [--loi <nguồn>…] [--json]   ⇒ thoát 0 = đạt, 1 = có lỗi (liệt kê), 2 = dùng sai.
//   <nguồn> = thư mục phát hành (mọi .tgz trong đó), một tệp .tgz, hoặc thư mục nguồn (bỏ node_modules / .git; chỉ tệp trong "files" của package.json ngoài cùng, như gói phát hành). Nhiều --loi = lõi + Distribution.
//   Kiểm:
//     ① băm: không tệp nào của repo trùng băm (sha256 sau khi bỏ BOM, CRLF → LF, bỏ khoảng trắng cuối tệp) với một tệp của lõi;
//        bỏ qua tệp giấy phép (LICENSE / COPYING / NOTICE) và tệp dưới MIN_BYTES byte (`{}`, `export {};`… trùng ngẫu nhiên, không phải bản chép);
//     ② SQL của repo không đổi đối tượng của lõi (bảng / hàm lấy từ migration lõi): ALTER / DROP / TRUNCATE / CREATE lại bảng, INSERT / UPDATE / DELETE,
//        CREATE INDEX / TRIGGER / POLICY / RULE trên bảng lõi, GRANT / REVOKE trên bảng lõi, CREATE OR REPLACE / DROP hàm lõi. Tham chiếu (REFERENCES, SELECT) được phép;
//     ③ module: khoá không trùng khoá dành cho lõi (CORE_KEYS) hay module của nguồn lõi; action khai trong manifest có tiền tố `<khoá>.`;
//        defineEntity chỉ cho thực thể của module trong repo — thực thể lõi chỉ được mở rộng (extendEntity).
//   Mẫu khởi đầu: gói CLI mang mẫu app mà `bizcity init` CHÉP vào repo mới (package/templates/app, OB01-R2). Đó là tệp của repo khách, không phải lõi:
//     không đưa vào ① ② ③ (một repo dựng bằng `bizcity init` phải đạt), đếm riêng ở stats.starterFiles. Mọi tệp khác của mọi gói vẫn là lõi.
//     [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — thêm ④.
//     ④ LEAN-07 (chủ duyệt 2026-12-29: B + R1 + S2) — dựng lại nền của lõi thay vì dùng lại, theo năm vùng; định nghĩa: docs/uar/10-KIEN-TRUC.md §5.1:
//        UAR = máy chủ HTTP / framework web riêng thay vì createServer của @bizcity/server hay runner; Entity = SQL ghi / đọc trực tiếp bảng của
//        defineEntity / defineCollection trong mã JS / TS; Action = route HTTP tự đăng ký ngoài defineAction / mountActions; View = bộ vẽ danh sách /
//        biểu mẫu riêng từ siêu dữ liệu thay vì defineScreen / ScreenRenderer; Trust = bảng audit / evidence / verification riêng hay định dạng biên nhận
//        riêng thay vì ctx.evidence / bizcity_verification_run@1. Bỏ qua tệp test (test/, tests/, e2e/, *.test.*, *.spec.*, *.e2e.*, tệp import vitest /
//        node:test / @playwright/test) và vendor/. Kết quả cả ở stats.reuse (đếm chỗ DÙNG LẠI theo vùng) — tools/bien-nhan-tai-dung.mjs ghi biên nhận.
//   Giới hạn: so băm là so NGUYÊN tệp (sau chuẩn hoá xuống dòng); chép rồi sửa vài dòng không bị bắt ở ①, nhưng ② / ③ vẫn bắt việc sửa lõi qua SQL / khoá.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, tgzEntries } from './ban-phat-hanh.mjs';

/** Khoá module dành cho lõi (action lõi `core.*`, danh mục chung `catalog.*`). */
export const CORE_KEYS = ['core', 'catalog', 'system', 'platform', 'server', 'bizcity'];
export const MIN_BYTES = 64;
const SKIP_DIRS = new Set(['node_modules', '.git']);
// [2026-12-29 12:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 AT-30 — tệp mẫu app trong gói CLI (scripts/bundle-template.mjs của CLI chép templates/tarball-app vào đây) — mẫu để chép, không phải lõi
const STARTER_TGZ_RE = /^bizcity-cli-.*\.tgz$/;
const STARTER_ENTRY_RE = /^package\/templates\/app\//;
/** Tệp của mẫu khởi đầu `bizcity init` trong gói CLI (không phải lõi). */
export const isStarterEntry = (tgzName, entryName) => STARTER_TGZ_RE.test(tgzName) && STARTER_ENTRY_RE.test(entryName);
const LICENSE_RE = /^(LICEN[CS]E|COPYING|NOTICE)(\.[A-Za-z0-9]+)?$/i;

function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else if (e.isFile()) out.push({ name: path.relative(base, p).split(path.sep).join('/'), body: readFileSync(p) });
  }
  return out;
}

/** Băm so sánh: tệp chữ (không có byte 0) bỏ BOM, CRLF → LF, bỏ khoảng trắng cuối; tệp nhị phân giữ nguyên. null = không so (giấy phép / quá nhỏ). */
export function contentHash(name, body) {
  if (LICENSE_RE.test(path.posix.basename(name))) return null;
  let b = body;
  if (!b.subarray(0, 8000).includes(0)) b = Buffer.from(b.toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\s+$/, ''), 'utf8');
  return b.length < MIN_BYTES ? null : sha256(b);
}

/** Tệp của một nguồn lõi: [{ where, name, body }]. */
export function sourceFiles(src) {
  const abs = path.resolve(src);
  if (!existsSync(abs)) throw new Error(`không có ${src}`);
  // [2026-12-29 12:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 AT-30 — đánh dấu tệp mẫu khởi đầu (starter) để checkCustomerRepo để riêng
  if (statSync(abs).isFile()) return tgzEntries(abs).map((e) => ({ where: `${path.basename(abs)}:${e.name}`, name: e.name, body: e.body, starter: isStarterEntry(path.basename(abs), e.name) }));
  const tgzs = readdirSync(abs).filter((f) => f.endsWith('.tgz')).sort();
  if (tgzs.length) return tgzs.flatMap((f) => tgzEntries(path.join(abs, f)).map((e) => ({ where: `${f}:${e.name}`, name: e.name, body: e.body, starter: isStarterEntry(f, e.name) })));
  // [2026-12-29 11:26 AM Johnny Chu - Chu Hoàng Anh] AT-30 (LEAN-07 prep) — cây mã: chỉ tệp gói phát hành mang ("files" của package.json gần nhất), như .tgz;
  //   trước đây duyệt cả test / fixtures ⇒ migration thử (server/test/fixtures/at31/…/0200_shop_ext.sql) thành "migration cuối của lõi" ⇒ báo sai thứ tự
  return walk(abs).filter((e) => shipped(abs, e.name)).map((e) => ({ where: `${path.basename(abs)}/${e.name}`, name: e.name, body: e.body }));
}

const ALWAYS_PACKED = /^(package\.json|README(\.[^/]*)?|LICEN[CS]E(\.[^/]*)?|CHANGELOG(\.[^/]*)?)$/i;
const filesCache = new Map();
/** Tệp `name` (tương đối `root`) có trong gói npm của package ngoài cùng chứa nó không: package.json có "files" ⇒ chỉ các mục đó (+ package.json, README, LICENSE); không có "files" ⇒ có. */
function shipped(root, name) {
  const parts = name.split('/');
  for (let i = 0; i < parts.length; i++) { // gói NGOÀI CÙNG quyết định (package.json lồng trong test/fixtures không tự thành gói phát hành)
    const dir = path.join(root, ...parts.slice(0, i));
    const pj = path.join(dir, 'package.json');
    if (!filesCache.has(pj)) {
      let f = null; // null = không có package.json, hoặc gốc workspace (không phải gói phát hành): xuống một cấp
      if (existsSync(pj)) {
        try { const j = JSON.parse(readFileSync(pj, 'utf8')); f = Array.isArray(j.files) ? j.files.map((x) => String(x).replace(/^\.\//, '').replace(/\/+$/, '')) : j.workspaces ? null : false; } catch { f = false; }
      }
      filesCache.set(pj, f);
    }
    const files = filesCache.get(pj);
    if (files === null) continue; // không có package.json (hoặc gốc workspace) ở đây: xuống một cấp
    if (files === false) return true;
    const rel = parts.slice(i).join('/');
    return ALWAYS_PACKED.test(rel) || files.some((f) => rel === f || rel.startsWith(`${f}/`));
  }
  return true;
}

const NAME = String.raw`((?:"?[A-Za-z_][\w$]*"?\.)?"?[A-Za-z_][\w$]*"?)`;
const ident = (n) => n.replace(/"/g, '').toLowerCase().replace(/^public\./, '');
const stripSql = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
const isMigration = (name) => /(^|\/)migrations\/[^/]+\.sql$/.test(name);

/** Bảng + hàm do migration lõi tạo. */
export function coreObjects(files) {
  const tables = new Set();
  const functions = new Set();
  for (const f of files) {
    if (!isMigration(f.name)) continue;
    const sql = stripSql(f.body.toString('utf8'));
    for (const m of sql.matchAll(new RegExp(String.raw`\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}`, 'gi'))) tables.add(ident(m[1]));
    for (const m of sql.matchAll(new RegExp(String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+${NAME}`, 'gi'))) functions.add(ident(m[1]));
  }
  return { tables, functions };
}

/** Câu SQL của repo đụng đối tượng lõi: [{ what, target }]. */
export function sqlTouchesCore(text, core) {
  const sql = stripSql(text);
  const hits = [];
  const scan = (re, what, set = core.tables) => { for (const m of sql.matchAll(new RegExp(re, 'gi'))) { const t = ident(m[m.length - 1]); if (set.has(t)) hits.push({ what: typeof what === 'function' ? what(m) : what, target: t }); } };
  scan(String.raw`\b(ALTER|DROP|TRUNCATE)\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${NAME}`, (m) => `${m[1].toUpperCase()} TABLE`);
  scan(String.raw`\bCREATE\s+(?:UNLOGGED\s+|TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}`, 'CREATE TABLE (trùng tên bảng lõi)');
  scan(String.raw`\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?${NAME}`, (m) => m[1].toUpperCase().replace(/\s+/g, ' '));
  scan(String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?(TRIGGER|POLICY|RULE)\s[^;]*?\bON\s+(?:TABLE\s+)?${NAME}`, (m) => `CREATE ${m[1].toUpperCase()}`);
  scan(String.raw`\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w$"]+\s+)?ON\s+(?:ONLY\s+)?${NAME}`, 'CREATE INDEX');
  scan(String.raw`\b(GRANT|REVOKE)\s[^;]*?\bON\s+(?:TABLE\s+)?${NAME}`, (m) => m[1].toUpperCase());
  scan(String.raw`\b(CREATE\s+OR\s+REPLACE\s+FUNCTION|DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?)\s*${NAME}`, (m) => (/^DROP/i.test(m[1]) ? 'DROP FUNCTION' : 'CREATE OR REPLACE FUNCTION'), core.functions);
  return hits;
}

// [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — ④ dựng lại nền của lõi, năm vùng (định nghĩa: docs/uar/10-KIEN-TRUC.md §5.1).
export const REUSE_AREAS = ['UAR', 'Entity', 'Action', 'View', 'Trust'];
const CODE_RE = /\.(m?[jt]sx?|cjs)$/;
const TEST_PATH_RE = /(^|\/)(test|tests|__tests__|e2e|vendor)\//;
const TEST_NAME_RE = /\.(test|spec|e2e)\.[^/]+$/;
const TEST_IMPORT_RE = /\bfrom\s+['"](vitest|node:test|@playwright\/test)['"]|\brequire\(\s*['"](vitest|node:test)['"]\)/;
/** Tệp test / vendor không phải mã chạy của app: ④ bỏ qua. */
export const isTestFile = (name, text) => TEST_PATH_RE.test(name) || TEST_NAME_RE.test(name) || (CODE_RE.test(name) && TEST_IMPORT_RE.test(text));

/** Mẫu theo vùng: [{ area, re, what, use }]. `re` chạy trên từng dòng (không cờ g). */
export const REUSE_PATTERNS = [
  { area: 'UAR', re: /\bfrom\s+['"](fastify|express|koa|hono|@hono\/node-server|restify|@nestjs\/core|@nestjs\/platform-[\w-]+)['"]|\brequire\(\s*['"](fastify|express|koa|hono|restify)['"]\s*\)|\bfromCore\(\s*['"](fastify|express|koa|hono)['"]\s*\)/, what: 'framework web riêng', use: 'createServer của @bizcity/server (hoặc runner)' },
  { area: 'UAR', re: /\bimport\s*\{[^}]*\bcreateServer\b[^}]*\}\s*from\s+['"](node:)?(http|https|http2)['"]|\b(http|https|http2)\.createServer\(/, what: 'máy chủ HTTP riêng (createServer của node)', use: 'createServer của @bizcity/server (hoặc runner)' },
  // [2026-12-29 03:20 PM Johnny Chu - Chu Hoàng Anh] LEAN-07b — quyết định (b) của chủ dự án 2026-12-29: route đăng ký trong `extend` của createServer là DÙNG lõi; chỉ route
  //   trên một instance TỰ DỰNG trong cùng tệp (Fastify() / express() / new Koa() / new Hono() / Router()) mới là dựng lại. `recv` = tên biến nhận route (nhóm 1 hoặc 3).
  { area: 'Action', handBuilt: true, re: /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|all|head|options)\(\s*['"`]\/|\b([A-Za-z_$][\w$]*)\.route\(\s*\{/, what: 'route HTTP trên máy chủ tự dựng', use: 'defineAction + mountActions, route ngoài action trong extend của createServer' },
  { area: 'Trust', re: /\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[\w."]*(audit|evidence|verification|activity_log|bien_nhan)/i, what: 'bảng audit / evidence riêng', use: 'ctx.evidence / logActivity của lõi' },
];
// [2026-12-29 03:20 PM Johnny Chu - Chu Hoàng Anh] LEAN-07b — tên biến giữ một máy chủ / router TỰ DỰNG trong tệp (không phải `app` của createServer truyền vào extend)
const HAND_BUILT_RE = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:new\s+)?(?:Fastify|fastify|express|Koa|koa|Hono|Router|restify\.createServer|express\.Router)\s*\(/g;
/** Tên biến giữ máy chủ HTTP / router tự dựng trong tệp. */
export const handBuiltServers = (text) => new Set([...text.matchAll(HAND_BUILT_RE)].map((m) => m[1]));
const VIEW_ELEMENT_RE = /<(table|form)\b|\b(?:h|createElement)\(\s*['"](table|form)['"]/;
const VIEW_META_RE = /\.fields\b[^;\n]{0,40}\.map\(|\bcolumns\b[^;\n]{0,40}\.map\(|entities\.meta\b|\/meta\/entities\b/;
const RECEIPT_FMT_RE = /['"]([a-z0-9_]+_(?:verification_run|evidence|audit|receipt))@(\d+)['"]/g;
/** Chỗ DÙNG LẠI theo vùng (đếm để ghi biên nhận). */
const REUSE_MARKERS = {
  UAR: /\bfrom\s+['"]@bizcity\/server['"]|\bcreateServer\(\s*\{|\bopensilk\s+(run|start)\b|\bfromCore\(\s*['"]@bizcity\/server/,
  Entity: /\b(defineEntity|defineCollection|extendEntity)\(/,
  Action: /\b(defineAction|mountActions)\(/,
  View: /\b(defineScreen|ScreenRenderer)\b|@bizcity\/web-shell/,
  Trust: /\bctx\.evidence\b|\blogActivity\(|bizcity_verification_run@1|\bevidence:\s*\{/,
};
const ENTITY_TABLE_RE = /\b(?:defineEntity|defineCollection)\(\s*\{[\s\S]{0,600}?\btable:\s*['"]([\w.]+)['"]/g;

/** Bảng do defineEntity / defineCollection khai (tên không schema). */
export function entityTables(files) {
  const out = new Set();
  for (const f of files) {
    if (!CODE_RE.test(f.name)) continue;
    const t = f.body.toString('utf8');
    if (!/define(Entity|Collection)\(/.test(t)) continue;
    for (const m of t.matchAll(ENTITY_TABLE_RE)) out.add(m[1].toLowerCase().replace(/^public\./, ''));
  }
  return out;
}

/**
 * ④ Dựng lại nền của lõi. Trả { findings: [{ area, file, line, what, use, text }], reused: { <vùng>: số tệp dùng lại } }.
 * @param {{ name: string, body: Buffer }[]} files tệp của repo
 * @param {{ name: string, body: Buffer }[]} core tệp lõi
 */
export function reuseCheck(files, core) {
  const findings = [];
  const reused = Object.fromEntries(REUSE_AREAS.map((a) => [a, 0]));
  const tables = new Set([...entityTables(files), ...entityTables(core)]);
  const coreFormats = new Set();
  for (const f of core) if (CODE_RE.test(f.name)) for (const m of f.body.toString('utf8').matchAll(RECEIPT_FMT_RE)) coreFormats.add(`${m[1]}@${m[2]}`);
  const tableAlt = [...tables].map((t) => t.replace(/[.]/g, '\\.')).join('|');
  const entityRe = tableAlt ? new RegExp(String.raw`\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?(?:public\.)?"?(${tableAlt})"?\b`, 'i') : null;
  for (const f of files) {
    const isSql = f.name.endsWith('.sql');
    if (!isSql && !CODE_RE.test(f.name)) continue;
    const text = f.body.toString('utf8');
    if (isTestFile(f.name, text)) continue;
    const lines = text.split(/\r?\n/);
    const handBuilt = handBuiltServers(text); // LEAN-07b
    const inAction = /\bdefineAction\(/.test(text) || /\bctx\.(data|tenant|actor)\b/.test(text);
    const hit = (area, i, what, use) => findings.push({ area, file: f.name, line: i + 1, what, use, text: lines[i].trim().slice(0, 160) });
    if (!isSql) for (const [area, re] of Object.entries(REUSE_MARKERS)) if (re.test(text)) reused[area] += 1;
    lines.forEach((l, i) => {
      for (const p of REUSE_PATTERNS) {
        if ((p.area === 'Trust') !== isSql) continue;
        const m = l.match(p.re);
        if (m && (!p.handBuilt || handBuilt.has(m[1] ?? m[3]))) hit(p.area, i, p.what, p.use);
      }
      if (isSql) return;
      // Entity: câu GHI SQL (INSERT / UPDATE / DELETE) trên bảng của defineEntity / defineCollection trong một tệp KHÔNG thuộc đường action
      //   (tệp không có defineAction( và không có ngữ cảnh action ctx) — tức là tự làm CRUD của thực thể (route riêng, script, nạp dữ liệu ngoài action).
      //   Đọc (SELECT) và việc nghiệp vụ trong handler của action (giao dịch + quyền + bằng chứng của lõi) không tính.
      if (entityRe && !inAction && !/^\s*(\/\/|\*|\/\*)/.test(l)) {
        const m = l.match(entityRe);
        const stmt = lines.slice(i, i + 4).join('\n');
        if (m && !(/^UPDATE$/i.test(m[1]) && !/\bSET\b/i.test(stmt))) hit('Entity', i, `SQL ${m[1].toUpperCase().replace(/\s+/g, ' ')} trực tiếp trên bảng thực thể ${m[2]}`, 'action CRUD của defineEntity / defineCollection');
      }
      for (const m of l.matchAll(RECEIPT_FMT_RE)) if (!coreFormats.has(`${m[1]}@${m[2]}`)) hit('Trust', i, `định dạng biên nhận riêng ${m[1]}@${m[2]}`, 'bizcity_verification_run@1 / ctx.evidence');
    });
    // View: tệp vẽ <table> / <form> từ siêu dữ liệu trường (fields / columns .map, meta thực thể) mà không dùng defineScreen / ScreenRenderer.
    if (!isSql && VIEW_ELEMENT_RE.test(text) && VIEW_META_RE.test(text) && !REUSE_MARKERS.View.test(text)) {
      const i = lines.findIndex((l) => VIEW_META_RE.test(l));
      hit('View', i, 'bộ vẽ danh sách / biểu mẫu riêng từ siêu dữ liệu', 'defineScreen + ScreenRenderer');
    }
  }
  return { findings, reused };
}

/**
 * Kiểm repo khách so với các nguồn lõi. Trả { errors, stats }; errors rỗng = đạt.
 * @param {string} repo
 * @param {string[]} sources
 */
export function checkCustomerRepo(repo, sources, opts = {}) {
  const errors = [];
  const files = walk(path.resolve(repo));
  // [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — opts.coreFiles: tệp lõi đã đọc sẵn (bien-nhan-tai-dung kiểm nhiều app trên một lõi)
  const all = opts.coreFiles ?? sources.flatMap(sourceFiles);
  // [2026-12-29 12:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 AT-30 — mẫu khởi đầu của `bizcity init` không phải lõi (xem đầu tệp); mọi tệp khác của gói vẫn so
  const core = all.filter((f) => !f.starter);
  const starterFiles = all.length - core.length;
  const coreHash = new Map();
  for (const f of core) { const h = contentHash(f.name, f.body); if (h && !coreHash.has(h)) coreHash.set(h, f.where); }
  let compared = 0;
  for (const f of files) {
    const h = contentHash(f.name, f.body);
    if (!h) continue;
    compared += 1;
    if (coreHash.has(h)) errors.push(`${f.name}: trùng băm với lõi ${coreHash.get(h)} — chép lõi vào repo; dùng gói phát hành thay vì chép`);
  }

  const objs = coreObjects(core);
  const sqlFiles = files.filter((f) => f.name.endsWith('.sql'));
  for (const f of sqlFiles) for (const h of sqlTouchesCore(f.body.toString('utf8'), objs)) errors.push(`${f.name}: ${h.what} ${h.target} — đối tượng của lõi; repo khách chỉ thêm bảng / cột của mình`);
  // [2026-12-08 10:40 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-30 (L-187) — db/migrate.ts xếp CHUNG mọi nguồn theo tên tệp (localeCompare): migration của repo đứng trước
  //   migration cuối của lõi sẽ chạy XEN / TRƯỚC lõi (0001_computer_specs < 0001_platform_nen_tang ⇒ "public.tenants does not exist"). Lõi dùng 00xx, app từ 0100.
  const lastCore = core.filter((f) => isMigration(f.name)).map((f) => path.posix.basename(f.name)).sort((a, b) => a.localeCompare(b)).at(-1);
  // [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — migration của module thả vào (thư mục có bizcity.module.json) chạy riêng trong schema mod_<khoá>
  //   qua installModules, không xếp chung với lõi ⇒ không áp luật thứ tự (examples/personal-assets/modules/insurance/migrations/0001_policies.sql).
  const manifestDirs = new Set(files.filter((x) => path.posix.basename(x.name) === 'bizcity.module.json').map((x) => path.posix.dirname(x.name)));
  const inModule = (name) => { for (let d = path.posix.dirname(path.posix.dirname(name)); d && d !== '.'; d = path.posix.dirname(d)) if (manifestDirs.has(d)) return true; return false; };
  if (lastCore) {
    for (const f of sqlFiles) {
      const base = path.posix.basename(f.name);
      if (isMigration(f.name) && !inModule(f.name) && base.localeCompare(lastCore) <= 0) errors.push(`${f.name}: tên xếp trước migration cuối của lõi ${lastCore} — trình chạy xếp chung theo tên nên migration này chạy trước lõi; đánh số từ 0100`);
    }
  }

  const coreKeys = new Set(CORE_KEYS);
  for (const f of core) if (path.posix.basename(f.name) === 'bizcity.module.json') { try { coreKeys.add(JSON.parse(f.body.toString('utf8')).key); } catch { /* manifest lõi hỏng: không phải việc của bộ kiểm này */ } }
  const ownKeys = [];
  for (const f of files.filter((x) => path.posix.basename(x.name) === 'bizcity.module.json')) {
    let m;
    try { m = JSON.parse(f.body.toString('utf8')); } catch { errors.push(`${f.name}: không đọc được JSON`); continue; }
    ownKeys.push(m.key);
    if (coreKeys.has(m.key)) errors.push(`${f.name}: khoá module "${m.key}" là của lõi — đặt khoá riêng của repo`);
    for (const a of m.actions ?? []) if (!String(a).startsWith(`${m.key}.`)) errors.push(`${f.name}: action "${a}" không dưới "${m.key}." — không khai action của lõi / module khác`);
  }
  for (const f of files.filter((x) => /\.(m?[jt]s|cjs|tsx?)$/.test(x.name))) {
    for (const m of f.body.toString('utf8').matchAll(/defineEntity\(\s*\{[^}]*?\bkey:\s*['"`]([^'"`]+)['"`]/g)) {
      const owner = m[1].split('.')[0];
      // [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — app một tệp (không có bizcity.module.json) khai thực thể của chính nó; chỉ lỗi khi khoá là của lõi,
      //   hoặc tệp nằm trong một module có manifest mà khoá thực thể không thuộc module nào của repo.
      const underManifest = [...manifestDirs].some((d) => d === '.' || f.name.startsWith(`${d}/`));
      if (coreKeys.has(owner) || (underManifest && !ownKeys.includes(owner))) errors.push(`${f.name}: defineEntity "${m[1]}" — thực thể không thuộc module của repo; thực thể lõi chỉ được mở rộng bằng extendEntity`);
    }
  }
  // [2026-12-29 11:44 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — ④ dựng lại nền của lõi: mỗi phát hiện là một lỗi chỉ đúng tệp:dòng + vùng + nền nên dùng
  const reuse = reuseCheck(files, core);
  for (const h of reuse.findings) errors.push(`${h.file}:${h.line}: [LEAN-07 ${h.area}] ${h.what} — dùng ${h.use}`);
  return { errors, findings: reuse.findings, stats: { files: files.length, compared, coreFiles: core.length, starterFiles, coreTables: objs.tables.size, sql: sqlFiles.length, modules: ownKeys, reuse: reuse.reused } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sources = [];
  let repo = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--loi') sources.push(args[++i]);
    else if (!args[i].startsWith('--')) repo = args[i];
  }
  if (!repo || !sources.length || sources.includes(undefined)) {
    console.error('Dùng: node tools/kiem-repo-khach.mjs <repo> --loi <thư mục phát hành | .tgz | thư mục nguồn> [--loi …] [--json]');
    process.exit(2);
  }
  let r;
  try { r = checkCustomerRepo(repo, sources); } catch (e) { console.error(`kiem-repo-khach: ${e.message}`); process.exit(2); }
  if (args.includes('--json')) console.log(JSON.stringify({ ok: r.errors.length === 0, ...r }));
  else console.log(r.errors.length
    ? `kiem-repo-khach: ${r.errors.length} lỗi — KHÔNG ĐẠT\n${r.errors.map((e) => `  ✗ ${e}`).join('\n')}`
    : `kiem-repo-khach: ${r.stats.compared} tệp so với ${r.stats.coreFiles} tệp lõi, ${r.stats.sql} tệp SQL, module ${r.stats.modules.join(', ') || '—'} — ĐẠT`);
  process.exit(r.errors.length ? 1 : 0);
}
