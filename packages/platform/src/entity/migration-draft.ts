// @bizcity-layer P master-data
// [2026-12-28 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — bản nháp migration sinh từ khai báo thực thể (defineEntity) bằng cách so với CSDL đang chạy
/**
 * MIGRATION DRAFT FROM A COLLECTION DECLARATION (rubric OB05-R2). The core still never runs DDL on its own (ADR-0001 D2): this module only
 * READS the live schema (information_schema / pg_catalog, in a read-only transaction) and returns the SQL a person reviews, renames and applies
 * with the normal migration runner (`bizcity migrate apply`).
 *
 *   introspectEntityTables(conn, entities)  live columns / indexes / RLS of the entities' tables — SELECT only
 *   diffEntity(def, live)                   pure: { statements, notes, refusals } for one entity
 *   renderMigrationDraft(diffs, header)     the draft file text, or null when nothing would change (idempotent)
 *
 * Generated (additive or widening only): CREATE TABLE with the defineEntity system columns, ADD COLUMN, CREATE INDEX (unique ⇒ (tenant_id, field)
 * unique; sort ⇒ (tenant_id, field)), SET / DROP NOT NULL, SET / DROP DEFAULT, safe type widening, and the row-level security block every tenant
 * table carries in the core migrations (ENABLE + FORCE + policy `tenant_isolation` on `bizcity_tenant_visible(tenant_id)`).
 * Refused (listed with a reason, never written as SQL): dropping a column (or a rename, which looks the same), type narrowing / changing,
 * tables of class replica / document / ledger, module-schema tables, tables missing a system column the core cannot add safely.
 * CHECK constraints are written on CREATE / ADD COLUMN but not compared afterwards.
 */
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { Errors } from '../core/errors.js';
import type { Db } from '../db/client.js';
import { guardClient } from '../db/site.js'; // [2026-12-29 04:33 AM Johnny Chu - Chu Hoàng Anh] L-268 — pool chủ bảng có trình nghe error (L-204)
import type { Database } from '../db/types.js';
import type { EntityDef, FieldDef } from './entity.js';

/** One live column as introspected. */
export interface LiveColumn { name: string; dataType: string; nullable: boolean; default: string | null; precision: number | null; scale: number | null }
/** One live table: columns, index names and row-level security state. */
export interface LiveTable { columns: Map<string, LiveColumn>; indexes: Set<string>; rls: boolean; forceRls: boolean; tenantPolicy: boolean }
/** A change the draft refuses to write as SQL. */
export interface DraftRefusal { entity: string; table: string; kind: 'drop-column' | 'type-change' | 'unsupported-class' | 'module-schema' | 'system-column'; column?: string; reason: string }
/** Result of diffing one entity against the live database. */
export interface EntityDiff { entity: string; table: string; create: boolean; statements: string[]; notes: string[]; refusals: DraftRefusal[] }

const DRAFT_CLASSES = new Set(['config', 'record', 'master']);
const SYSTEM = ['id', 'tenant_id', 'archived_at', 'created_by', 'created_at', 'updated_at'];
const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
// [2026-12-31 05:36 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 — tên trùng từ khoá Postgres (không phải loại "unreserved") phải đặt trong nháy kép: defineEntity nhận
//   trường `order` / `user` / `group` (COL_RE chỉ kiểm khuôn), trước đây bản nháp viết tên trần ⇒ lỗi cú pháp khi áp. Danh sách = pg_get_keywords()
//   catcode <> 'U' của Postgres 16 (reserved · type/function name · column name), cố định trong mã vì bản nháp là hàm thuần.
const SQL_KEYWORDS = new Set('all analyse analyze and any array as asc asymmetric authorization between bigint binary bit boolean both case cast char character check coalesce collate collation column concurrently constraint create cross current_catalog current_date current_role current_schema current_time current_timestamp current_user dec decimal default deferrable desc distinct do else end except exists extract false fetch float for foreign freeze from full grant greatest group grouping having ilike in initially inner inout int integer intersect interval into is isnull join json_array json_arrayagg json_object json_objectagg lateral leading least left like limit localtime localtimestamp national natural nchar none normalize not notnull null nullif numeric offset on only or order out outer overlaps overlay placing position precision primary real references returning right row select session_user setof similar smallint some substring symmetric system_user table tablesample then time timestamp to trailing treat trim true union unique user using values varchar variadic verbose when where window with xmlattributes xmlconcat xmlelement xmlexists xmlforest xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable'.split(' '));
const q = (ident: string) => (/^[a-z_][a-z0-9_]*$/.test(ident) && !SQL_KEYWORDS.has(ident) ? ident : `"${ident.replace(/"/g, '""')}"`);

