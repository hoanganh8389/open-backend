// [2026-12-30 05:45 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 G7–G10 — máy chủ cho màn "tạo / sửa collection" của console (mockup m1…m5, chủ duyệt Q1…Q6 2026-12-30).
//   Ba action, cùng máy với CLI (không có đường thứ hai đổi lược đồ):
//     core.migrations.plan   GET  /api/v1/migrations/plan    = `bizcity migrate plan` (pendingMigrationReview) + bản nháp đang chờ + dấu của plan
//     core.migrations.draft  POST /api/v1/migrations/draft   = `bizcity migrate draft` cho MỘT collection khai bằng JSON (draftEntityMigration, chỉ đọc)
//     core.migrations.apply  POST /api/v1/migrations/apply   = `bizcity migrate apply` (chỉ hồ sơ dev, Q1)
//   Q3: người không có devtools:read nhận 404 (như console); draft / apply cần devtools:write + step-up. Q2 / G9: ghi tệp chỉ ở dev. G10: apply mang dấu plan,
//   lệch ⇒ CONFLICT MIGRATION_PLAN_STALE. Q5: không có nút "đã duyệt" — dấu destructive-reviewed chỉ viết trong tệp. Không mở cho khoá API / trợ lý AI.
//   Sống ở lõi (zod, mã lỗi, action, step-up); `@bizcity/server` gắn khi console bật và đưa vào bốn hàm của nó (plan / draft / render / migrate) — không có bản thứ hai.
// [2026-12-30 06:41 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — routes moved from /api/v1/console/migrations/* to /api/v1/migrations/*: the OpenAPI
//   document must not name the console (ob08-console "sign-in page is neutral"), and #1244 broke that
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ERROR_CODES } from '@bizcity/contracts';
import { defineAction, SIGNED_IN, type ActionContext, type AnyActionDef } from './actions.js';
import { writeAudit } from './audit.js';
import { caller } from './auth-session.js';
import { AppError, Errors } from './errors.js';
import { requireStepUp } from './step-up.js';
import { previewCollection } from '../entity/entity.js';
import { primarySeatPolicyIsDefault } from './workspace/seats.js';
import type { EntityDiff } from '../entity/migration-draft.js';
import type { DestructiveFile } from '../db/migration-safety.js';
import { PLATFORM_MIGRATIONS_DIR } from '../db/paths.js';
import type { Db } from '../db/client.js';

/** One app migration source (`createServer({ migrations })`). */
export interface MigrationSource { name: string; dir: string }

/** Options of the console migration actions; `createServer` passes its own profile, app migration sources and `collectionsDir`. */
export interface MigrationConsoleOptions {
  profile: 'production' | 'dev';
  sources: readonly MigrationSource[];
  /** Dev only: folder where `draft` with `write: true` writes `<table>.collection.mjs` (the app imports it from its entities file). Unset ⇒ the code is returned to copy. */
  collectionsDir?: string;
}

const KEY_RE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;
const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
const PERM_RE = /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;
const KINDS = ['text', 'code', 'number', 'money', 'bool', 'enum', 'date', 'ref'] as const;
const RESERVED = new Set(['id', 'tenant_id', 'archived_at', 'created_by', 'created_at', 'updated_at']);

/** Field of a collection declared from the console (JSON form of a `defineCollection` field). */
export const CollectionField = z.object({
  name: z.string().regex(NAME_RE, 'lowercase letters, digits and _ ; starts with a letter'),
  kind: z.enum(KINDS),
  label: z.string().trim().min(1).max(120),
  optional: z.boolean().optional(),
  search: z.boolean().optional(),
  default: z.union([z.string().max(500), z.number(), z.boolean()]).optional(),
  values: z.array(z.string().min(1).max(60)).min(1).max(100).optional(),
  to: z.string().regex(KEY_RE).optional(),
  scale: z.number().int().min(0).max(6).optional(),
}).strict();

