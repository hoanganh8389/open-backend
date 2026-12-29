// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-03 07:38 PM Johnny Chu - Chu Hoàng Anh] DX-P0 — the RUNNING app of personal-assets (dev only): migrations, workspace, dev user + key, actions over REST, readiness.
/**
 *   process.env.DATABASE_URL = …; process.env.DB_SET_ROLE = 'pa_app';   // BEFORE importing this file (the core reads env at load)
 *   const { app, routes, key, tenantId } = await buildPersonalAssetsApp({ seed: true });
 *
 * Safety (spec §2.1, §4.2):
 *   - The server role must NOT bypass RLS: the app connects through DB_SET_ROLE (non-superuser). /api/v1/system/health/ready reports not ready
 *     when the session can bypass RLS, instead of claiming "ready".
 *   - Migrations are additive and run with the connection's own (DDL) rights, before any request; the app role gets DML on the app table only.
 *   - Seed = the synthetic fixtures, written through the entity's own create action (same validation, activity log, idempotency), ONLY when
 *     the dev workspace has no asset yet. Never into another workspace.
 *   - Login = one dev key generated per start, put into the page served on 127.0.0.1. Not a production login.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { core, fromCore } from './core.mjs'; // TPL-5: the core is located by core.mjs

process.env.DATA_DIR ??= path.join(tmpdir(), 'opensilk-personal-assets');
const here = path.dirname(fileURLToPath(import.meta.url));
const P = (f) => core(`platform/dist/${f}`);
const { sql } = await import('./deps.mjs');
// [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — quyết định (a) của chủ dự án 2026-12-29: app chạy trên createServer của lõi (không tự dựng Fastify, không tự gắn health/ready)
const { createServer } = await import(core('server/dist/index.js'));
const pg = (await fromCore('pg')).default;
const { runMigrations, registerMigrationSources } = await import(P('db/migrate.js'));
const { PLATFORM_MIGRATIONS_DIR } = await import(P('db/paths.js'));
const { db } = await import(P('db/client.js'));
const { registerApiKeyResolver, rolePermissions } = await import(P('core/auth.js'));
const { runAction, listActions } = await import(P('core/actions.js'));
const { Asset } = await import('./module.mjs');
const { mountWeb } = await import('./serve.mjs');
// [2026-12-03 08:38 PM Johnny Chu - Chu Hoàng Anh] DX-P1 — drop-in modules: only those in modules.lock.json, hash re-checked before import (modules.mjs); core lifecycle installs / gates them
const { installModules } = await import(P('core/module-lifecycle.js'));
// [2026-12-05 08:40 PM Johnny Chu - Chu Hoàng Anh] DT-UI-2 — action chỉ đọc core.trust.summary: phép kiểm kỹ thuật của lõi + lượt có mã bằng chứng (Dual Trust UI, docs/ui/DUAL-TRUST.md D-DT-5)
const { TRUST_ACTIONS, registerTrustProbes } = await import(P('core/trust-summary.js'));
// [2026-12-06 06:50 AM Johnny Chu - Chu Hoàng Anh] DT-UI-4 — phép kiểm NGHIỆP VỤ của app cho Trung tâm tin cậy: số tài sản và tổng giá mua khớp tổng từng bản ghi
const { totalsProbe } = await import('./trust.mjs');
// [2026-12-06 12:15 AM Johnny Chu - Chu Hoàng Anh] DT-UI-5 — biên nhận thiết lập (t05): action chỉ đọc core.setup.receipt; app khai nơi đọc approval.json / modules.lock.json / bizcity.template.lock.json
const { SETUP_ACTIONS, registerSetupSources } = await import(P('core/setup-receipt.js'));
const { loadLockedModules } = await import('./modules.mjs');

export const MIGRATIONS_DIR = path.join(here, 'migrations');
export const APP_ROLE = process.env.DB_SET_ROLE ?? 'pa_app';
if (!/^[a-z_][a-z0-9_]*$/.test(APP_ROLE)) throw new Error(`DB_SET_ROLE "${APP_ROLE}" is not a valid role name`);
// [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — core.meta.* + core.module.* are mounted by createServer itself
export const ACTIONS = [...Object.values(Asset.actions)];
export const fixtures = () => JSON.parse(readFileSync(path.join(here, 'fixtures.json'), 'utf8'));

/** Schema: core + this app (additive). Then the app role (NOLOGIN, no RLS bypass) gets DML on the tables it needs. */
export async function migrate(log = () => {}) {
  const sources = [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, { name: 'personal-assets', dir: MIGRATIONS_DIR }];
  registerMigrationSources(sources); // [2026-12-06 02:10 AM Johnny Chu - Chu Hoàng Anh] L-169 — chẩn đoán L1 kiểm đúng nguồn này
  await runMigrations(log, { sources });
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  try {
    await c.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS', '${APP_ROLE}'); END IF; END $$`)
      .catch((e) => { if (e.code !== '23505' && e.code !== '42710') throw e; });
    await c.query(`GRANT ${APP_ROLE} TO CURRENT_USER`).catch(() => {}); // superuser: no-op; owner role: allows SET ROLE
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`);
  } finally { await c.end(); }
}

/** Workspaces and dev users are created over the ADMIN connection: the app role is bound by RLS on core tables and has no tenant context here. */
async function admin(fn) {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const workspace = (code, name) => admin(async (c) => String((await c.query('SELECT id FROM tenants WHERE code = $1', [code])).rows[0]?.id
  ?? (await c.query('INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), $1, $2) RETURNING id', [code, name])).rows[0].id));
// password_hash 'x' is not a valid hash ⇒ nobody can log in with a password; the dev key is the only way in
const user = (tenantId, email, fullName, role) => admin(async (c) => String((await c.query('SELECT id FROM users WHERE tenant_id = $1 AND email = $2', [tenantId, email])).rows[0]?.id
  ?? (await c.query("INSERT INTO users (tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, 'x', $4, true) RETURNING id", [tenantId, email, fullName, role])).rows[0].id));
export const ownerAuth = (tenantId, userId) => ({ tenantId, actor: `user:${userId}`, actorName: 'Chủ workspace (dev)', kind: 'user', role: 'owner', permissions: rolePermissions('owner') });

/** Seed the synthetic fixtures into an EMPTY workspace through the real create action. Returns the number written (0 = already had data). */
export async function seedIfEmpty(tenantId, auth) {
  // checked over the admin connection: under the app role without a tenant context RLS hides every row ⇒ "empty" every time ⇒ duplicate seed on each restart
  if (await admin(async (c) => (await c.query('SELECT EXISTS (SELECT 1 FROM pa_assets WHERE tenant_id = $1) AS has', [tenantId])).rows[0].has)) return 0;
  const rows = fixtures().assets;
  let i = 0;
  for (const r of rows) await runAction(Asset.actions.create, r, { auth, requestId: `seed-${++i}`, idempotencyKey: `seed-${tenantId}-${i}` });
  return rows.length;
}

/**
 * [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — this app's own readiness checks, run by the core inside GET /api/v1/system/health/ready
 * (reported as checks['app:schema'], checks['app:rls']); database, migrations, grants and RLS fail-closed are the core's checks.
 */
export const READINESS_CHECKS = [
  { name: 'schema', async run() {
    const r = (await sql`SELECT to_regclass('public.pa_assets') IS NOT NULL AS has_table`.execute(db)).rows[0];
    return r.has_table ? { ok: true } : { ok: false, detail: 'table pa_assets missing — run migrations' };
  } },
  { name: 'rls', async run() {
    const r = (await sql`SELECT r.rolsuper, r.rolbypassrls, current_user AS role FROM pg_roles r WHERE r.rolname = current_user`.execute(db)).rows[0];
    return !r.rolsuper && !r.rolbypassrls ? { ok: true } : { ok: false, detail: `role ${r.role} bypasses RLS — set DB_SET_ROLE to a non-superuser role` };
  } },
];

export async function buildPersonalAssetsApp({ log = () => {}, seed = true, tenantCode = 'demo', web = false, extraWorkspaces = [], modules = true } = {}) {
  await migrate(log);
  // DX-P1: locked modules ⇒ core installModules (dependency order, migrations into mod_<key> as mod_<key>_owner, module_registry + hash); a failing module is reported, not fatal
  const mods = modules ? await loadLockedModules({ log }) : { loaded: [], skipped: [] };
  const installed = await installModules(mods.loaded, { by: 'personal-assets dev', log, connectionString: process.env.DATABASE_URL });
  for (const e of installed.errors) { const k = e.split(':')[0]; mods.skipped.push({ key: k, reason: e }); log(`module ${k}: NOT INSTALLED — ${e}`); }
  const okMods = mods.loaded.filter((m) => !installed.errors.some((e) => e.startsWith(`${m.manifest.key}:`)));
  registerTrustProbes([totalsProbe]);
  const jsonOrNull = (f) => () => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  registerSetupSources({ approval: jsonOrNull(process.env.PA_APPROVALS ?? path.join(here, 'approval.json')), modules: jsonOrNull(process.env.PA_MODULES_LOCK ?? path.join(here, 'modules.lock.json')), template: jsonOrNull(path.join(here, 'bizcity.template.lock.json')) });
  const tenantId = await workspace(tenantCode, 'Workspace demo');
  const ownerId = await user(tenantId, `owner@${tenantCode}.invalid`, 'Chủ workspace (dev)', 'owner');
  const auth = ownerAuth(tenantId, ownerId);
  const seeded = seed ? await seedIfEmpty(tenantId, auth) : 0;
  const others = {};
  for (const code of extraWorkspaces) { const t = await workspace(code, `Workspace ${code}`); others[code] = { tenantId: t, userId: await user(t, `owner@${code}.invalid`, `Chủ ${code}`, 'owner') }; }

  const key = `pa_${randomBytes(18).toString('hex')}`;
  const keys = new Map([[key, auth]]);
  registerApiKeyResolver({ prefix: 'pa_', async resolve(_req, k) { return keys.get(k) ?? null; } });
  /** Extra dev keys for tests (other workspace, read-only viewer). */
  const issueKey = (a) => { const k = `pa_${randomBytes(18).toString('hex')}`; keys.set(k, a); return k; };

  // [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — the core assembles the server: context, auth, errors, actions (+ core.meta.* / core.module.*), health and readiness
  //   (READINESS_CHECKS ⇒ checks['app:…'], healthInfo ⇒ the module list in data.modules). Routes outside actions (route list, page, web-shell) go in extend.
  let server;
  const moduleList = () => ({ ...Object.fromEntries(Object.entries(server?.status().modules ?? {}).map(([k, v]) => [k, v.startsWith('loaded') ? 'loaded' : v])),
    ...Object.fromEntries(mods.skipped.map((s) => [s.key, `skipped: ${s.reason}`])) });
  server = await createServer({
    modules: okMods,
    actions: [...ACTIONS, ...TRUST_ACTIONS, ...SETUP_ACTIONS],
    migrations: [{ name: 'personal-assets', dir: MIGRATIONS_DIR }],
    readinessChecks: READINESS_CHECKS,
    healthInfo: () => ({ modules: moduleList() }),
    service: 'personal-assets',
    extend(app) {
      app.get('/pa/routes', async () => routes());
      if (web) mountWeb(app, { mode: 'app', key });
    },
  });
  return { server, app: server.app, routes: routes(), key, issueKey, tenantId, ownerId, seeded, others, db, modules: { loaded: okMods.map((m) => m.manifest.key), skipped: mods.skipped, installReport: installed } };
}

/** Every HTTP action the core mounted: the page asks which actions exist and where. */
const routes = () => Object.fromEntries(listActions().filter((a) => a.expose?.http).map((a) => [a.id, { method: a.expose.http.method, path: a.expose.http.path, write: a.effect === 'write' }]));