/** Desired column type for a field: base type as information_schema names it, plus numeric precision / scale. */
function typeOf(f: FieldDef): { sql: string; dataType: string; precision: number | null; scale: number | null } {
  switch (f.kind) {
    case 'money': { const s = f.scale ?? 2; return { sql: `numeric(18,${s})`, dataType: 'numeric', precision: 18, scale: s }; }
    case 'number': return { sql: 'numeric', dataType: 'numeric', precision: null, scale: null };
    case 'bool': return { sql: 'boolean', dataType: 'boolean', precision: null, scale: null };
    case 'date': return { sql: 'date', dataType: 'date', precision: null, scale: null };
    case 'ref': return { sql: 'bigint', dataType: 'bigint', precision: null, scale: null };
    default: return { sql: 'text', dataType: 'text', precision: null, scale: null }; // text · code · enum
  }
}
/** SQL literal of a field default; undefined when the default cannot be written as a constant (then the model owns it, a note says so). */
// [2026-12-31 05:52 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 lean — tách theo loại trường, không đổi hành vi
const DEFAULT_OF: Partial<Record<FieldDef['kind'], (d: unknown) => string | undefined>> = {
  bool: (d) => (typeof d === 'boolean' ? String(d) : undefined),
  number: (d) => numericDefault(d),
  money: (d) => numericDefault(d),
  date: (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${lit(d)}::date` : undefined),
};
// [2026-12-31 10:07 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-387 — viết số ở dạng thập phân chuẩn như Postgres lưu (không mũ: 1e+21 ⇒ 1000…0, 1e-7 ⇒ 0.0000001;
//   không số 0 đầu: 010 ⇒ 10, -00.50 ⇒ -0.50; giữ số lẻ như người khai vì Postgres giữ 1.50): trước đây lần nháp sau so khác ⇒ SET DEFAULT mãi.
function numericDefault(d: unknown): string | undefined {
  if (typeof d === 'number') return Number.isFinite(d) ? plainDecimal(String(d)) : undefined;
  return typeof d === 'string' && /^-?\d+(\.\d+)?$/.test(d) ? plainDecimal(d) : undefined;
}
/** '1e+21' / '1.5e-7' / '010' / '-00.50' ⇒ '1000000000000000000000' / '0.00000015' / '10' / '-0.50'; zero has no sign. */
function plainDecimal(x: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(x);
  if (!m) return x;
  const [, sign = '', int = '0', frac = '', exp = '0'] = m;
  const digits = int + frac, point = int.length + Number(exp);
  const whole = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
  const rest = point <= 0 ? '0'.repeat(-point) + digits : digits.slice(point);
  const w = whole.replace(/^0+(?=\d)/, '');
  const out = rest ? `${w}.${rest}` : w;
  return /[1-9]/.test(out) ? sign + out : out;
}
function defaultSql(f: FieldDef): string | undefined {
  const d = f.default;
  if (d === undefined || d === null) return undefined;
  const of = DEFAULT_OF[f.kind];
  if (of) return of(d);
  return typeof d === 'string' ? lit(d) : undefined;
}
const isNumeric = (f: FieldDef) => f.kind === 'number' || f.kind === 'money';
function checksOf(n: string, f: FieldDef): string[] {
  const c = q(n);
  const enumCheck = f.kind === 'enum' && f.values?.length ? [`${c} IN (${f.values.map(lit).join(', ')})`] : [];
  return [...textChecks(c, f), ...enumCheck, ...numericChecks(c, f)].map((x) => `CHECK (${x})`);
}
const textChecks = (c: string, f: FieldDef): string[] => ((f.kind === 'text' || f.kind === 'code') && typeof f.max === 'number' ? [`length(${c}) <= ${f.max}`] : []);
function numericChecks(c: string, f: FieldDef): string[] {
  if (!isNumeric(f)) return [];
  return [...(typeof f.min === 'number' ? [`${c} >= ${f.min}`] : []), ...(typeof f.max === 'number' ? [`${c} <= ${f.max}`] : [])];
}
const required = (f: FieldDef) => !f.optional;
function columnSql(n: string, f: FieldDef): string {
  const d = defaultSql(f);
  return [q(n), typeOf(f).sql, ...(required(f) ? ['NOT NULL'] : []), ...(d !== undefined ? [`DEFAULT ${d}`] : []), ...checksOf(n, f)].join(' ');
}
const SYSTEM_DDL: Record<string, string> = {
  archived_at: 'archived_at timestamptz',
  created_by: "created_by text NOT NULL DEFAULT 'system'",
  created_at: 'created_at timestamptz NOT NULL DEFAULT now()',
  updated_at: 'updated_at timestamptz NOT NULL DEFAULT now()',
};
// [2026-12-31 06:39 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-338 — Postgres cắt tên định danh còn 63 byte (NAMEDATALEN − 1): tên `<bảng>_<trường>_key` dài hơn bị cắt ⇒ hai
//   trường cùng tiền tố dài trùng tên, CREATE … IF NOT EXISTS bỏ qua cái sau (trường unique không có chỉ mục) và bản nháp không bao giờ hết khác.
//   Tên ≤ 63 byte giữ nguyên từng byte (bản cài cũ không thêm chỉ mục thứ hai); tên dài hơn ⇒ tiền tố + 8 ký tự băm sha256 của tên đầy đủ + hậu tố.
const PG_NAME_BYTES = 63;
const byteLen = (x: string) => Buffer.byteLength(x, 'utf8');
/** Longest prefix of `x` that fits in `max` bytes, never splitting a character. */
function bytePrefix(x: string, max: number): string {
  let out = '';
  for (const ch of x) { if (byteLen(out + ch) > max) break; out += ch; }
  return out;
}
/** Index name the draft writes for `<table>_<field>_<suffix>`: unchanged when it fits in 63 bytes, else prefix + short hash (stable, distinct). */
export function indexName(t: string, n: string, suffix: 'key' | 'idx'): string {
  const full = `${t}_${n}_${suffix}`;
  if (byteLen(full) <= PG_NAME_BYTES) return full;
  const tag = `_${createHash('sha256').update(`${t}_${n}`).digest('hex').slice(0, 8)}_${suffix}`;
  return bytePrefix(`${t}_${n}`, PG_NAME_BYTES - byteLen(tag)) + tag;
}
const indexesOf = (def: EntityDef): { name: string; legacy: string; sql: string }[] => {
  const t = def.storage.table;
  return Object.entries(def.fields).flatMap(([n, f]) => {
    const suffix = f.unique ? 'key' : f.sort ? 'idx' : undefined;
    if (!suffix) return [];
    const name = indexName(t, n, suffix);
    return [{ name, legacy: bytePrefix(`${t}_${n}_${suffix}`, PG_NAME_BYTES), sql: `CREATE ${f.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${q(name)} ON ${q(t)} (tenant_id, ${q(n)});` }];
  });
};
/** Notes for indexes an older draft created under the name Postgres truncated (before L-338): a person checks the column, then drops the old one. */
const legacyIndexNotes = (def: EntityDef, live: LiveTable): string[] => indexesOf(def)
  .filter((i) => i.legacy !== i.name && live.indexes.has(i.legacy) && !live.indexes.has(i.name))
  .map((i) => `index ${i.legacy} was created under a name Postgres truncated (draft before L-338): check which column it covers, keep the new ${i.name}, then DROP INDEX ${q(i.legacy)} if it covers the same column`);
const rlsSql = (t: string, live?: LiveTable): string[] => [
  ...(!live?.rls ? [`ALTER TABLE ${q(t)} ENABLE ROW LEVEL SECURITY;`] : []),
  ...(!live?.forceRls ? [`ALTER TABLE ${q(t)} FORCE ROW LEVEL SECURITY;`] : []),
  ...(!live?.tenantPolicy ? [`DROP POLICY IF EXISTS tenant_isolation ON ${q(t)};`, `CREATE POLICY tenant_isolation ON ${q(t)} USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));`] : []),
];

/** Normalise a column default for comparison: drop casts, outer parentheses and the quotes around numbers. */
export function normDefault(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  let s = v.trim();
  for (let i = 0; i < 4; i++) s = s.replace(/::[a-z_ ]+(\(\d+(,\s*\d+)?\))?(\[\])?$/i, '').replace(/^\((.*)\)$/s, '$1').trim();
  const m = /^'(-?\d+(\.\d+)?)'$/.exec(s);
  return m ? m[1]! : s;
}
/** Is changing `live` to `want` a widening the draft may write (no data can be lost)? */
function widening(live: LiveColumn, want: ReturnType<typeof typeOf>): boolean {
  const lt = live.dataType;
  if (want.dataType === 'text') return lt === 'character varying' || lt === 'character';
  if (want.dataType === 'bigint') return lt === 'integer' || lt === 'smallint';
  if (want.dataType === 'numeric') return numericWidening(live, want);
  return false;
}
// [2026-12-31 05:50 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 lean — tệp đổi trong PR này nên trả nợ của nó: tách bước có sẵn thành hàm riêng, KHÔNG đổi hành vi (đầu ra SQL giữ nguyên)
function numericWidening(live: LiveColumn, want: ReturnType<typeof typeOf>): boolean {
  const lt = live.dataType;
  if (['integer', 'smallint', 'bigint'].includes(lt)) return want.precision === null || want.precision - (want.scale ?? 0) >= 19;
  if (lt !== 'numeric') return false;
  if (want.precision === null) return true; // numeric(p,s) ⇒ numeric
  if (live.precision === null) return false; // unconstrained ⇒ constrained narrows
  return want.scale! >= (live.scale ?? 0) && want.precision - want.scale! >= live.precision - (live.scale ?? 0);
}
const sameType = (live: LiveColumn, want: ReturnType<typeof typeOf>) =>
  live.dataType === want.dataType && (want.dataType !== 'numeric' || (live.precision === want.precision && (live.scale ?? null) === (want.scale ?? null)));
const typeLabel = (c: LiveColumn) => (c.dataType === 'numeric' && c.precision !== null ? `numeric(${c.precision},${c.scale ?? 0})` : c.dataType);

/**
 * Diff one entity against its live table (undefined ⇒ the table does not exist). Pure: no database access.
 * @bizcity-role DAT
 */
export function diffEntity(def: EntityDef, live: LiveTable | undefined): EntityDiff {
  const t = def.storage.table;
  const out: EntityDiff = { entity: def.key, table: t, create: false, statements: [], notes: [], refusals: [] };
  const refuse = (kind: DraftRefusal['kind'], reason: string, column?: string) => out.refusals.push({ entity: def.key, table: t, kind, ...(column ? { column } : {}), reason });
  if (def.storage.module) { refuse('module-schema', `table lives in schema mod_${def.storage.module}: module tables come from the module's own migrations (runModuleMigrations)`); return out; }
  if (!DRAFT_CLASSES.has(def.class)) {
    refuse('unsupported-class', def.class === 'replica' ? 'replica tables are generated by replicaDdl (bảng bản sao)' : `class ${def.class} has its own storage (document spine / ledger gate); not drafted`);
    return out;
  }
  const fields = Object.entries(def.fields);
  if (!live) { createDiff(def, out); return out; }
  // [2026-12-31 05:50 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 lean — tệp đổi trong PR này nên trả nợ của nó: tách bước có sẵn thành hàm riêng, KHÔNG đổi hành vi (đầu ra SQL giữ nguyên)
  systemColumnDiff(def, live, out, refuse);
  for (const [n, f] of fields) fieldDiff({ t, out, refuse }, n, f, live.columns.get(n));
  dropColumnRefusals(def, live, refuse);
  out.statements.push(...rlsSql(t, live));
  out.statements.push(...indexesOf(def).filter((i) => !live.indexes.has(i.name)).map((i) => i.sql));
  out.notes.push(...legacyIndexNotes(def, live)); // [2026-12-31 06:39 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-338 — chỉ mục tên cũ bị cắt ⇒ ghi chú để duyệt
  return out;
}
type Refuse = (kind: DraftRefusal['kind'], reason: string, column?: string) => void;