/** A collection declared from the console: the JSON the form m1 sends (same shape the generated `defineCollection` code has). */
export const CollectionSpec = z.object({
  key: z.string().regex(KEY_RE, '<module>.<collection>, lowercase, dash allowed'),
  label: z.string().trim().min(1).max(120),
  table: z.string().regex(NAME_RE).optional(),
  lifecycle: z.literal('archive').optional(),
  fields: z.array(CollectionField).min(1).max(100),
  permissions: z.object({ read: z.string().regex(PERM_RE), write: z.string().regex(PERM_RE).optional() }).strict(),
}).strict().superRefine((s, ctx) => {
  const seen = new Set<string>();
  s.fields.forEach((f, i) => {
    if (RESERVED.has(f.name)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'name'], message: `${f.name} is a system column` });
    if (seen.has(f.name)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'name'], message: `duplicate field ${f.name}` });
    seen.add(f.name);
    if (f.kind === 'enum' && !f.values) ctx.addIssue({ code: 'custom', path: ['fields', i, 'values'], message: 'enum needs values' });
    if (f.kind !== 'enum' && f.values) ctx.addIssue({ code: 'custom', path: ['fields', i, 'values'], message: 'values only for enum' });
    if (f.kind === 'ref' && !f.to) ctx.addIssue({ code: 'custom', path: ['fields', i, 'to'], message: 'ref needs to: <module>.<collection>' });
    if (f.kind !== 'ref' && f.to) ctx.addIssue({ code: 'custom', path: ['fields', i, 'to'], message: 'to only for ref' });
  });
  if (s.lifecycle === 'archive' && !s.permissions.write) ctx.addIssue({ code: 'custom', path: ['permissions', 'write'], message: 'archive needs a write permission' });
});
/** @bizcity-role CTR DAT */
export type CollectionSpecInput = z.infer<typeof CollectionSpec>;

/** Table of a spec: `table`, else the key with `.` and `-` turned into `_` (`hello.note` ⇒ `hello_note`). Pure. */
export function specTable(s: { key: string; table?: string }): string {
  return s.table ?? s.key.replace(/[.-]/g, '_');
}

/** `defineCollection` input of a spec (JSON ⇒ declaration). Read = list + view; write = create + update (+ delete = archive with `lifecycle`). Pure. */
export function collectionInput(s: CollectionSpecInput): Record<string, unknown> {
  const fields: Record<string, Record<string, unknown>> = {};
  for (const f of s.fields) {
    fields[f.name] = { kind: f.kind, label: f.label, ...(f.kind === 'code' ? { sort: true, search: true } : {}),
      ...(f.optional ? { optional: true } : {}), ...(f.search ? { search: true } : {}), ...(f.default !== undefined ? { default: f.default } : {}),
      ...(f.values ? { values: f.values } : {}), ...(f.to ? { to: f.to } : {}), ...(f.scale !== undefined ? { scale: f.scale } : {}) };
  }
  const w = s.permissions.write;
  return { key: s.key, label: s.label, class: 'record', storage: { table: specTable(s) }, fields, ...(s.lifecycle ? { lifecycle: s.lifecycle } : {}),
    access: { list: s.permissions.read, view: s.permissions.read, ...(w ? { create: w, update: w, ...(s.lifecycle ? { delete: w } : {}) } : {}) } };
}

// [2027-01-02 09:19 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes (after L-432) — a console collection always has `access`; with the default primary seat policy a user whose only role is the primary one sees none of its rows.
//   The reminder goes into plan / draft notes[] and under the header of the generated file; an app that declared a policy is not reminded.
export const PRIMARY_SEAT_NOTE = "seat policy: a user whose only role is their primary role (users.role, not an admin) sees no rows of this collection until they get a branch / unit role assignment — or the app opts in with definePrimarySeatPolicy(() => 'tenant') (ADR-0024)";
/** The console's seat reminder: one line while the app keeps the default primary seat policy, none once it declared one. */
export const consoleSeatNotes = (): string[] => (primarySeatPolicyIsDefault() ? [PRIMARY_SEAT_NOTE] : []);

