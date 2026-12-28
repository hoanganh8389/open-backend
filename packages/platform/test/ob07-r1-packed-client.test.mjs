// [2026-12-28 07:28 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB07R1 — khách JS/TS dùng NGOÀI monorepo (rubric OB07-R1): `pnpm pack` gói @bizcity/web-shell vào thư mục tạm
//   ngoài kho, `npm install` bằng npm thường, rồi một tiến trình Node chạy TỪ thư mục đó (import theo tên gói) đăng nhập → làm mới phiên (cả tự làm mới khi vé hết hạn)
//   → tạo / đọc / sửa / lưu trữ một bản ghi trên Fastify thật + Postgres thật (vai oc_app, RLS). Gói rò import chỉ có trong workspace ⇒ đỏ (cài hỏng, import hỏng, hoặc
//   quét tĩnh thấy tên gói ngoài dependencies / peerDependencies).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { builtinModules } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const SHELL_PKG = path.join(REPO, 'packages', 'web-shell');

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob07_r1_packed');
if (url) {
  const c0 = new pg.Client({ connectionString: url }); await c0.connect();
  try {
    await c0.query(readFileSync(new URL('../../../examples/lean-notes/migrations/9201_lean_note.sql', import.meta.url), 'utf8'));
    await c0.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app');
  } finally { await c0.end(); }
}
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { mountOpenApi } = await import('../dist/core/openapi.js');
const { signSession } = await import('../dist/core/security/tokens.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const PW = 'Chu-don-vi-P-2026';
let app, admin, base, t, dir, pkgDir, tarball;

/** Every bare specifier imported by the installed package's dist must be a Node builtin, the package itself, or a declared (peer) dependency. */
function undeclaredImports(root) {
  const pj = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ok = new Set([pj.name, ...Object.keys(pj.dependencies ?? {}), ...Object.keys(pj.peerDependencies ?? {}), ...Object.keys(pj.optionalDependencies ?? {})]);
  const builtin = new Set(builtinModules);
  const bad = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!f.endsWith('.js')) continue;
      const src = readFileSync(p, 'utf8');
      // tsc output: static import / export … from at line start, side-effect import, dynamic import('…')
      for (const m of src.matchAll(/^\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm)) {
        const s = m[1] ?? m[2] ?? m[3];
        if (s.startsWith('.') || s.startsWith('/') || s.startsWith('node:')) continue;
        const name = s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0];
        if (!builtin.has(name) && !ok.has(name)) bad.push(`${path.relative(root, p)} → ${s}`);
      }
    }
  };
  walk(path.join(root, 'dist'));
  return bad;
}

before(async () => {
  // 1) gói + cài ngoài kho (C:\…\Temp, không phải cây D:\projects\…), bằng npm thường, không mạng, không lockfile của workspace
  dir = mkdtempSync(path.join(tmpdir(), 'ob07r1-'));
  assert.equal(path.resolve(dir).toLowerCase().startsWith(path.resolve(REPO).toLowerCase()), false, 'thư mục tạm phải ngoài kho');
  await run('pnpm', ['pack', '--pack-destination', dir], { cwd: SHELL_PKG, shell: process.platform === 'win32' });
  tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  assert.ok(tarball, 'pnpm pack ra tệp .tgz');
  pkgDir = path.join(dir, 'app');
  mkdirSync(pkgDir);
  writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'ob07r1-outside', private: true, type: 'module' }));
  await run('npm', ['install', path.join(dir, tarball), '--no-audit', '--no-fund', '--ignore-scripts', '--no-package-lock', '--offline'], { cwd: pkgDir, shell: process.platform === 'win32' });
  writeFileSync(path.join(pkgDir, 'client.mjs'), CLIENT);

  // 2) máy chủ thật
  L.registerLeanRoles();
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS]);
  mountActions(app, L.NOTE_ACTIONS);
  mountOpenApi(app);
  base = await app.listen({ port: 0, host: '127.0.0.1' });
  if (!url) return;
  t = await themDonVi(url, 'pack-a');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  await admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES (1, $1, $2, $2, $3, $4, now())', [t, 'chu@pack.vn', await hashPassword(PW), 'owner']);
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); if (dir) rmSync(dir, { recursive: true, force: true }); });