/** New table: CREATE TABLE with the system columns, then the RLS block and the indexes. */
function createDiff(def: EntityDef, out: EntityDiff): void {
  const t = def.storage.table, fields = Object.entries(def.fields);
  out.create = true;
  // [2026-12-29 10:37 PM Johnny Chu - Chu Hoàng Anh] LF-09 (OB-L1) — nói rõ vai runtime có quyền gì trên bảng mới (chú thích, không phải câu SQL)
  out.notes.push('runtime role: no GRANT in this file — `bizcity migrate apply` gives the role named in APP_RUNTIME_ROLE SELECT, INSERT, UPDATE, DELETE on new tables through default privileges (no TRUNCATE)');
  out.statements.push([
    `CREATE TABLE IF NOT EXISTS ${q(t)} (`,
    [
      '  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY',
      '  tenant_id bigint NOT NULL REFERENCES tenants(id) ON DELETE CASCADE',
      ...fields.map(([n, f]) => `  ${columnSql(n, f)}`),
      ...(def.lifecycle === 'archive' ? [`  ${SYSTEM_DDL.archived_at}`] : []),
      `  ${SYSTEM_DDL.created_by}`, `  ${SYSTEM_DDL.created_at}`, `  ${SYSTEM_DDL.updated_at}`,
    ].join(',\n'),
    ');',
  ].join('\n'));
  out.statements.push(...rlsSql(t), ...indexesOf(def).map((i) => i.sql));
}

