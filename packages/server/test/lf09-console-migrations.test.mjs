// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 05:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 G7–G10 — the server of the console collection draft (docs/ui/CONSOLE-COLLECTION-DRAFT.md, Q1…Q6 approved 2026-12-30):
//   core.migrations.plan / draft / apply on Fastify + Postgres as oc_app. No devtools:read ⇒ 404; read only ⇒ FORBIDDEN devtools:write; step-up before a draft / apply;
//   the draft is the CLI's draft (same statements, RLS, refusal on a dropped field); dev writes `.sql.draft` + `<table>.collection.mjs`; a second draft waits;
//   apply carries the plan fingerprint (a changed file ⇒ MIGRATION_PLAN_STALE), promotes only with the table name typed; a DROP without the marker stops apply
//   (MIGRATION_DESTRUCTIVE_UNREVIEWED), the marker in the file lets it through (Q5). Production: no file writes, no apply (MIGRATION_CONSOLE_DEV_ONLY).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.APP_RUNTIME_ROLE = 'oc_app'; // like `bizcity migrate apply` in the CLI test: the runtime role gets DML on the new table


const SPEC = { key: 'lf9c.item', label: 'Item', lifecycle: 'archive', permissions: { read: 'documents:read', write: 'documents:write' },
  fields: [{ name: 'title', kind: 'text', label: 'Title', search: true }, { name: 'note', kind: 'text', label: 'Note', optional: true }] };

const url = await csdlMoi('oc_t_lf09_console_mig'); // before any core import: the core reads DATABASE_URL once
const MC = await import('../../platform/dist/core/migration-console.js');

// ---- pure ---------------------------------------------------------------------------------------------------------------------
test('spec ⇒ defineCollection input; bad specs refused; plan fingerprint changes with any file', () => {
  assert.equal(MC.specTable(SPEC), 'lf9c_item');
  const i = MC.collectionInput(MC.CollectionSpec.parse(SPEC));
  assert.deepEqual(i.access, { list: 'documents:read', view: 'documents:read', create: 'documents:write', update: 'documents:write', delete: 'documents:write' });
  assert.deepEqual(MC.collectionInput(MC.CollectionSpec.parse({ ...SPEC, lifecycle: undefined, permissions: { read: 'documents:read' } })).access, { list: 'documents:read', view: 'documents:read' });
  for (const bad of [{ ...SPEC, fields: [{ name: 'tenant_id', kind: 'text', label: 'X' }] }, { ...SPEC, fields: [{ name: 's', kind: 'enum', label: 'S' }] },
    { ...SPEC, fields: [...SPEC.fields, SPEC.fields[0]] }, { ...SPEC, key: 'NoDot' }, { ...SPEC, permissions: { read: 'documents:read' } }]) {
    assert.equal(MC.CollectionSpec.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 120));
  }
  const a = MC.planHash([{ file: '0001_a.sql', sql: 'x' }]);
  assert.match(a, /^sha256:[0-9a-f]{64}$/);
  assert.notEqual(a, MC.planHash([{ file: '0001_a.sql', sql: 'x ' }]), 'content counts');
  assert.notEqual(a, MC.planHash([{ file: '0001_a.sql', sql: 'x' }, { file: '0002_b.sql.draft', sql: '' }]), 'a new file counts');
  assert.equal(MC.planHash([{ file: 'b', sql: '1' }, { file: 'a', sql: '2' }]), MC.planHash([{ file: 'a', sql: '2' }, { file: 'b', sql: '1' }]), 'order does not');
  assert.match(MC.collectionModuleText(MC.CollectionSpec.parse(SPEC), { generatedAt: 'T' }), /export default defineCollection\(\{\n {2}"key": "lf9c.item"/);
});

test('production profile: no file writes, no apply — refused before any password or database work', async () => {
  const S = { pendingMigrationReview: async () => { throw new Error('not reached'); }, draftEntityMigration: async () => { throw new Error('not reached'); },
    renderMigrationDraft: async () => null, migrate: async () => { throw new Error('not reached'); } };
  const acts = MC.MIGRATION_CONSOLE_ACTIONS;
  const P = { profile: 'production', sources: [] };
  const by = Object.fromEntries(acts.map((a) => [a.id, a]));
  assert.deepEqual(Object.keys(by).sort(), ['core.migrations.apply', 'core.migrations.draft', 'core.migrations.plan']);
  for (const a of acts) assert.deepEqual([a.permission, a.expose.mcp, a.expose.ai], ['core:signed-in', false, 'deny'], `${a.id}: users only, no API key, no AI`);
  const ctx = { legacyAuth: { kind: 'user', actor: 'user:1', permissions: new Set(['devtools:read', 'devtools:write']) }, data: { tx: null } };
  for (const [id, input] of [['core.migrations.apply', { planHash: `sha256:${'0'.repeat(64)}`, confirm: 'apply' }], ['core.migrations.draft', { collection: SPEC, write: true }]]) {
    await assert.rejects(MC.withMigrationConsole(P, S, () => by[id].handler(ctx, input)), (e) => e.httpStatus === 403 && e.details?.reason === 'MIGRATION_CONSOLE_DEV_ONLY', id);
  }
  const noRead = { ...ctx, legacyAuth: { ...ctx.legacyAuth, permissions: new Set() } };
  await assert.rejects(MC.withMigrationConsole(P, S, () => by['core.migrations.plan'].handler(noRead, {})), (e) => e.httpStatus === 404, 'no devtools:read ⇒ the route does not exist');
  await assert.rejects(by['core.migrations.plan'].handler(ctx, {}), (e) => e.httpStatus === 404, 'no server binding ⇒ 404, like no console');
});

// ---- real Fastify + Postgres (oc_app) -------------------------------------------------------------------------------------------
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
const tmp = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); for (const d of tmp) rmSync(d, { recursive: true, force: true }); });
const pg = (await import('node:module')).createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const q = async (text, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };

