// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:39 AM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 (L-272) — cổng xoá dữ liệu của migration: bộ chạy trước đây áp mọi tệp NNNN_*.sql, kể cả DROP TABLE /
//   DROP COLUMN / TRUNCATE, không cần ai duyệt. Từ nay tệp chưa áp có lệnh xoá dữ liệu phải mang dấu `-- bizcity:destructive-reviewed <lý do>` trong tệp; không có cờ,
//   không có biến môi trường bỏ qua. Ngoại lệ duy nhất: 12 tệp open-ketoan đã chạy ở mọi bản cài (quyết định của chủ 2026-12-29, phương án b), khớp đúng dấu vân.
/**
 * Destructive-DDL guard for migrations (gate LEAN-04).
 *
 * A pending migration file that drops data — `DROP TABLE`, `DROP SCHEMA`, `DROP DATABASE`, `TRUNCATE`, or `ALTER TABLE … DROP [COLUMN] <column>` —
 * is refused with `MIGRATION_DESTRUCTIVE_UNREVIEWED` before any of the run's files is applied, unless the file carries the review marker
 * `-- bizcity:destructive-reviewed <reason>` (reason ≥ 10 characters; it is logged). There is no flag and no environment override.
 *
 * Not counted as destructive: dropping a policy, trigger, index, function, view, constraint, default, NOT NULL, identity or expression;
 * `DROP TABLE` of a table the same file created with `CREATE TEMP TABLE`. Dynamic SQL is not parsed: only the string literals in the
 * expression after `EXECUTE` are checked with the same rules (a statement built from a variable is not seen).
 *
 * Exempt without a marker: only the files whose checksum is in {@link REVIEWED_LEGACY_DESTRUCTIVE} (owner decision 2026-12-29). Apps cannot add to the list.
 * @bizcity-role DAT GRD
 */
// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE C2 — nhập từ lớp dưới, hết vòng migrate ↔ migration-safety
import { migrationChecksum } from './migration-checksum.js';

/** One destructive statement found in a migration file (1-based line). */
export interface DestructiveStatement { line: number; kind: 'DROP TABLE' | 'DROP SCHEMA' | 'DROP DATABASE' | 'TRUNCATE' | 'DROP COLUMN'; text: string }

/** Review result of one migration file. */
export interface MigrationReview {
  status: 'clean' | 'reviewed' | 'legacy' | 'unreviewed';
  statements: DestructiveStatement[];
  /** Reason from the marker (`reviewed`) or the legacy-list entry (`legacy`). */
  reason?: string;
}

export const DESTRUCTIVE_MARKER = 'bizcity:destructive-reviewed';
const MARKER_RE = /^[ \t]*--[ \t]*bizcity:destructive-reviewed(?:[ \t]+(.*))?$/m;
const MIN_REASON = 10;

/**
 * Exact checksums (sha256 of the file with CRLF ⇒ LF, as `migrationChecksum`) of the 12 open-ketoan migrations at origin/main b871c79
 * that drop tables or columns and had already shipped to every install before this guard existed. Owner decision 2026-12-29 (LEAN-04, option b).
 * Editing one of these files changes its checksum, so it is no longer exempt.
 */
export const REVIEWED_LEGACY_DESTRUCTIVE: readonly { readonly checksum: string; readonly app: string; readonly file: string }[] = Object.freeze([
  ['006613e8eac5b61a7aac9683874d4bbf9b50f108764d84c7858f6dd4b2281901', '0017_bo_nhan_hang_ncc.sql'],
  ['6c7f66be56c6a3d7060e869799e3edc69c3c0ff0c212226c3d9f341dcb45aff4', '0140_quy_tac_hach_toan.sql'],
  ['62f2f69b1c50eb72832281fc588405e1f157586a633383b19f1f07400f524baa', '0143_bo_ly_do_theo_man.sql'],
  ['4896e896d742f4df9c161dd720c681a19a818953b38a78bc2833f7285327ac6b', '0147_bo_ten_tieng_anh_tai_khoan.sql'],
  ['2a91f005e9c72c0b81292d6231b2dc945f45e414136b86b883f17a859e5d2203', '0159_gom_bang_vao_loi.sql'],
  ['dbf36c1449434df6462b716882a4626c1e34f980c6b6987a34c20c993549ee03', '0160_phien_ban_chinh_sach_mua_chung.sql'],
  ['000b42f43172829fa31831cd9ffd605d2b66d72d289efbeb0e3a1589b209328f', '0161_nguong_duyet_tt_vao_cau_hinh.sql'],
  ['2caa7dbc227ea885b3f6abb297c71eeb2ebc959e9d1ce42f79a21044ee61a300', '0162_dau_xoa_va_sao_luu_vao_thung_rac.sql'],
  ['1a100f5264f3f4af307a4bc7493151a30a7a438d624b2c540796b9481c8f9dc0', '0163_bo_bang_van_hanh.sql'],
  ['d833a64c9df027243897229a6388d155647aaa99f730c41b3d2ac08381541a84', '0174_bo_cay_cu.sql'],
  ['176d9acfad2f471a2915026c361aaf3ea58ae5944ae1873101484184548d68d2', '0212_quy_ke_toan_vao_so_chung_tu.sql'],
  ['490feff2b603c01bc7d2551f7f4f905aa28b9147e00c82769a2fb6a5823dff54', '0213_tai_san_vao_so_chung_tu.sql'],
].map(([checksum, file]) => Object.freeze({ checksum: checksum!, app: 'open-ketoan', file: file! })));
const LEGACY = new Map(REVIEWED_LEGACY_DESTRUCTIVE.map((e) => [e.checksum, e]));