/** System columns of an existing table: id / tenant_id cannot be added safely (refused); the rest are added. */
function systemColumnDiff(def: EntityDef, live: LiveTable, out: EntityDiff, refuse: Refuse): void {
  const t = def.storage.table;
  for (const n of ['id', 'tenant_id']) if (!live.columns.has(n)) refuse('system-column', `column ${n} is missing: add the primary key / tenant column by hand (existing rows need values)`, n);
  for (const n of ['created_by', 'created_at', 'updated_at', ...(def.lifecycle === 'archive' ? ['archived_at'] : [])]) {
    if (!live.columns.has(n)) out.statements.push(`ALTER TABLE ${q(t)} ADD COLUMN IF NOT EXISTS ${SYSTEM_DDL[n]};`);
  }
}

// [2026-12-31 05:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 lean — một trường: thêm cột · kiểu · nullable/mặc định thành bước riêng, không đổi hành vi
/** Where one table's diff is written: its name, the diff, the refusal recorder. */
interface DiffTarget { t: string; out: EntityDiff; refuse: Refuse }
/** One declared field against its live column (undefined ⇒ the column does not exist). */
function fieldDiff(to: DiffTarget, n: string, f: FieldDef, c: LiveColumn | undefined): void {
  const { out } = to;
  const d = defaultSql(f);
  if (f.default !== undefined && d === undefined) out.notes.push(`${n}: default ${JSON.stringify(f.default)} is not a constant the draft can write — the model applies it on create`);
  if (!c) { addColumnDiff(to, n, f, d); return; }
  if (!typeDiff(to, n, f, c)) return;
  nullDefaultDiff(to, n, f, c);
}