/** Text of the `<table>.collection.mjs` file written in dev (and returned to copy elsewhere). Pure: `primarySeatDefault` adds the seat reminder under the header. */
export function collectionModuleText(s: CollectionSpecInput, header: { generatedAt: string; primarySeatDefault?: boolean }): string {
  return [
    `// Collection ${s.key} — generated by the Open Backend console at ${header.generatedAt}. Import it in your entities list and restart the app.`,
    ...(header.primarySeatDefault ? [`// Note: ${PRIMARY_SEAT_NOTE}`] : []),
    "import { defineCollection } from '@bizcity/module-sdk';",
    '',
    `export default defineCollection(${JSON.stringify(collectionInput(s), null, 2)});`,
    '',
  ].join('\n');
}

const MIG_RE = /^\d{4}_.*\.sql$/;
const DRAFT_RE = /^\d{4}_.*\.sql\.draft$/;
/** `.sql.draft` files waiting for review in the app's migration sources. */
export function waitingDrafts(sources: readonly MigrationSource[]): { file: string; source: string; full: string }[] {
  return sources.flatMap((s) => (existsSync(s.dir) ? readdirSync(s.dir).filter((f) => DRAFT_RE.test(f)).sort().map((f) => ({ file: f, source: s.name, full: path.join(s.dir, f) })) : []));
}
/**
 * G10 — fingerprint of a plan: sha256 over the pending files (name + content) and the waiting drafts (name + content), sorted. Apply sends the one it showed;
 * any file added, removed or edited since then changes it. Pure over its input.
 */
export function planHash(files: readonly { file: string; sql: string }[]): string {
  const h = createHash('sha256');
  for (const f of [...files].sort((a, b) => a.file.localeCompare(b.file))) h.update(`${f.file}\n${createHash('sha256').update(f.sql).digest('hex')}\n`);
  return `sha256:${h.digest('hex')}`;
}
const nextNumber = (dir: string): string => {
  const nums = existsSync(dir) ? readdirSync(dir).map((f) => /^(\d{4})_/.exec(f)?.[1]).filter(Boolean).map(Number) : [];
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0');
};

/** What the server gives the actions: the same functions `bizcity migrate plan | draft | apply` call. */
export interface MigrationConsoleDeps {
  pendingMigrationReview(o: { migrations?: readonly MigrationSource[] }): Promise<{ pending: string[]; destructive: DestructiveFile[] }>;
  draftEntityMigration(entities: readonly unknown[]): Promise<EntityDiff[]>;
  renderMigrationDraft(diffs: readonly EntityDiff[], header: { generatedAt: string; source?: string }): Promise<string | null>;
  migrate(o: { migrations?: readonly MigrationSource[] }): Promise<string[]>;
}

// [2026-12-30 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — the action registry is per process and refuses a second object with the same id ("Trùng mã action"): #1244 built new objects for every
//   createServer, so a second console server in one process failed to start (ob08-console 11 red). Now the three actions are built ONCE per process and each
//   server binds ITS options with an onRequest hook that opens an AsyncLocalStorage scope (the bindFileList way): two servers with different profiles or
//   folders never share configuration. A request with no binding (a server that did not bind) gets the same 404 as "no console".
interface MigrationConsoleBinding { o: MigrationConsoleOptions; S: MigrationConsoleDeps }
const consoleScope = new AsyncLocalStorage<MigrationConsoleBinding>();
const cur = (): MigrationConsoleBinding => { const b = consoleScope.getStore(); if (!b) throw Errors.notFound('route'); return b; };
/**
 * Bind this server's profile, app migration sources and `collectionsDir` to the console migration actions for every request of `app` (onRequest hook).
 * Call it before the actions are mounted; `createServer` does when the console is on.
 * @bizcity-role DAT RNT
 */
export function bindMigrationConsole(app: { addHook(name: 'onRequest', fn: (req: unknown, reply: unknown, done: () => void) => void): unknown }, o: MigrationConsoleOptions, S: MigrationConsoleDeps): void {
  const binding: MigrationConsoleBinding = { o, S };
  app.addHook('onRequest', (_req, _reply, done) => { consoleScope.run(binding, done); });
}
/**
 * Run `fn` with a console migration binding (outside a server: tests, a CLI that calls the handlers directly).
 * @bizcity-role RNT
 */
export function withMigrationConsole<T>(o: MigrationConsoleOptions, S: MigrationConsoleDeps, fn: () => T): T { return consoleScope.run({ o, S }, fn); }