test('real path: 404 / FORBIDDEN / step-up; draft = CLI draft; dev files; stale plan; promote + apply; DROP needs the marker in the file', { skip, timeout: 240_000 }, async () => {
  const who = await F.seedConsoleApp(url);
  const { registerRoles } = await import('../../platform/dist/core/roles.js');
  const { hashPassword } = await import('../../platform/dist/core/security/password.js');
  registerRoles('lf9c', [{ key: 'lf9c_dev', label: 'Developer (read)', permissions: ['devtools:read'] }]);
  await q("INSERT INTO users (tenant_id, email, full_name, password_hash, role, password_set_at, must_change_password, invited_by) SELECT id, 'dev@main.local', 'Dev', $1, 'lf9c_dev', now(), false, 'test' FROM tenants WHERE code = 'main'",
    [await hashPassword('Console-dev-2026!')]);
  const mig = mkdtempSync(path.join(os.tmpdir(), 'lf09c-mig-'));
  const col = mkdtempSync(path.join(os.tmpdir(), 'lf09c-col-'));
  tmp.push(mig, col);
  const s = await F.consoleServer({ migrations: [{ name: 'lf9c', dir: mig }], collectionsDir: col });
  handles.push(s);
  const login = async (p) => { const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: p }); assert.equal(r.statusCode, 200, r.body); return { authorization: `Bearer ${r.json().data.accessToken}` }; };
  let n = 0;
  const call = async (h, method, url, payload) => {
    const r = await s.app.inject({ method, url, headers: { ...h, ...(method === 'GET' ? {} : { 'idempotency-key': `lf09c-${(n += 1)}-${Date.now()}` }) }, ...(payload ? { payload } : {}) });
    const j = r.json();
    return { status: r.statusCode, data: j.data, error: j.error };
  };
  const PLAN = '/api/v1/migrations/plan', DRAFT = '/api/v1/migrations/draft', APPLY = '/api/v1/migrations/apply';

  // Q3: who sees what
  const reader = await login(who.reader);
  assert.equal((await call(reader, 'GET', PLAN)).status, 404, 'no devtools:read ⇒ 404, like the console');
  const rd = await call(reader, 'POST', DRAFT, { collection: SPEC });
  assert.equal(rd.status, 404, JSON.stringify(rd.error));
  const dev = await login({ tenantCode: 'main', email: 'dev@main.local', password: 'Console-dev-2026!' });
  const dp = await call(dev, 'GET', PLAN);
  assert.equal(dp.status, 200, JSON.stringify(dp.error));
  const df = await call(dev, 'POST', DRAFT, { collection: SPEC, confirmPassword: 'Console-dev-2026!' });
  assert.deepEqual([df.status, df.error?.code, df.error?.details?.permission], [403, 'FORBIDDEN', 'devtools:write'], 'read only ⇒ FORBIDDEN naming devtools:write');

  // plan of a clean app
  const owner = await login(who.owner);
  let p = await call(owner, 'GET', PLAN);
  assert.equal(p.status, 200, JSON.stringify(p.error));
  assert.deepEqual([p.data.profile, p.data.applyAvailable, p.data.writeFilesAvailable, p.data.pending, p.data.drafts, p.data.blocked, p.data.command],
    ['dev', true, true, [], [], false, 'bizcity migrate apply']);
  // [2027-01-02 09:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes — plan / draft / collection file remind the default primary seat policy (after L-432)
  assert.deepEqual(p.data.notes.map((n) => /definePrimarySeatPolicy\(\(\) => 'tenant'\)/.test(n)), [true], 'the fixture keeps the default primary seat policy ⇒ plan reminds it');

  // step-up, then a draft that writes nothing
  const noPw = await call(owner, 'POST', DRAFT, { collection: SPEC });
  assert.deepEqual([noPw.status, noPw.error?.details?.reason], [403, 'AUTH_STEP_UP_REQUIRED']);
  const d0 = await call(owner, 'POST', DRAFT, { collection: SPEC, confirmPassword: who.owner.password });
  assert.equal(d0.status, 200, JSON.stringify(d0.error));
  assert.deepEqual([d0.data.changed, d0.data.create, d0.data.table, d0.data.refusals, d0.data.files], [true, true, 'lf9c_item', [], { draft: null, collection: null }]);
  for (const re of [/CREATE TABLE IF NOT EXISTS lf9c_item \(/, /ALTER TABLE lf9c_item ENABLE ROW LEVEL SECURITY;/, /ALTER TABLE lf9c_item FORCE ROW LEVEL SECURITY;/,
    /CREATE POLICY tenant_isolation ON lf9c_item USING \(bizcity_tenant_visible\(tenant_id\)\)/]) assert.match(d0.data.sql, re);
  // the same machine as `bizcity migrate draft`: same statements for the same declaration
  const { previewCollection, getEntity } = await import('../../platform/dist/entity/entity.js');
  const SV = await import('../dist/index.js');
  const [cli] = await SV.draftEntityMigration([previewCollection(MC.collectionInput(MC.CollectionSpec.parse(SPEC)))]);
  assert.deepEqual(d0.data.statements, cli.statements, 'console draft = CLI draft');
  assert.deepEqual(d0.data.notes, [...cli.notes, ...MC.consoleSeatNotes()], 'draft notes = the diff notes + the seat reminder'); // [2027-01-02 09:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes — plan / draft / collection file remind the default primary seat policy (after L-432)
  assert.match(d0.data.code.split('\n')[1], /^\/\/ Note: .*definePrimarySeatPolicy/, 'the collection file carries the reminder under its header');
  assert.deepEqual(readdirSync(mig), [], 'write not asked ⇒ no file');
  assert.equal(getEntity('lf9c.item'), undefined, 'a draft declares nothing in the running server (no phantom collection)');

  // dev: write the files; a second draft waits for the first
  const d1 = await call(owner, 'POST', DRAFT, { collection: SPEC, write: true });
  assert.equal(d1.status, 200, JSON.stringify(d1.error));
  assert.deepEqual(d1.data.files, { draft: '0001_draft_lf9c_item.sql.draft', collection: 'lf9c_item.collection.mjs' });
  assert.equal(readFileSync(path.join(mig, d1.data.files.draft), 'utf8'), d1.data.sql);
  assert.equal(readFileSync(path.join(col, d1.data.files.collection), 'utf8'), d1.data.code);
  assert.equal((await call(owner, 'POST', DRAFT, { collection: SPEC, write: true })).error?.details?.reason, 'MIGRATION_DRAFT_WAITING');
  p = await call(owner, 'GET', PLAN);
  assert.deepEqual(p.data.drafts.map((d) => d.file), ['0001_draft_lf9c_item.sql.draft']);
  assert.equal(p.data.planHash, d1.data.planHash);
  const ev = await q("SELECT after_data::text AS a FROM audit_logs WHERE action = 'core.migrations.draft' ORDER BY id");
  assert.equal(ev.filter((r) => r.a.includes('migration.draft')).length, 1, 'the evidence of the draft that wrote files notes migration.draft once');
  assert.ok(ev.length >= 2 && ev.every((r) => !r.a.includes(who.owner.password)), 'every draft leaves evidence; the password is never in it');

  // G10: the plan changed since it was shown ⇒ stale, nothing applied
  const shown = p.data.planHash;
  appendFileSync(path.join(mig, '0001_draft_lf9c_item.sql.draft'), '-- reviewed by a person\n');
  const stale = await call(owner, 'POST', APPLY, { planHash: shown, promote: '0001_draft_lf9c_item.sql.draft', confirm: 'lf9c_item' });
  assert.deepEqual([stale.status, stale.error?.details?.reason], [409, 'MIGRATION_PLAN_STALE']);
  assert.equal(existsSync(path.join(mig, '0001_draft_lf9c_item.sql.draft')), true, 'stale ⇒ the draft is not promoted');
  p = await call(owner, 'GET', PLAN);
  assert.notEqual(p.data.planHash, shown);
  const wrong = await call(owner, 'POST', APPLY, { planHash: p.data.planHash, promote: '0001_draft_lf9c_item.sql.draft', confirm: 'apply' });
  assert.deepEqual([wrong.status, wrong.error?.code], [400, 'VALIDATION_ERROR'], 'promote needs the table name typed');
  const ok = await call(owner, 'POST', APPLY, { planHash: p.data.planHash, promote: '0001_draft_lf9c_item.sql.draft', confirm: 'lf9c_item' });
  assert.equal(ok.status, 200, JSON.stringify(ok.error));
  assert.deepEqual([ok.data.promoted, ok.data.applied], ['0001_draft_lf9c_item.sql', ['0001_draft_lf9c_item.sql']]);
  assert.deepEqual(readdirSync(mig), ['0001_draft_lf9c_item.sql']);
  const [rls] = await q("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'lf9c_item'");
  assert.deepEqual(rls, { relrowsecurity: true, relforcerowsecurity: true });
  assert.equal((await q("SELECT has_table_privilege('oc_app', 'lf9c_item', 'INSERT') AS ok"))[0].ok, true, 'the runtime role can write the new table');
  p = await call(owner, 'GET', PLAN);
  assert.deepEqual([p.data.pending, p.data.drafts], [[], []]);

  // a hand-written DROP: plan says refused, draft and apply stop, the marker in the file (Q5) lets it through
  const drop = path.join(mig, '0002_drop_note.sql');
  writeFileSync(drop, 'ALTER TABLE lf9c_item DROP COLUMN note;\n');
  p = await call(owner, 'GET', PLAN);
  assert.deepEqual([p.data.pending.map((x) => [x.file, x.verdict]), p.data.blocked], [[['0002_drop_note.sql', 'refused']], true]);
  assert.equal((await call(owner, 'POST', DRAFT, { collection: SPEC })).error?.details?.reason, 'MIGRATION_PENDING');
  const refused = await call(owner, 'POST', APPLY, { planHash: p.data.planHash, confirm: 'apply' });
  assert.deepEqual([refused.status, refused.error?.details?.reason], [409, 'MIGRATION_DESTRUCTIVE_UNREVIEWED']);
  assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'lf9c_item' AND column_name = 'note'"))[0].n, 1, 'nothing applied');
  writeFileSync(drop, '-- bizcity:destructive-reviewed note was never used (LF-09 test)\nALTER TABLE lf9c_item DROP COLUMN note;\n');
  p = await call(owner, 'GET', PLAN);
  assert.deepEqual([p.data.pending.map((x) => x.verdict), p.data.blocked], [['reviewed'], false]);
  const applied = await call(owner, 'POST', APPLY, { planHash: p.data.planHash, confirm: 'apply' });
  assert.equal(applied.status, 200, JSON.stringify(applied.error));
  assert.deepEqual(applied.data.applied, ['0002_drop_note.sql']);
  assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'lf9c_item' AND column_name = 'note'"))[0].n, 0);

  // a declaration that leaves out a column is refused (drop-column looks like a rename), even with write: no file
  const gone = await call(owner, 'POST', DRAFT, { collection: { ...SPEC, fields: [{ name: 'body', kind: 'text', label: 'Body', optional: true }] }, write: true });
  assert.equal(gone.status, 200, JSON.stringify(gone.error));
  assert.ok(gone.data.refusals.some((r) => r.kind === 'drop-column' && r.column === 'title'), JSON.stringify(gone.data.refusals));
  assert.deepEqual([gone.data.files, readdirSync(mig).filter((f) => f.endsWith('.draft'))], [{ draft: null, collection: null }, []]);
  const add = await call(owner, 'POST', DRAFT, { collection: { ...SPEC, fields: [SPEC.fields[0], { name: 'body', kind: 'text', label: 'Body', optional: true }] } });
  assert.deepEqual([add.data.create, add.data.refusals], [false, []]);
  assert.match(add.data.statements.join('\n'), /ADD COLUMN/);

  // [2026-12-30 06:53 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — two more servers in the SAME process start (one set of actions, no "Trùng mã action"),
  //   each reads its own options per request: another collectionsDir writes there, a production server refuses apply while the dev one still offers it
  const col2 = mkdtempSync(path.join(os.tmpdir(), 'lf09c-col2-'));
  tmp.push(col2);
  const s2 = await F.consoleServer({ migrations: [{ name: 'lf9c', dir: mig }], collectionsDir: col2 });
  handles.push(s2);
  const s3 = await F.consoleServer({ profile: 'production', migrations: [{ name: 'lf9c', dir: mig }], collectionsDir: col });
  handles.push(s3);
  const on = (srv) => async (method, url, payload) => {
    const r = await srv.app.inject({ method, url, headers: { ...owner, ...(method === 'GET' ? {} : { 'idempotency-key': `lf09c2-${(n += 1)}-${Date.now()}` }) }, ...(payload ? { payload } : {}) });
    const j = r.json(); return { status: r.statusCode, data: j.data, error: j.error };
  };
  const other = { ...SPEC, key: 'lf9c.other', fields: [SPEC.fields[0]] };
  const w2 = await on(s2)('POST', DRAFT, { collection: other, write: true });
  assert.equal(w2.status, 200, JSON.stringify(w2.error));
  assert.deepEqual([existsSync(path.join(col2, 'lf9c_other.collection.mjs')), existsSync(path.join(col, 'lf9c_other.collection.mjs'))], [true, false], 'server 2 writes into its own collectionsDir');
  rmSync(path.join(mig, w2.data.files.draft));
  const p3 = await on(s3)('GET', PLAN);
  assert.equal(p3.status, 200, JSON.stringify(p3.error));
  assert.deepEqual([p3.data.profile, p3.data.applyAvailable, p3.data.writeFilesAvailable], ['production', false, false]);
  const a3 = await on(s3)('POST', APPLY, { planHash: p3.data.planHash, confirm: 'apply' });
  assert.deepEqual([a3.status, a3.error?.details?.reason], [403, 'MIGRATION_CONSOLE_DEV_ONLY']);
  const w3 = await on(s3)('POST', DRAFT, { collection: other, write: true });
  assert.equal(w3.error?.details?.reason, 'MIGRATION_CONSOLE_DEV_ONLY');
  const p1 = await call(owner, 'GET', PLAN);
  assert.deepEqual([p1.data.profile, p1.data.applyAvailable], ['dev', true], 'the first server keeps its own profile');
});