/** Column missing in the database: ADD COLUMN (a required field without default is added nullable, with a REVIEW line). */
function addColumnDiff({ t, out }: DiffTarget, n: string, f: FieldDef, d: string | undefined): void {
  if (required(f) && d === undefined) {
    out.statements.push(`ALTER TABLE ${q(t)} ADD COLUMN IF NOT EXISTS ${columnSql(n, { ...f, optional: true })};`);
    out.statements.push(`-- REVIEW: ${n} is required but has no default; existing rows get NULL. Backfill, then uncomment:\n-- ALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} SET NOT NULL;`);
    out.notes.push(`${n}: added as nullable — backfill existing rows, then set NOT NULL (line left commented in the draft)`);
  } else out.statements.push(`ALTER TABLE ${q(t)} ADD COLUMN IF NOT EXISTS ${columnSql(n, f)};`);
}

/** Type of an existing column: same ⇒ nothing; widening ⇒ ALTER TYPE; otherwise refused (false: stop judging this column). */
function typeDiff({ t, out, refuse }: DiffTarget, n: string, f: FieldDef, c: LiveColumn): boolean {
  const want = typeOf(f);
  if (!sameType(c, want)) {
    if (widening(c, want)) out.statements.push(`ALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} TYPE ${want.sql};`);
    else { refuse('type-change', `${typeLabel(c)} → ${want.sql} can lose or reject existing values; write the conversion by hand (USING …) after checking the data`, n); return false; }
  }
  return true;
}