/** Comments and single-quoted strings replaced by spaces (newlines kept), so offsets and line numbers stay the same. Dollar-quoted bodies are kept: a DO block runs now.
 *  `strings` = every single-quoted literal (offset + unescaped text), for the EXECUTE heuristic. */
function mask(sql: string, strings: { at: number; text: string }[] = []): string {
  // [2026-12-31 04:43 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-DEBT migration-safety — mask: tìm cuối chú thích / chuỗi tách thành hàm (cùng vị trí, cùng chữ; vi phân diff-msafety)
  let out = '';
  for (let i = 0; i < sql.length;) {
    const end = commentEnd(sql, i) ?? stringEnd(sql, i, strings);
    if (end === null) { out += sql[i]; i += 1; continue; }
    out += sql.slice(i, end).replace(/[^\n]/g, ' '); i = end;
  }
  return out;
}
/** Cuối (không gồm) chú thích `--` (tới trước xuống dòng) hoặc `/* *\/` bắt đầu ở i; null nếu i không mở chú thích. */
function commentEnd(sql: string, i: number): number | null {
  const two = sql.slice(i, i + 2);
  if (two === '--') { const e = sql.indexOf('\n', i); return e < 0 ? sql.length : e; }
  if (two === '/*') { const e = sql.indexOf('*/', i + 2); return e < 0 ? sql.length : e + 2; }
  return null;
}
/** Chuỗi nháy đơn bắt đầu ở i (`''` là nháy thoát): ghi vào `strings`, trả cuối (không gồm); null nếu i không mở chuỗi. */
function stringEnd(sql: string, i: number, strings: { at: number; text: string }[]): number | null {
  if (sql[i] !== "'") return null;
  let j = i + 1;
  while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
  strings.push({ at: i, text: sql.slice(i + 1, j).replace(/''/g, "'") });
  return Math.min(j + 1, sql.length);
}