// Chạy trong thư mục ngoài kho; chỉ import theo TÊN GÓI (giải từ node_modules của thư mục đó).
const CLIENT = `
import { createClient, isApiError } from '@bizcity/web-shell/api-client';
const { BASE, PW, EXPIRED, REFRESH } = process.env;
const out = {};
const api = createClient({ base: BASE });
const s = await api.login({ tenantCode: 'pack-a', email: 'chu@pack.vn', password: PW });
out.loggedIn = typeof s.accessToken === 'string' && typeof s.refreshToken === 'string';
const s2 = await api.refresh();
out.rotated = s2.refreshToken !== s.refreshToken && api.token() === s2.accessToken;
const n = await api.call('lean.note.create', { title: 'Từ ngoài kho' }, { idempotencyKey: 'ob07r1-note-0001' });
out.created = n.title;
out.read = (await api.call('lean.note.get', { id: n.id })).title;
out.updated = (await api.call('lean.note.update', { id: n.id, title: 'Đã sửa' })).title;
await api.call('lean.note.archive', { id: n.id });
out.id = n.id;
// vé truy cập đã hết hạn + vé làm mới ⇒ SDK tự làm mới một lần rồi gọi
const sessions = [];
const auto = createClient({ base: BASE, token: EXPIRED, refreshToken: REFRESH, onSession: (x) => sessions.push(!!x) });
out.autoList = (await auto.list('lean.note.list', { limit: 5 })).items.length >= 0;
out.autoRefreshed = sessions.length === 1 && sessions[0] === true && auto.token() !== EXPIRED;
try { await api.call('lean.note.get', { id: '999999' }); } catch (e) { out.typedError = isApiError(e, 'NOT_FOUND') && e.status === 404; }
await api.logout();
out.loggedOut = api.token() === undefined;
console.log(JSON.stringify(out));
`;

test('gói phát hành: không import tên gói ngoài dependencies / peerDependencies (không rò workspace)', async () => {
  const installed = path.join(pkgDir, 'node_modules', '@bizcity', 'web-shell');
  const pj = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8'));
  assert.equal(JSON.stringify(pj).includes('workspace:'), false, 'không còn giao thức workspace:');
  assert.deepEqual(undeclaredImports(installed), []);
  assert.equal(pj.peerDependenciesMeta?.react?.optional, true, 'react là peer tuỳ chọn');
  let react = true; try { statSync(path.join(pkgDir, 'node_modules', 'react')); } catch { react = false; }
  assert.equal(react, false, 'npm không kéo react vào dự án chỉ dùng api-client');
});

test('ngoài kho: đăng nhập → làm mới → tạo / đọc / sửa / lưu trữ → tự làm mới khi vé hết hạn → đăng xuất (HTTP + Postgres thật)', { skip }, async () => {
  // một phiên khác để thử tự làm mới: vé truy cập hết hạn, vé làm mới còn dùng được
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: 'pack-a', email: 'chu@pack.vn', password: PW, refreshTransport: 'body' }) });
  assert.equal(r.status, 200);
  const s = (await r.json()).data;
  assert.equal(typeof s.refreshToken, 'string', 'vé làm mới ở thân');
  const c = JSON.parse(Buffer.from(s.accessToken.split('.')[1], 'base64url').toString('utf8'));
  const expired = await signSession({ sub: c.sub, tid: c.tid, role: c.role, name: c.name, sv: c.sv, ...(c.perms ? { perms: c.perms } : {}), ...(c.ssn ? { ssn: c.ssn } : {}) }, { expiresAtSec: Math.floor(Date.now() / 1000) - 60 });

  const { stdout } = await run(process.execPath, ['client.mjs'], { cwd: pkgDir, env: { ...process.env, BASE: base, PW, EXPIRED: expired, REFRESH: s.refreshToken, NODE_PATH: '' } });
  const out = JSON.parse(stdout.trim().split('\n').pop());
  assert.deepEqual({ ...out, id: undefined }, {
    loggedIn: true, rotated: true, created: 'Từ ngoài kho', read: 'Từ ngoài kho', updated: 'Đã sửa', id: undefined,
    autoList: true, autoRefreshed: true, typedError: true, loggedOut: true,
  });
  const row = (await admin.query('SELECT title, archived_at IS NOT NULL AS archived FROM lean_note WHERE tenant_id = $1 AND id = $2', [t, out.id])).rows[0];
  assert.deepEqual(row, { title: 'Đã sửa', archived: true }, 'bản ghi thật trong Postgres');
});