function buildActions(): AnyActionDef[] {
  type Ctx = ActionContext;
  const tx = (ctx: Ctx) => ctx.data.tx as unknown as Db;
  /** Q3: without devtools:read the routes do not exist (404, like the console); read without write ⇒ FORBIDDEN naming the permission. */
  const gate = (ctx: Ctx, need: 'devtools:read' | 'devtools:write') => {
    const me = caller(ctx);
    if (!me.permissions.has('devtools:read')) throw Errors.notFound('route');
    if (need === 'devtools:write' && !me.permissions.has('devtools:write')) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Bạn thiếu quyền devtools:write để dựng bản nháp / áp migration (chỉ xem được plan)', 403, { permission: 'devtools:write' });
    }
    return me;
  };
  const devOnly = (what: string, remedy: string) => new AppError(ERROR_CODES.FORBIDDEN, `${what} chỉ có ở hồ sơ dev; bản production làm bằng lệnh`, 403, { reason: 'MIGRATION_CONSOLE_DEV_ONLY', remedy });
  const ConfirmPassword = z.string().max(1024).optional().describe('Your own password — only needed when this session has not re-authenticated in the last 10 minutes (or call core.auth.step-up first)');
  const NO_AI = { mcp: false, ai: 'deny' } as const;

  /** Pending files (with destructive verdicts), waiting drafts and the plan fingerprint. */
  async function readPlan(S: MigrationConsoleDeps, sources: readonly MigrationSource[]) {
    const review = await S.pendingMigrationReview({ migrations: sources });
    const byFile = new Map(review.destructive.map((d) => [d.file, d]));
    const fileOf = (f: string): string | null => {
      for (const d of [PLATFORM_MIGRATIONS_DIR, ...sources.map((s) => s.dir)]) { const full = path.join(d, f); if (existsSync(full)) return full; }
      return null;
    };
    const pendingFiles = review.pending.map((f) => { const full = fileOf(f); return { file: f, sql: full ? readFileSync(full, 'utf8') : '' }; });
    const drafts = waitingDrafts(sources);
    const hash = planHash([...pendingFiles, ...drafts.map((d) => ({ file: d.file, sql: readFileSync(d.full, 'utf8') }))]);
    const pending = review.pending.map((f) => {
      const d = byFile.get(f);
      return { file: f, source: d?.source ?? null, verdict: d?.verdict ?? 'pending', ...(d?.reason ? { reason: d.reason } : {}), statements: d?.statements ?? [] };
    });
    return { pending, drafts, hash };
  }

  const Statement = z.object({ line: z.number(), kind: z.string(), text: z.string() });
  const PlanOut = z.object({
    profile: z.enum(['production', 'dev']), applyAvailable: z.boolean(), writeFilesAvailable: z.boolean(), planHash: z.string(),
    pending: z.array(z.object({ file: z.string(), source: z.string().nullable(), verdict: z.enum(['pending', 'refused', 'reviewed', 'legacy']), reason: z.string().optional(), statements: z.array(Statement) })),
    drafts: z.array(z.object({ file: z.string(), source: z.string(), sql: z.string() })),
    blocked: z.boolean(), command: z.string(), notes: z.array(z.string()), // [2027-01-02 09:19 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes (after L-432)
  }).strict();

  const plan = defineAction({
    id: 'core.migrations.plan', title: 'Console: migration chờ áp (pending / refused / reviewed) + bản nháp đang chờ', permission: SIGNED_IN, effect: 'read', idempotency: 'natural',
    input: z.object({}), output: PlanOut,
    expose: { http: { method: 'GET', path: '/api/v1/migrations/plan' }, ...NO_AI },
    errors: [ERROR_CODES.NOT_FOUND],
    async handler(ctx) {
      const { o, S } = cur(); const dev = o.profile === 'dev'; const sources = o.sources; // [2026-12-30 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — this server's binding
      gate(ctx, 'devtools:read');
      const p = await readPlan(S, sources);
      return {
        profile: o.profile, applyAvailable: dev, writeFilesAvailable: dev, planHash: p.hash,
        pending: p.pending as never, drafts: p.drafts.map((d) => ({ file: d.file, source: d.source, sql: readFileSync(d.full, 'utf8') })),
        blocked: p.pending.some((x) => x.verdict === 'refused'), command: 'bizcity migrate apply', notes: consoleSeatNotes(),
      };
    },
  });

  const Refusal = z.object({ entity: z.string(), table: z.string(), kind: z.string(), column: z.string().optional(), reason: z.string() });
  const draft = defineAction({
    id: 'core.migrations.draft', title: 'Console: bản nháp migration cho một collection (không áp)', permission: SIGNED_IN, effect: 'write', idempotency: 'natural', sideEffects: ['settings'],
    input: z.object({ collection: CollectionSpec, write: z.boolean().optional(), into: z.string().optional(), confirmPassword: ConfirmPassword }),
    output: z.object({
      changed: z.boolean(), table: z.string(), create: z.boolean(), statements: z.array(z.string()), notes: z.array(z.string()), refusals: z.array(Refusal),
      sql: z.string().nullable(), code: z.string(), files: z.object({ draft: z.string().nullable(), collection: z.string().nullable() }), planHash: z.string(),
    }).strict(),
    expose: { http: { method: 'POST', path: '/api/v1/migrations/draft' }, ...NO_AI },
    errors: [ERROR_CODES.NOT_FOUND, ERROR_CODES.FORBIDDEN, ERROR_CODES.VALIDATION, ERROR_CODES.CONFLICT, ERROR_CODES.NOT_READY],
    async handler(ctx, input) {
      const { o, S } = cur(); const dev = o.profile === 'dev'; const sources = o.sources; // [2026-12-30 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — this server's binding
      const me = gate(ctx, 'devtools:write');
      if (input.write && !dev) throw devOnly('Ghi tệp bản nháp từ console', 'copy or download the draft, put it in the migrations folder, then run `bizcity migrate apply`');
      await requireStepUp(tx(ctx), me, input.confirmPassword); // dev-only first: no password prompt for a request that is refused anyway
      const target = input.into ? sources.find((s) => s.name === input.into) : sources.length === 1 ? sources[0] : undefined;
      if (input.write && !target) throw Errors.validation(input.into ? `no migration source named ${input.into}` : `the app has ${sources.length} migration sources — pick one with "into"`);
      const before = await readPlan(S, sources);
      if (before.pending.length) throw Errors.conflict(`${before.pending.length} migration(s) not applied yet — a draft would repeat them`, { reason: 'MIGRATION_PENDING', pending: before.pending.map((p) => p.file), remedy: 'apply them first (plan → apply)' });
      if (input.write && before.drafts.length) throw Errors.conflict(`an unreviewed draft is waiting: ${before.drafts.map((d) => d.file).join(', ')}`, { reason: 'MIGRATION_DRAFT_WAITING', remedy: 'apply it or delete it, then draft again' });
      const entity = previewCollection(collectionInput(input.collection) as never); // not declared in this server (Q4: an existing key may be drafted)
      const [diff] = await S.draftEntityMigration([entity]);
      const now = new Date().toISOString();
      const text = await S.renderMigrationDraft([diff!], { generatedAt: now, source: `console: ${input.collection.key}` });
      const code = collectionModuleText(input.collection, { generatedAt: now, primarySeatDefault: primarySeatPolicyIsDefault() }); // [2027-01-02 09:19 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes (after L-432)
      const files = { draft: null as string | null, collection: null as string | null };
      if (input.write && !diff!.refusals.length) {
        if (text) {
          files.draft = `${nextNumber(target!.dir)}_draft_${diff!.table}.sql.draft`;
          mkdirSync(target!.dir, { recursive: true });
          writeFileSync(path.join(target!.dir, files.draft), text, 'utf8');
        }
        if (o.collectionsDir) {
          files.collection = `${diff!.table}.collection.mjs`;
          mkdirSync(o.collectionsDir, { recursive: true });
          writeFileSync(path.join(o.collectionsDir, files.collection), code, 'utf8');
        }
        await writeAudit(tx(ctx), { tenantId: ctx.tenant.id, actor: ctx.actor.id, action: 'migration.draft', objectType: 'migration', objectId: diff!.table, before: null, after: { files } });
      }
      // [2027-01-02 09:19 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes (after L-432) — notes = the diff notes + the seat reminder while the default policy applies
      return { changed: Boolean(text), table: diff!.table, create: diff!.create, statements: diff!.statements, notes: [...diff!.notes, ...consoleSeatNotes()], refusals: diff!.refusals as never,
        sql: text, code, files, planHash: (await readPlan(S, sources)).hash };
    },
  });

  const apply = defineAction({
    id: 'core.migrations.apply', title: 'Console: áp migration chờ (chỉ hồ sơ dev)', permission: SIGNED_IN, effect: 'write', idempotency: 'natural', sideEffects: ['settings'],
    input: z.object({
      planHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      promote: z.string().regex(DRAFT_RE).optional().describe('A waiting .sql.draft to rename to .sql before applying (the reviewed draft)'),
      confirm: z.string().max(80).describe('The table name of the promoted draft, or "apply" when no draft is promoted'),
      confirmPassword: ConfirmPassword,
    }),
    output: z.object({ applied: z.array(z.string()), promoted: z.string().nullable(), planHash: z.string() }).strict(),
    expose: { http: { method: 'POST', path: '/api/v1/migrations/apply' }, ...NO_AI },
    errors: [ERROR_CODES.NOT_FOUND, ERROR_CODES.FORBIDDEN, ERROR_CODES.VALIDATION, ERROR_CODES.CONFLICT],
    async handler(ctx, input) {
      const { o, S } = cur(); const dev = o.profile === 'dev'; const sources = o.sources; // [2026-12-30 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — this server's binding
      const me = gate(ctx, 'devtools:write');
      if (!dev) throw devOnly('Áp migration từ console', 'run `bizcity migrate apply` from the deploy job with the migration role');
      await requireStepUp(tx(ctx), me, input.confirmPassword);
      const p = await readPlan(S, sources);
      if (p.hash !== input.planHash) throw Errors.conflict('Plan đã đổi từ lúc bạn xem (tệp được thêm, xoá hoặc sửa) — xem lại plan rồi áp', { reason: 'MIGRATION_PLAN_STALE', planHash: p.hash, remedy: 'reload the plan, review it, then apply' });
      const refused = p.pending.filter((x) => x.verdict === 'refused');
      if (refused.length) throw Errors.conflict(`Migration xoá dữ liệu chưa được duyệt: ${refused.map((r) => r.file).join(', ')} — không áp tệp nào`, { reason: 'MIGRATION_DESTRUCTIVE_UNREVIEWED', files: refused.map((r) => r.file), remedy: 'add `-- bizcity:destructive-reviewed <reason>` in the file, or change the migration' });
      let promoted: string | null = null;
      if (input.promote) {
        const d = p.drafts.find((x) => x.file === input.promote);
        if (!d) throw Errors.validation(`no waiting draft ${input.promote}`);
        const table = /^\d{4}_draft_(.+)\.sql\.draft$/.exec(d.file)?.[1] ?? '';
        if (input.confirm !== table) throw Errors.validation(`type the table name (${table}) to confirm`);
        const finalName = d.file.replace(/\.draft$/, '');
        if (!MIG_RE.test(finalName)) throw Errors.validation(`bad draft name ${d.file}`);
        renameSync(d.full, path.join(path.dirname(d.full), finalName));
        promoted = finalName;
      } else if (input.confirm !== 'apply') throw Errors.validation('type "apply" to confirm');
      const applied = await S.migrate({ migrations: sources });
      await writeAudit(tx(ctx), { tenantId: ctx.tenant.id, actor: ctx.actor.id, action: 'migration.apply', objectType: 'migration', objectId: promoted ?? 'pending', before: null, after: { applied, promoted } });
      return { applied, promoted, planHash: (await readPlan(S, sources)).hash };
    },
  });
  return [plan, draft, apply] as AnyActionDef[];
}
/**
 * The three console migration actions (`core.migrations.plan`, `draft`, `apply`), one set per process; each server binds its options with `bindMigrationConsole`.
 * @bizcity-role DAT GRD RNT
 */
export const MIGRATION_CONSOLE_ACTIONS: readonly AnyActionDef[] = buildActions();