const ident = (s: string) => s.replace(/"/g, '').replace(/^public\./i, '').toLowerCase();

/**
 * Destructive statements of one migration's SQL, in file order.
 * @bizcity-role DAT GRD
 */
export function findDestructiveStatements(sql: string): DestructiveStatement[] {
  const strings: { at: number; text: string }[] = [];
  const t = mask(sql, strings);
  const lineAt = (i: number) => t.slice(0, i).split('\n').length;
  const textAt = (i: number) => (sql.split('\n')[lineAt(i) - 1] ?? '').trim().slice(0, 160);
  const temp = new Set<string>();
  for (const m of t.matchAll(/\bCREATE\s+(?:LOCAL\s+|GLOBAL\s+)?TEMP(?:ORARY)?\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("?[\w.]+"?)/gi)) temp.add(ident(m[1]!));
  const out: DestructiveStatement[] = [];
  const pos: Pos = { lineAt, textAt };
  // Statement start: file start, after `;`, or after a PL/pgSQL keyword that opens a statement inside a DO block.
  const re = /(^|;|\bBEGIN\b|\bTHEN\b|\bELSE\b|\bLOOP\b)(\s*)(DROP\s+(TABLE|SCHEMA|DATABASE)\b([^;]*)|TRUNCATE\b[^;]*|ALTER\s+TABLE\b[^;]*)/gi;
  // [2026-12-31 04:43 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-DEBT migration-safety — một câu khớp ⇒ statementFindings (cùng thứ tự đẩy vào out)
  for (const m of t.matchAll(re)) out.push(...statementFindings(m, temp, pos));
  // [2026-12-29 12:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — SQL động: không phân tích biểu thức, chỉ xét các CHUỖI LITERAL nằm trong biểu thức sau EXECUTE
  //   (không phải EXECUTE FUNCTION / PROCEDURE của trigger) bằng cùng luật: 'DROP TABLE ' || t, format('ALTER TABLE %I DROP COLUMN %I', …), 'TRUNCATE ' || t ⇒ bị tính.
  //   Câu xây từ biến ở chỗ khác thì không thấy (giới hạn ghi trong tài liệu cổng).
  for (const m of t.matchAll(/\bEXECUTE\b(?!\s+(?:FUNCTION|PROCEDURE)\b)/gi)) out.push(...executeFindings(t, m.index!, strings, pos));
  return out.sort((a, b) => a.line - b.line);
}

// [2026-12-31 04:43 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-DEBT migration-safety — phần thân vòng lặp của findDestructiveStatements, nguyên văn
interface Pos { lineAt: (i: number) => number; textAt: (i: number) => string }
/** Câu phá huỷ trong một câu đã khớp (ALTER ⇒ từng DROP COLUMN; TRUNCATE; DROP TABLE|SCHEMA|DATABASE trừ DROP bảng tạm). */
function statementFindings(m: RegExpMatchArray, temp: Set<string>, { lineAt, textAt }: Pos): DestructiveStatement[] {
  const at = m.index! + m[1]!.length + m[2]!.length;
  const st = m[3]!;
  if (/^ALTER/i.test(st)) {
    return [...st.matchAll(/\bDROP\s+(?!CONSTRAINT\b|DEFAULT\b|NOT\b|EXPRESSION\b|IDENTITY\b)(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?(?:"?[a-z_][\w]*"?|%[Iis])/gi)]
      .map((d) => ({ line: lineAt(at + d.index!), kind: 'DROP COLUMN' as const, text: textAt(at + d.index!) }));
  }
  if (/^TRUNCATE/i.test(st)) return [{ line: lineAt(at), kind: 'TRUNCATE', text: textAt(at) }];
  const kind = `DROP ${m[4]!.toUpperCase()}` as DestructiveStatement['kind'];
  if (kind === 'DROP TABLE') {
    const names = m[5]!.replace(/^\s*IF\s+EXISTS\s+/i, '').replace(/\s+(CASCADE|RESTRICT)\s*$/i, '').split(',').map((s) => ident(s.trim())).filter(Boolean);
    if (names.length && names.every((n) => temp.has(n))) return [];
  }
  return [{ line: lineAt(at), kind, text: textAt(at) }];
}
/** SQL động: câu phá huỷ trong các chuỗi literal giữa EXECUTE ở `idx` và `;` kế tiếp. */
function executeFindings(t: string, idx: number, strings: { at: number; text: string }[], { lineAt, textAt }: Pos): DestructiveStatement[] {
  const end = t.indexOf(';', idx);
  const lits = strings.filter((x) => x.at > idx && (end < 0 || x.at < end)).map((x) => x.text).join(' ');
  if (!lits.trim()) return [];
  return findDestructiveStatements(lits).map((d) => ({ line: lineAt(idx), kind: d.kind, text: textAt(idx) }));
}

/**
 * Review one migration file: `clean` (nothing destructive), `reviewed` (marker with a reason), `legacy` (exact checksum in the owner's list) or `unreviewed`.
 * @bizcity-role DAT GRD
 */
export function reviewMigrationSql(sql: string): MigrationReview {
  const statements = findDestructiveStatements(sql);
  if (!statements.length) return { status: 'clean', statements };
  const legacy = LEGACY.get(migrationChecksum(sql));
  if (legacy) return { status: 'legacy', statements, reason: `${legacy.app} ${legacy.file} — đã chạy ở mọi bản cài trước cổng LEAN-04 (quyết định của chủ 2026-12-29)` };
  const reason = MARKER_RE.exec(sql)?.[1]?.trim() ?? '';
  if (reason.length >= MIN_REASON) return { status: 'reviewed', statements, reason };
  return { status: 'unreviewed', statements };
}

/**
 * Check every file about to be applied; throw `MIGRATION_DESTRUCTIVE_UNREVIEWED` (listing file, line and statement of each unreviewed one) before
 * anything is applied. Logs the reason of every reviewed or legacy file that drops data.
 * @bizcity-role DAT GRD
 */
export function assertMigrationsReviewed(files: readonly { file: string; source: string; sql: string }[], log: (m: string) => void): void {
  const refused: { file: string; source: string; statements: DestructiveStatement[] }[] = [];
  for (const f of files) {
    const r = reviewMigrationSql(f.sql);
    if (r.status === 'unreviewed') { refused.push({ file: f.file, source: f.source, statements: r.statements }); continue; }
    if (r.status !== 'clean') log(`→ ${f.file} (${f.source}) xoá dữ liệu (${r.statements.map((s) => `${s.kind} dòng ${s.line}`).join(', ')}) — ${r.status === 'legacy' ? 'danh sách đã duyệt' : 'đã duyệt'}: ${r.reason}`);
  }
  if (!refused.length) return;
  const detail = refused.map((f) => `${f.file} (${f.source}): ${f.statements.map((s) => `dòng ${s.line} ${s.kind} «${s.text}»`).join('; ')}`).join(' | ');
  throw Object.assign(new Error(
    `Migration xoá dữ liệu chưa được duyệt: ${detail} — không áp tệp nào. Người duyệt thêm vào tệp một dòng \`-- ${DESTRUCTIVE_MARKER} <lý do, ít nhất ${MIN_REASON} ký tự>\` `
    + '(đã sao lưu / dữ liệu đã chuyển đi đâu), hoặc đổi migration để không xoá dữ liệu. Không có cờ hay biến môi trường bỏ qua.'),
  { code: 'MIGRATION_DESTRUCTIVE_UNREVIEWED', files: refused });
}

// [2026-12-29 12:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — cùng phép xét cho `bizcity migrate plan` / `apply --dry-run`: người vận hành thấy lệnh xoá dữ liệu và lần từ chối TRƯỚC khi áp
/** One pending migration file that drops data, with the verdict `migrate apply` will reach. */
export interface DestructiveFile {
  file: string;
  source: string;
  /** `refused` = apply stops with MIGRATION_DESTRUCTIVE_UNREVIEWED; `reviewed` = marker with a reason; `legacy` = exact checksum on the owner's list. */
  verdict: 'refused' | 'reviewed' | 'legacy';
  reason?: string;
  statements: DestructiveStatement[];
}

/**
 * Destructive files among the given pending migrations, with the same scan and verdict as the guard in `runMigrations`. Clean files are left out.
 * @bizcity-role DAT GRD
 */
export function reviewPendingMigrations(files: readonly { file: string; source: string; sql: string }[]): DestructiveFile[] {
  const out: DestructiveFile[] = [];
  for (const f of files) {
    const r = reviewMigrationSql(f.sql);
    if (r.status === 'clean') continue;
    out.push({ file: f.file, source: f.source, verdict: r.status === 'unreviewed' ? 'refused' : r.status, ...(r.reason ? { reason: r.reason } : {}), statements: r.statements });
  }
  return out;
}

// [2026-12-31 07:43 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — migration module không được đổi vai (chủ duyệt 2026-12-31, OB-L1 tìm ra): lõi chạy tệp module dưới
//   SET LOCAL ROLE mod_<key>_owner; RESET ROLE / SET ROLE / SET SESSION AUTHORIZATION / set_config('role' | 'session_authorization', …) trong tệp ⇒ về vai trình cài, ra khỏi
//   giới hạn của module. Cùng bộ che chú thích / chuỗi (mask) với cổng xoá dữ liệu; thân $$ … $$ (khối DO, thân hàm) vẫn quét; SQL động: các chuỗi literal sau EXECUTE.
/** One statement of a module migration that switches the session role (1-based line). */
export interface RoleSwitchStatement {
  line: number;
  kind: 'SET ROLE' | 'RESET ROLE' | 'SET SESSION AUTHORIZATION' | 'RESET SESSION AUTHORIZATION' | 'set_config role' | 'set_config session_authorization';
  text: string;
}

// Statement start: file start, after `;`, after a PL/pgSQL keyword that opens a statement, or at the start of a dollar-quoted body.
const ROLE_STMT = new RegExp(String.raw`(^|;|\bBEGIN\b|\bTHEN\b|\bELSE\b|\bLOOP\b|\$[A-Za-z_]*\$)(\s*)(RESET\s+SESSION\s+AUTHORIZATION\b|RESET\s+"?role"?(?![\w$"])|`
  + String.raw`SET\s+(?:(?:LOCAL|SESSION)\s+)?SESSION\s+AUTHORIZATION\b|SET\s+(?:(?:LOCAL|SESSION)\s+)?"?role"?(?![\w$"]))`, 'gi');
const SET_CONFIG = /(?<![\w$])set_config\s*\(/gi;

/** Kind of a matched role statement (the text of group 3 of ROLE_STMT). */
function roleKind(st: string): RoleSwitchStatement['kind'] {
  const reset = /^RESET/i.test(st);
  if (/SESSION\s+AUTHORIZATION/i.test(st)) return reset ? 'RESET SESSION AUTHORIZATION' : 'SET SESSION AUTHORIZATION';
  return reset ? 'RESET ROLE' : 'SET ROLE';
}

/** `set_config(` at idx (length len) whose first argument is the literal 'role' or 'session_authorization' (any case), else null. */
function setConfigKind(t: string, idx: number, len: number, strings: { at: number; text: string }[]): RoleSwitchStatement['kind'] | null {
  const lit = strings.find((x) => x.at >= idx + len);
  if (!lit || t.slice(idx + len, lit.at).trim() !== '') return null;
  const name = lit.text.trim().toLowerCase();
  return name === 'role' ? 'set_config role' : name === 'session_authorization' ? 'set_config session_authorization' : null;
}

/**
 * Statements of one migration's SQL that switch the session role (`SET [LOCAL|SESSION] ROLE`, `RESET ROLE`, `[RE]SET SESSION AUTHORIZATION`,
 * `set_config('role' | 'session_authorization', …)`), in file order. Comments and string literals are not counted; dollar-quoted bodies are;
 * after `EXECUTE`, the string literals of the expression are checked with the same rules. A column named `role` (`UPDATE … SET role = …`) is not a statement.
 * @bizcity-role DAT GRD
 */
export function findRoleSwitchStatements(sql: string): RoleSwitchStatement[] {
  const strings: { at: number; text: string }[] = [];
  const t = mask(sql, strings);
  const lineAt = (i: number) => t.slice(0, i).split('\n').length;
  const textAt = (i: number) => (sql.split('\n')[lineAt(i) - 1] ?? '').trim().slice(0, 160);
  const out: RoleSwitchStatement[] = [];
  for (const m of t.matchAll(ROLE_STMT)) {
    const at = m.index! + m[1]!.length + m[2]!.length;
    out.push({ line: lineAt(at), kind: roleKind(m[3]!), text: textAt(at) });
  }
  for (const m of t.matchAll(SET_CONFIG)) {
    const kind = setConfigKind(t, m.index!, m[0].length, strings);
    if (kind) out.push({ line: lineAt(m.index!), kind, text: textAt(m.index!) });
  }
  for (const m of t.matchAll(/\bEXECUTE\b(?!\s+(?:FUNCTION|PROCEDURE)\b)/gi)) {
    const end = t.indexOf(';', m.index!);
    const lits = strings.filter((x) => x.at > m.index! && (end < 0 || x.at < end)).map((x) => x.text).join(' ');
    for (const d of lits.trim() ? findRoleSwitchStatements(lits) : []) out.push({ line: lineAt(m.index!), kind: d.kind, text: textAt(m.index!) });
  }
  return out.sort((a, b) => a.line - b.line);
}

/**
 * Check every module migration file about to be applied; throw `MODULE_MIGRATION_ROLE_SWITCH` (file, line and statement of each) before anything is applied.
 * A module's files run as `mod_<key>_owner`; switching the role would leave the module's permission bounds. No marker, flag or environment override.
 * @bizcity-role DAT GRD
 */
export function assertModuleMigrationsKeepRole(files: readonly { file: string; source: string; sql: string }[]): void {
  const refused = files.map((f) => ({ file: f.file, source: f.source, statements: findRoleSwitchStatements(f.sql) })).filter((f) => f.statements.length);
  if (!refused.length) return;
  const detail = refused.map((f) => `${f.file} (${f.source}): ${f.statements.map((s) => `dòng ${s.line} ${s.kind} «${s.text}»`).join('; ')}`).join(' | ');
  throw Object.assign(new Error(
    `Migration module đổi vai: ${detail} — không áp tệp nào. Tệp của module chạy dưới vai mod_<khoá>_owner; SET ROLE / RESET ROLE / SET SESSION AUTHORIZATION / `
    + "set_config('role', …) đưa phiên ra khỏi giới hạn quyền của module. Bỏ câu đó: việc cần quyền ngoài schema của module thuộc migration của lõi hoặc app. Không có dấu, cờ hay biến môi trường bỏ qua."),
  { code: 'MODULE_MIGRATION_ROLE_SWITCH', files: refused });
}
