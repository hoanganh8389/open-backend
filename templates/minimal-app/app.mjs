// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-04 06:40 PM Johnny Chu - Chu Hoàng Anh] TPL-0.1 — minimal-app: the RUNNING app (dev only): migrations, workspace, dev user + key, actions over REST, readiness.
/**
 *   process.env.DATABASE_URL = …; process.env.DB_SET_ROLE = 'mn_app';   // BEFORE importing this file (the core reads env at load)
 *   const { app, key, tenantId } = await buildApp({ web: true });
 *
 * Safety: the session runs as DB_SET_ROLE (no superuser, no RLS bypass) and readiness says "not ready" otherwise; migrations are additive;
 * workspaces and the dev user are created over the admin connection; login = one dev key per start, only on 127.0.0.1. Not a production login.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { core, coreRoot, fromCore } from './core.mjs';

process.env.DATA_DIR ??= path.join(tmpdir(), 'opensilk-minimal-app');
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
const { listActions } = await import(P('core/actions.js'));
const { Item } = await import('./module.mjs');
// [2026-12-04 07:40 PM Johnny Chu - Chu Hoàng Anh] DX-P1A-6 — drop-in modules (same core lifecycle as personal-assets): only those in modules.lock.json, hash re-checked before import
const { installModules } = await import(P('core/module-lifecycle.js'));
// [2026-12-05 08:40 PM Johnny Chu - Chu Hoàng Anh] DT-UI-2 — action chỉ đọc core.trust.summary: phép kiểm kỹ thuật của lõi + lượt có mã bằng chứng (Dual Trust UI, docs/ui/DUAL-TRUST.md D-DT-5)
const { TRUST_ACTIONS } = await import(P('core/trust-summary.js'));
const { loadLockedModules } = await import('./modules.mjs');

export const APP_ROLE = process.env.DB_SET_ROLE ?? 'mn_app';
if (!/^[a-z_][a-z0-9_]*$/.test(APP_ROLE)) throw new Error(`DB_SET_ROLE "${APP_ROLE}" is not a valid role name`);
// [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — core.meta.* + core.module.* are mounted by createServer itself
export const ACTIONS = [...Object.values(Item.actions)];

const admin = async (fn) => { const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); try { return await fn(c); } finally { await c.end(); } };

/** Schema: core + this app (additive); the app role (NOLOGIN, no RLS bypass) gets DML. */
export async function migrate(log = () => {}) {
  const sources = [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, { name: 'minimal-app', dir: path.join(here, 'migrations') }];
  registerMigrationSources(sources); // [2026-12-06 02:10 AM Johnny Chu - Chu Hoàng Anh] L-169 — chẩn đoán L1 kiểm đúng nguồn này
  await runMigrations(log, { sources });
  await admin(async (c) => {
    await c.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS', '${APP_ROLE}'); END IF; END $$`)
      .catch((e) => { if (e.code !== '23505' && e.code !== '42710') throw e; });
    await c.query(`GRANT ${APP_ROLE} TO CURRENT_USER`).catch(() => {}); // superuser: no-op; owner role: allows SET ROLE
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`);
  });
}
const workspace = (code, name) => admin(async (c) => String((await c.query('SELECT id FROM tenants WHERE code = $1', [code])).rows[0]?.id
  ?? (await c.query('INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), $1, $2) RETURNING id', [code, name])).rows[0].id));
// password_hash 'x' is not a valid hash ⇒ nobody can log in with a password; the dev key is the only way in
const user = (tenantId, email, fullName) => admin(async (c) => String((await c.query('SELECT id FROM users WHERE tenant_id = $1 AND email = $2', [tenantId, email])).rows[0]?.id
  ?? (await c.query("INSERT INTO users (tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, 'x', 'owner', true) RETURNING id", [tenantId, email, fullName])).rows[0].id));

/**
 * [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — this app's own readiness checks, run by the core inside GET /api/v1/system/health/ready
 * (reported as checks['app:schema'], checks['app:rls']); database, migrations, grants and RLS fail-closed are the core's checks.
 */
export const READINESS_CHECKS = [
  { name: 'schema', async run() {
    const r = (await sql`SELECT to_regclass('public.mn_items') IS NOT NULL AS has_table`.execute(db)).rows[0];
    return r.has_table ? { ok: true } : { ok: false, detail: 'table mn_items missing — run migrations' };
  } },
  { name: 'rls', async run() {
    const r = (await sql`SELECT r.rolsuper, r.rolbypassrls, current_user AS role FROM pg_roles r WHERE r.rolname = current_user`.execute(db)).rows[0];
    return !r.rolsuper && !r.rolbypassrls ? { ok: true } : { ok: false, detail: `role ${r.role} bypasses RLS — set DB_SET_ROLE to a non-superuser role` };
  } },
];

// Static page: a FIXED list of files (no directory browsing); web-shell + shared page frame + React come from the core checkout.
const UMD = (pkg, f) => path.join(coreRoot, 'node_modules', '.pnpm', pkg === 'react' ? 'react@18.3.1' : 'react-dom@18.3.1_react@18.3.1', 'node_modules', pkg, 'umd', f);
const WEB = {
  '/': [path.join(here, 'web', 'index.html'), 'text/html; charset=utf-8'],
  '/main.mjs': [path.join(here, 'web', 'main.mjs'), 'text/javascript'],
  '/shell.css': [path.join(coreRoot, 'examples', 'web', 'app.css'), 'text/css'],
  '/vendor/react.js': [UMD('react', 'react.development.js'), 'text/javascript'],
  '/vendor/react-dom.js': [UMD('react-dom', 'react-dom.development.js'), 'text/javascript'],
  '/vendor/react.mjs': [path.join(coreRoot, 'examples', 'web', 'vendor', 'react.mjs'), 'text/javascript'],
  '/vendor/jsx-runtime.mjs': [path.join(coreRoot, 'examples', 'web', 'vendor', 'jsx-runtime.mjs'), 'text/javascript'],
  '/vendor/react-dom-client.mjs': [path.join(coreRoot, 'examples', 'web', 'vendor', 'react-dom-client.mjs'), 'text/javascript'],
};
const WS = /^[a-z][a-z0-9-]*\.js$/; // web-shell file names only: no dot-dot, no slash

export async function buildApp({ log = () => {}, tenantCode = 'demo', web = false, modules = true } = {}) {
  await migrate(log);
  // locked modules ⇒ core installModules (dependency order, migrations into mod_<key> as mod_<key>_owner, module_registry + hash); a failing module is reported, not fatal
  const mods = modules ? await loadLockedModules({ log }) : { loaded: [], skipped: [] };
  const installed = await installModules(mods.loaded, { by: 'minimal-app dev', log, connectionString: process.env.DATABASE_URL });
  for (const e of installed.errors) { const k = e.split(':')[0]; mods.skipped.push({ key: k, reason: e }); log(`module ${k}: NOT INSTALLED — ${e}`); }
  const okMods = mods.loaded.filter((m) => !installed.errors.some((e) => e.startsWith(`${m.manifest.key}:`)));
  const tenantId = await workspace(tenantCode, 'Workspace demo');
  const ownerId = await user(tenantId, `owner@${tenantCode}.invalid`, 'Chủ workspace (dev)');
  const auth = { tenantId, actor: `user:${ownerId}`, actorName: 'Chủ workspace (dev)', kind: 'user', role: 'owner', permissions: rolePermissions('owner') };
  const key = `mn_${randomBytes(18).toString('hex')}`;
  registerApiKeyResolver({ prefix: 'mn_', async resolve(_req, k) { return k === key ? auth : null; } });

  // [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — the core assembles the server: context, auth, errors, actions (+ core.meta.* / core.module.*), health and
  //   readiness (READINESS_CHECKS ⇒ checks['app:…'], healthInfo ⇒ the module list in data.modules). Routes outside actions (route list, page, web-shell) go in extend.
  let server;
  const moduleList = () => ({ ...Object.fromEntries(Object.entries(server?.status().modules ?? {}).map(([k, v]) => [k, v.startsWith('loaded') ? 'loaded' : v])),
    ...Object.fromEntries(mods.skipped.map((x) => [x.key, `skipped: ${x.reason}`])) });
  server = await createServer({
    modules: okMods,
    actions: [...ACTIONS, ...TRUST_ACTIONS],
    migrations: [{ name: 'minimal-app', dir: path.join(here, 'migrations') }],
    readinessChecks: READINESS_CHECKS,
    healthInfo: () => ({ modules: moduleList() }),
    service: 'minimal-app',
    extend(app) {
      // the page asks which actions exist and where: every HTTP action the core mounted
      app.get('/app/routes', async () => Object.fromEntries(listActions().filter((a) => a.expose?.http).map((a) => [a.id, { method: a.expose.http.method, path: a.expose.http.path, write: a.effect === 'write' }])));
      if (web) {
        for (const [url, [file, type]] of Object.entries(WEB)) app.get(url, async (_req, reply) => {
          let body = readFileSync(file, 'utf8');
          if (url === '/') body = body.replace('__APP_KEY__', key);
          return reply.type(type).header('cache-control', 'no-store').send(body);
        });
        app.get('/web-shell/:file', async (req, reply) => {
          if (!WS.test(req.params.file)) return reply.code(404).send('');
          try { return reply.type('text/javascript').header('cache-control', 'no-store').send(readFileSync(path.join(coreRoot, 'packages', 'web-shell', 'dist', req.params.file), 'utf8')); }
          catch { return reply.code(404).send(''); }
        });
      }
    },
  });
  return { server, app: server.app, key, auth, tenantId, ownerId, db, modules: { loaded: okMods.map((m) => m.manifest.key), skipped: mods.skipped, installReport: installed } };
}
