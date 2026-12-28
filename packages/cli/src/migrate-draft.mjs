// [2026-12-28 07:50 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — `bizcity migrate draft`: bản nháp migration từ khai báo thực thể của app, so với CSDL đang chạy (chỉ đọc)
//   Dùng lại máy migrate có sẵn: còn migration chưa áp ⇒ dừng (CSDL chưa theo kịp tệp); tệp nháp mang đuôi .sql.draft ⇒ bộ chạy migration (khuôn NNNN_*.sql)
//   không bao giờ áp nó — người duyệt đổi tên thành .sql rồi `bizcity migrate apply`. Không khác ⇒ không tệp. Thay đổi phá dữ liệu ⇒ từ chối, thoát 1.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const DRAFT_USAGE = 'bizcity migrate draft [<entity key> …] [--into <migration source name>] [--dry-run]';
const NUM_RE = /^(\d{4})_/;

/** Entities of the app: modules.mjs `entities` (Lean apps) plus every module's `entities`, de-duplicated by key. */
export function appEntities(app) {
  const all = [...(app.entities ?? []), ...(app.modules ?? []).flatMap((m) => m.entities ?? [])];
  const seen = new Map();
  for (const e of all) if (e && typeof e.key === 'string' && e.storage?.table && !seen.has(e.key)) seen.set(e.key, e);
  return [...seen.values()];
}

/** Next 4-digit number in the folder (counts .sql and .sql.draft). */
export function nextNumber(dir) {
  const nums = existsSync(dir) ? readdirSync(dir).map((f) => NUM_RE.exec(f)?.[1]).filter(Boolean).map(Number) : [];
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0');
}


/**
 * Run `migrate draft`. `S` = @bizcity/server installed for the app; `app` = { modules, migrations, entities } from modules.mjs;
 * `err(code, message, opts)` = the CLI's error factory (CliError: code, message, remedy, details, exit).
 */
export async function migrateDraft({ S, app, pos, flags, err, now = () => new Date() }) {
  const usageErr = (message) => err('CLI_USAGE', message, { remedy: DRAFT_USAGE, exit: 2 });
  const failed = (message, details, remedy) => err('CLI_OPERATION_FAILED', message, { details, ...(remedy ? { remedy } : {}) });
  if (typeof S.draftEntityMigration !== 'function') throw err('CLI_CORE_TOO_OLD', 'the core installed for this app has no draftEntityMigration', { remedy: 'upgrade @bizcity/server to the release that has `bizcity migrate draft`' });
  let entities = appEntities(app);
  if (!entities.length) throw usageErr('no entities: export `entities` from modules.mjs (defineEntity results) or declare them in a module');
  if (pos.length) {
    const unknown = pos.filter((k) => !entities.some((e) => e.key === k));
    if (unknown.length) throw usageErr(`unknown entity ${unknown.join(', ')} (known: ${entities.map((e) => e.key).join(', ')})`);
    entities = entities.filter((e) => pos.includes(e.key));
  }
  const sources = app.migrations ?? [];
  const target = flags.into ? sources.find((s) => s.name === flags.into) : sources.length === 1 ? sources[0] : undefined;
  if (!target) throw usageErr(flags.into ? `no migration source named ${flags.into} (have: ${sources.map((s) => s.name).join(', ') || 'none'})` : `the app has ${sources.length} migration sources — pick one with --into <name>`);
  const open = existsSync(target.dir) ? readdirSync(target.dir).filter((f) => f.endsWith('.sql.draft')) : [];
  if (open.length) throw failed(`an unreviewed draft is waiting: ${open.join(', ')}`, { drafts: open.map((f) => path.join(target.dir, f)) }, 'review it (rename to .sql and run `bizcity migrate apply`) or delete it, then draft again');
  const pending = await S.pendingMigrationFiles({ migrations: sources });
  if (pending.length) throw failed(`${pending.length} migration(s) not applied yet — the database is behind the migration files, a draft would repeat them`, { pending }, 'run `bizcity migrate apply` first');

  const diffs = await S.draftEntityMigration(entities);
  const text = await S.renderMigrationDraft(diffs, { generatedAt: now().toISOString(), source: entities.map((e) => e.key).join(', ') });
  const refusals = diffs.flatMap((d) => d.refusals);
  let file = null;
  if (text && !flags['dry-run']) {
    const slug = (entities.length <= 2 ? entities.map((e) => e.storage.table).join('_') : 'entities').replace(/[^a-z0-9_]/gi, '_').slice(0, 60);
    file = path.join(target.dir, `${nextNumber(target.dir)}_draft_${slug}.sql.draft`);
    writeFileSync(file, text, 'utf8');
  }
  const result = {
    file, dryRun: Boolean(flags['dry-run']), changed: Boolean(text), into: target.name,
    entities: diffs.map((d) => ({ entity: d.entity, table: d.table, create: d.create, statements: d.statements.length, notes: d.notes, refusals: d.refusals.length })),
    refusals, ...(flags['dry-run'] && text ? { sql: text } : {}),
  };
  if (refusals.length) throw failed(`${refusals.length} change(s) refused (destructive — do them by hand): ${refusals.map((r) => `${r.table}${r.column ? `.${r.column}` : ''} [${r.kind}]`).join(', ')}`, result);
  return result;
}

/** Text output of `migrate draft`. */
export function renderMigrateDraft(data) {
  if (!data.changed) return 'no changes: the database matches the entity declarations — no draft written';
  const head = data.file ? `wrote ${data.file}\n  review it, rename to .sql, then: bizcity migrate apply` : 'dry run — nothing written:';
  const per = data.entities.filter((e) => e.statements).map((e) => `  ${e.entity} → ${e.table}: ${e.create ? 'new table' : `${e.statements} statement(s)`}${e.notes.length ? ` (${e.notes.length} note(s))` : ''}`);
  return [head, ...per, ...(data.sql ? ['', data.sql] : [])].join('\n');
}