/** Nullability and default of an existing column. */
function nullDefaultDiff({ t, out }: DiffTarget, n: string, f: FieldDef, c: LiveColumn): void {
  const d = defaultSql(f);
  if (required(f) && c.nullable) {
    out.statements.push(`-- REVIEW: fails if a row still has NULL in ${n}; backfill first (UPDATE … SET ${q(n)} = … WHERE ${q(n)} IS NULL).\nALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} SET NOT NULL;`);
  }
  if (!required(f) && !c.nullable) out.statements.push(`ALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} DROP NOT NULL;`);
  const ld = normDefault(c.default), wd = normDefault(d);
  if (ld !== wd) {
    if (d !== undefined) out.statements.push(`ALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} SET DEFAULT ${d};`);
    else if (f.default === undefined) out.statements.push(`ALTER TABLE ${q(t)} ALTER COLUMN ${q(n)} DROP DEFAULT;`);
  }
}

/** Live columns the model does not declare: refused (drop or rename is a person's decision). */
function dropColumnRefusals(def: EntityDef, live: LiveTable, refuse: Refuse): void {
  const fields = Object.entries(def.fields);
  const declared = new Set([...SYSTEM, ...fields.map(([n]) => n)]);
  const missing = fields.filter(([n]) => !live.columns.has(n)).map(([n]) => n);
  for (const [n, c] of live.columns) {
    if (declared.has(n)) continue;
    refuse('drop-column', `column ${n} (${typeLabel(c)}) is in the database but not in the model — dropping loses data, so the draft does not write DROP COLUMN${missing.length ? `; if it was renamed to ${missing.join(' / ')}, write ALTER TABLE … RENAME COLUMN by hand (the draft cannot tell a rename from drop + add)` : '; remove it by hand after a backup, or keep it'}`, n);
  }
}

/**
 * Read the live schema of the entities' tables (public schema) — SELECT only. Call it inside a read-only transaction.
 * @bizcity-role DAT
 */
export async function introspectEntityTables(conn: Db, tables: readonly string[]): Promise<Map<string, LiveTable>> {
  const out = new Map<string, LiveTable>();
  if (!tables.length) return out;
  const list = sql.join(tables.map((t) => sql`${t}`));
  const rels = (await sql<{ relname: string; rls: boolean; force: boolean }>`
    SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS force FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname IN (${list})`.execute(conn)).rows;
  for (const r of rels) out.set(r.relname, { columns: new Map(), indexes: new Set(), rls: r.rls, forceRls: r.force, tenantPolicy: false });
  if (!out.size) return out;
  const cols = (await sql<ColumnRow>`
    SELECT table_name, column_name, data_type, is_nullable, column_default, numeric_precision, numeric_scale FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN (${list}) ORDER BY table_name, ordinal_position`.execute(conn)).rows;
  for (const c of cols) out.get(c.table_name)?.columns.set(c.column_name, liveColumn(c));
  for (const i of (await sql<{ tablename: string; indexname: string }>`SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename IN (${list})`.execute(conn)).rows) out.get(i.tablename)?.indexes.add(i.indexname);
  for (const p of (await sql<{ tablename: string }>`SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation' AND tablename IN (${list})`.execute(conn)).rows) markPolicy(out, p.tablename);
  return out;
}
// [2026-12-31 05:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 lean — đọc cột / chính sách thành hàm nhỏ, không đổi hành vi
const markPolicy = (out: Map<string, LiveTable>, table: string): void => { const lt = out.get(table); if (lt) lt.tenantPolicy = true; };
type ColumnRow = { table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null; numeric_precision: number | null; numeric_scale: number | null };
/** One information_schema.columns row as a LiveColumn. */
function liveColumn(c: ColumnRow): LiveColumn {
  // information_schema reports precision 32/64 for integer types; keep it only where it means something (numeric(p,s))
  const numericP = c.data_type === 'numeric' && c.numeric_precision !== null ? Number(c.numeric_precision) : null;
  return { name: c.column_name, dataType: c.data_type, nullable: c.is_nullable === 'YES', default: c.column_default, precision: numericP, scale: numericP === null ? null : Number(c.numeric_scale ?? 0) };
}

