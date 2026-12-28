// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:06 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05 — one step of the restart / backup / restore drill in ONE process (the core reads DATABASE_URL and
//   DB_SET_ROLE once, like a real deploy step or a real server start). argv[2] = JSON { op, … }; prints JSON { ok, data | error } and exits 0 / 1.
//   seed     deploy step as the login role: sample app (console-fixture), one note of tenant "fresh" written behind the app (must stay invisible to "main")
//   check    the running server (createServer of the sample app, DB_SET_ROLE as given): what the owner sees and may write, what the reader is refused,
//            whether a wrong password is refused, and what the runtime role sees with no tenant bound
//   export   exportInstance (pg_dump in the test container)   restore   restoreInstance into the empty DATABASE_URL   migrate   migrate({ runtimeRole })
import { createRequire } from 'node:module';
import tools from './docker-pg-tools.mjs';

const arg = JSON.parse(process.argv[2]);
const pg = createRequire(new URL('../../../platform/package.json', import.meta.url))('pg');
const S = await import('../../dist/index.js');
const url = process.env.DATABASE_URL;
const q = async (sql, args = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };

let out;
try {
  let data;
  if (arg.op === 'seed') {
    const F = await import('./console-fixture.mjs');
    await F.seedConsoleApp(url);
    const fresh = (await q("SELECT id::text FROM tenants WHERE code = 'fresh'"))[0].id;
    await q("INSERT INTO obc_note (tenant_id, title, created_by) VALUES ($1, 'fresh-only secret', 'test')", [fresh]);
    data = { seeded: true };
  } else if (arg.op === 'check') {
    const F = await import('./console-fixture.mjs');
    const s = await F.consoleServer({ console: false });
    const res = {};
    try {
      const inject = (o) => s.app.inject(o);
      const login = async (p) => {
        const r = await inject({ method: 'POST', url: '/api/v1/auth/login', payload: p });
        let code = null; try { code = r.statusCode === 200 ? null : r.json().error?.code ?? null; } catch { code = r.body.slice(0, 120); }
        return { status: r.statusCode, h: r.statusCode === 200 ? { authorization: `Bearer ${r.json().data.accessToken}` } : null, code };
      };
      const owner = await login({ tenantCode: 'main', email: 'owner@main.local', password: F.PASSWORD });
      Object.assign(res, { ownerLogin: owner.status, ownerLoginCode: owner.code });
      if (owner.h) {
        if (arg.write) res.write = (await inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...owner.h, 'idempotency-key': `lean05-${arg.write}` }, payload: { title: arg.write } })).statusCode;
        const list = await inject({ method: 'GET', url: '/api/v1/obc/notes?count=exact&limit=100', headers: owner.h });
        res.list = list.statusCode;
        if (list.statusCode === 200) { res.titles = list.json().data.data.map((r) => r.title).sort(); res.total = list.json().data.meta.total; }
        res.ownerCanWrite = (await inject({ method: 'GET', url: '/api/v1/auth/me', headers: owner.h })).json().data?.permissions?.includes('documents:write') ?? null;
      }
      const reader = await login({ tenantCode: 'main', email: 'reader@main.local', password: F.READER_PASSWORD });
      res.readerLogin = reader.status;
      if (reader.h) {
        res.readerList = (await inject({ method: 'GET', url: '/api/v1/obc/notes', headers: reader.h })).statusCode;
        res.readerWrite = (await inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...reader.h, 'idempotency-key': `lean05-r-${process.pid}` }, payload: { title: 'reader must not write' } })).statusCode;
      }
      res.wrongPassword = (await login({ tenantCode: 'main', email: 'owner@main.local', password: 'not-the-password-2026' })).status;
    } finally { await s.close(); }
    const role = process.env.DB_SET_ROLE;
    const c = new pg.Client({ connectionString: url }); await c.connect();
    try {
      const r = await c.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1', [role]);
      await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`);
      res.raw = { role, super: r.rows[0]?.rolsuper ?? null, bypassrls: r.rows[0]?.rolbypassrls ?? null, rowsWithoutTenant: (await c.query('SELECT count(*)::int n FROM obc_note')).rows[0].n };
      await c.query('ROLLBACK');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); res.raw = { role, error: e.code ?? e.message }; } finally { await c.end(); }
    data = res;
  } else if (arg.op === 'export') data = await S.exportInstance({ file: arg.file, tools });
  else if (arg.op === 'restore') data = await S.restoreInstance({ file: arg.file, tools });
  else if (arg.op === 'migrate') data = { applied: await S.migrate({ runtimeRole: arg.role }) };
  else throw new Error(`unknown op ${arg.op}`);
  out = { ok: true, data };
} catch (e) {
  out = { ok: false, error: { code: e.code ?? e.name, message: String(e.message).slice(0, 400), details: e.details ?? [] } };
}
// [2026-12-29 03:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05 — the answer goes out FIRST, then the pool closes and the process ends by itself: process.exit while a
//   pool handle is still closing crashed Node on Windows with 0xC0000409 (1 run in 5, after the JSON was lost). The unref'd timer only ends a process that would hang.
process.stdout.write(JSON.stringify(out));
process.exitCode = out.ok ? 0 : 1;
await S.closeDatabase().catch(() => {});
setTimeout(() => process.exit(process.exitCode), 5000).unref();
