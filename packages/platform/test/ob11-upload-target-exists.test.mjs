// [2026-12-29 08:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 hardening — the core checks the upload target record itself (third red case of LF-10 slice A):
//   a target whose docType is a registered entity (examples/lean-notes `lean.note`) accepts a file only for a record visible in the caller's tenant, even with an
//   `authorize` that always says yes. A missing id or another tenant's id ⇒ 404 and nothing written. A target whose docType is not an entity the core knows keeps
//   today's behaviour (authorize is the only check). Real Fastify (listen + fetch) + real Postgres under oc_app + real sign-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ob11-exists-'));
const url = await csdlMoi('oc_t_ob11_exists');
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
const U = await import('../dist/core/file-links-upload.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const yes = async () => true; // a careless app: authorize always says yes
let app, base, admin, tA, tB, noteA, noteB, archivedA, tok = {};
const PW = 'Chu-don-vi-2026-exists';
const upload = async (token, target, id) => {
  const fd = new FormData(); fd.set('target', target); fd.set('id', String(id));
  fd.set('file', new Blob([Buffer.from(`tệp ${target} ${id}`)], { type: 'text/plain' }), 'n.txt');
  const r = await fetch(`${base}/api/v1/files/upload`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${token}` } });
  return { status: r.status, body: await r.json() };
};
const files = async (tenant, docRef) => Number((await admin.query('SELECT count(*) n FROM document_attachments WHERE tenant_id = $1 AND doc_ref = $2', [tenant, docRef])).rows[0].n);

before(async () => {
  L.registerLeanRoles();
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...L.NOTE_ACTIONS]);
  await U.mountFileUploads(app, { targets: [
    { key: 'note', docType: 'lean.note', permission: 'documents:write', authorize: yes }, // registered entity ⇒ the core checks
    { key: 'note-noauth', docType: 'lean.note', permission: 'documents:write' }, // no authorize at all ⇒ the core still checks
    { key: 'free', docType: 'thu.khac', permission: 'documents:write', authorize: yes }, // not an entity the core knows ⇒ today's behaviour
  ] });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${app.server.address().port}`;
  if (!url) return;
  tA = await themDonVi(url, 'ex-a'); tB = await themDonVi(url, 'ex-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  for (const [id, t, email] of [[1, tA, 'chu@exa.vn'], [2, tB, 'chu@exb.vn']]) {
    await admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, await hashPassword(PW), 'owner']);
  }
  const ins = async (t, title, archived = false) => (await admin.query(`INSERT INTO lean_note (tenant_id, title, created_by${archived ? ', archived_at' : ''}) VALUES ($1, $2, 'user:1'${archived ? ', now()' : ''}) RETURNING id::text`, [t, title])).rows[0].id;
  noteA = await ins(tA, 'A'); noteB = await ins(tB, 'B'); archivedA = await ins(tA, 'A archived', true);
  const login = async (tenantCode, email) => {
    const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode, email, password: PW }) });
    assert.equal(r.status, 200); return (await r.json()).data.accessToken;
  };
  tok = { a: await login('ex-a', 'chu@exa.vn') };
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

test('entity target, authorize always true: a missing id or another tenant\'s id ⇒ 404 and nothing written', { skip }, async () => {
  const missing = '999999';
  for (const target of ['note', 'note-noauth']) {
    const m = await upload(tok.a, target, missing);
    assert.equal(m.status, 404, `${target} missing id: ${JSON.stringify(m.body)}`);
    assert.equal(m.body.error.code, 'NOT_FOUND');
    const o = await upload(tok.a, target, noteB);
    assert.equal(o.status, 404, `${target} other tenant's id: ${JSON.stringify(o.body)}`);
  }
  assert.equal(await files(tA, `lean.note:${missing}`), 0, 'no orphan attachment for a missing record');
  assert.equal(await files(tA, `lean.note:${noteB}`), 0, 'no attachment in A pointing at B\'s record');
  assert.equal(await files(tB, `lean.note:${noteB}`), 0, 'nothing written in B');
});

test('entity target: the caller\'s own record (archived or not) is accepted', { skip }, async () => {
  for (const id of [noteA, archivedA]) {
    const r = await upload(tok.a, 'note', id);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(await files(tA, `lean.note:${id}`), 1);
  }
});

test('docType that is not a registered entity: the core cannot check, authorize stays the only check (today\'s behaviour)', { skip }, async () => {
  const r = await upload(tok.a, 'free', '424242');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await files(tA, 'thu.khac:424242'), 1);
});