// [2026-12-29 02:58 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — L-265: đọc schema bằng kết nối RIÊNG của chủ bảng (DATABASE_URL), chỉ đọc, không mượn pool
//   lõi. Pool chuyển sang vai trò ứng dụng (DB_SET_ROLE); information_schema.columns chỉ liệt kê cột vai đó có quyền ⇒ bản nháp đề xuất thêm cột đã có
//   và từ chối "thiếu cột id / tenant_id". Không có DATABASE_URL ⇒ lỗi rõ, KHÔNG lùi về pool / vai trò ứng dụng.
/**
 * Read-only connection as the table owner from `DATABASE_URL` (like the migration runner), never the core pool: pool connections may run as the
 * application role (`DB_SET_ROLE`), and information_schema lists only the columns that role holds a privilege on. Throws NOT_READY without
 * `DATABASE_URL`; it never falls back to the pool.
 */
function ownerReadOnly(): Kysely<Database> {
  const url = process.env.DATABASE_URL;
  if (!url) throw Errors.notReady('Bản nháp migration cần DATABASE_URL (kết nối của chủ bảng) để đọc schema', { reason: 'MIGRATION_DRAFT_NO_OWNER_URL', remedy: 'set DATABASE_URL to the owner connection used by `bizcity migrate apply`' });
  // [2026-12-29 04:33 AM Johnny Chu - Chu Hoàng Anh] L-268 — guardClient như migrate.ts:232: kết nối rảnh bị CSDL ngắt ⇒ phát error trên pool; không ai nghe ⇒ uncaughtException, tiến trình thoát
  const pool = guardClient(new pg.Pool({ connectionString: url, max: 1, options: '-c default_transaction_read_only=on' }));
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

/**
 * Diff every entity against the live database inside ONE read-only transaction (the database refuses any write), read on a dedicated owner
 * connection from `DATABASE_URL`. `conn` is kept for API compatibility and is not used to read the schema (L-265).
 * @bizcity-role DAT
 */
export async function draftEntityMigration(conn: Db, entities: readonly EntityDef[]): Promise<EntityDiff[]> {
  void conn;
  const owner = ownerReadOnly();
  try {
    return await owner.transaction().setAccessMode('read only').execute(async (trx) => {
      const live = await introspectEntityTables(trx as unknown as Db, entities.filter((e) => !e.storage.module).map((e) => e.storage.table));
      return entities.map((e) => diffEntity(e, live.get(e.storage.table)));
    });
  } finally {
    await owner.destroy();
  }
}

/**
 * The draft file text, or `null` when no entity needs a statement (no diff ⇒ no file). Refusals are listed at the top as comments.
 * @bizcity-role DAT
 */
export function renderMigrationDraft(diffs: readonly EntityDiff[], header: { generatedAt: string; source?: string }): string | null {
  if (!diffs.some((d) => d.statements.length)) return null;
  const lines = [
    `-- DRAFT migration — generated by \`bizcity migrate draft\` at ${header.generatedAt}${header.source ? ` from ${header.source}` : ''}.`,
    '-- Not applied. Review every statement, then rename this file from .sql.draft to .sql and run `bizcity migrate apply`.',
    '-- Read from the live database (SELECT only); destructive changes are listed below and never written as SQL.',
  ];
  const refusals = diffs.flatMap((d) => d.refusals);
  if (refusals.length) lines.push('--', '-- REFUSED (do by hand if intended):', ...refusals.map((r) => `--   ${r.table}${r.column ? `.${r.column}` : ''} [${r.kind}]: ${r.reason}`));
  for (const d of diffs) {
    if (!d.statements.length) continue;
    lines.push('', `-- ${d.entity} → ${d.table}${d.create ? ' (new table)' : ''}`, ...d.notes.map((n) => `-- note: ${n}`), ...d.statements);
  }
  return `${lines.join('\n')}\n`;
}
