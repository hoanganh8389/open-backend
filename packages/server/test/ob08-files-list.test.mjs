// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 12:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — core.files.targets + core.files.list on real Fastify + real Postgres under oc_app:
//   files off ⇒ neither route; guest 401; a reader without documents:read 403; a viewer (documents:read) sees only targets that apply to them and the
//   list read-only; another tenant's record ⇒ 404 even when the target's authorize says yes; other people's personal files never listed; owner = positive control.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob08_files_list');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const S = await import('../dist/index.js');

const OTHER = { tenantCode: 'ob08fx', email: 'owner@ob08fx.local', password: 'Ob08-files-other-2026!' };
const NEWPW = 'Ob08-files-viewer-2026!';
const noteTarget = { key: 'note', docType: 'obc.note', permission: 'documents:write', authorize: async () => true }; // authorize always yes: the core check must still stop other tenants
const secretTarget = { key: 'secret', docType: 'obc.tag', permission: 'users:write' };
const handles = [];
let who, viewer;
before(async () => {
  if (skip) return;
  who = await F.seedConsoleApp(url);
  S.registerRoles('ob08files', [{ key: 'ob08_viewer', label: 'Viewer', permissions: ['documents:read'] }]);
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { await c.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'ob08fx', 'ob08fx') ON CONFLICT DO NOTHING"); } finally { await c.end(); }
  await S.createFirstOwner({ ...OTHER, by: 'test' });
  const u = await S.addUser({ tenantCode: 'main', email: 'viewer@main.local', role: 'ob08_viewer', by: 'test' });
  viewer = { tenantCode: 'main', email: u.email, password: u.temporaryPassword };
});
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

const start = async (extra) => { const s = await F.consoleServer({ console: false, ...extra }); handles.push(s); await s.app.listen({ port: 0, host: '127.0.0.1' }); return { s, at: `http://127.0.0.1:${s.app.server.address().port}` }; };
async function login(at, p) {
  const r = await fetch(`${at}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
  assert.equal(r.status, 200, await r.clone().text());
  const d = (await r.json()).data;
  if (!d.mustChangePassword) return d.accessToken;
  const ch = await fetch(`${at}/api/v1/auth/change-password`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${d.accessToken}` }, body: JSON.stringify({ currentPassword: p.password, newPassword: NEWPW }) });
  assert.equal(ch.status, 200);
  p.password = NEWPW;
  return (await ch.json()).data.accessToken;
}
const get = async (at, p, token) => { const r = await fetch(`${at}${p}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
const upload = async (at, token, id, name) => {
  const fd = new FormData(); fd.set('target', 'note'); fd.set('id', String(id));
  fd.set('file', new Blob([Buffer.from(`ob08 ${name}`)], { type: 'text/plain' }), name);
  const r = await fetch(`${at}/api/v1/files/upload`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${token}` } });
  return { status: r.status, body: await r.json() };
};

test('files off: neither core.files.targets nor core.files.list is mounted', { skip }, async () => {
  const { s } = await start();
  for (const u of ['/api/v1/files', '/api/v1/files/targets']) assert.equal(s.app.hasRoute({ method: 'GET', url: u }), false, u);
});

test('files on: targets + list scoped by tenant and permission; personal files hidden; owner is the positive control', { skip }, async () => {
  const { s, at } = await start({ files: { uploads: [noteTarget, secretTarget], quotaBytes: 10_000_000 } });
  for (const u of ['/api/v1/files', '/api/v1/files/targets']) assert.ok(s.app.hasRoute({ method: 'GET', url: u }), u);
  const tok = { owner: await login(at, who.owner), reader: await login(at, who.reader), other: await login(at, OTHER), viewer: await login(at, viewer) };

  // guest 401, reader without documents:read 403
  for (const p of ['/api/v1/files/targets', '/api/v1/files?target=note&id=1']) {
    assert.equal((await get(at, p)).status, 401, p);
    assert.equal((await get(at, p, tok.reader)).status, 403, p);
  }

  // targets: owner sees both (can upload both); viewer only the documents target, read-only
  const tOwner = await get(at, '/api/v1/files/targets', tok.owner);
  assert.equal(tOwner.status, 200, JSON.stringify(tOwner.body));
  assert.deepEqual(tOwner.body.data.targets.map((t) => [t.key, t.canUpload]), [['note', true], ['secret', true]]);
  assert.equal(tOwner.body.data.quotaBytes, 10_000_000);
  const tViewer = await get(at, '/api/v1/files/targets', tok.viewer);
  assert.equal(tViewer.status, 200, JSON.stringify(tViewer.body));
  assert.deepEqual(tViewer.body.data.targets.map((t) => [t.key, t.canUpload]), [['note', false]]);

  // a note with two files
  const note = await fetch(`${at}/api/v1/obc/notes`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.owner}`, 'idempotency-key': 'ob08-files-list-1' }, body: JSON.stringify({ title: 'files' }) });
  assert.equal(note.status, 200);
  const id = (await note.json()).data.id;
  for (const n of ['a.txt', 'b.txt']) assert.equal((await upload(at, tok.owner, id, n)).status, 201);
  // someone's personal export on the same record: never listed
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    await c.query("INSERT INTO document_attachments (tenant_id, doc_ref, kind, file_name, size_bytes, storage_path) VALUES ((SELECT id FROM tenants WHERE code = 'main'), $1, 'list-export', 'private.csv', 5, 'x/private.csv')", [`obc.note:${id}`]);
  } finally { await c.end(); }

  const q = `/api/v1/files?target=note&id=${id}`;
  const lOwner = await get(at, q, tok.owner);
  assert.equal(lOwner.status, 200, JSON.stringify(lOwner.body));
  assert.deepEqual(lOwner.body.data.items.map((x) => x.fileName).sort(), ['a.txt', 'b.txt']);
  assert.equal(lOwner.body.data.docRef, `obc.note:${id}`);
  assert.ok(lOwner.body.data.usedBytes > 0);
  const lViewer = await get(at, q, tok.viewer);
  assert.equal(lViewer.status, 200, JSON.stringify(lViewer.body));
  assert.deepEqual(lViewer.body.data.items.map((x) => x.fileName).sort(), ['a.txt', 'b.txt']);
  assert.equal((await upload(at, tok.viewer, id, 'c.txt')).status, 403, 'viewer reads, does not upload');

  // other tenant: same id ⇒ 404 although the target's authorize says yes
  assert.equal((await get(at, q, tok.other)).status, 404);
  // viewer and a target wholly outside its rights ⇒ 403; unknown target ⇒ 400; bad id ⇒ 400; missing record ⇒ 404
  assert.equal((await get(at, '/api/v1/files?target=secret&id=1', tok.viewer)).status, 403);
  assert.equal((await get(at, '/api/v1/files?target=nope&id=1', tok.owner)).status, 400);
  assert.equal((await get(at, '/api/v1/files?target=note&id=abc', tok.owner)).status, 400);
  assert.equal((await get(at, '/api/v1/files?target=note&id=999999', tok.owner)).status, 404);

  // read-only, HTTP only: no MCP tool, not writable
  const { listActions } = await import('../../platform/dist/core/actions.js');
  for (const a of listActions().filter((x) => x.id === 'core.files.list' || x.id === 'core.files.targets')) {
    assert.equal(a.effect, 'read'); assert.equal(a.expose.mcp, false); assert.equal(a.expose.ai, 'deny');
  }
});

// [2026-12-30 01:03 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 review OB-L3 — two createServer({ files }) in one process: each lists and accepts only its own targets and quota
test('two servers in one process: each sees only its own targets and default quota, and refuses the other one\'s target', { skip }, async () => {
  const A = await start({ files: { uploads: [noteTarget], quotaBytes: 1_000_000 } });
  const B = await start({ files: { uploads: [{ key: 'tagt', docType: 'obc.tag', permission: 'documents:write' }], quotaBytes: 2_000_000 } });
  const ta = await login(A.at, who.owner); const tb = await login(B.at, who.owner);
  const [la, lb] = [await get(A.at, '/api/v1/files/targets', ta), await get(B.at, '/api/v1/files/targets', tb)];
  assert.equal(la.status, 200, JSON.stringify(la.body)); assert.equal(lb.status, 200, JSON.stringify(lb.body));
  assert.deepEqual(la.body.data.targets.map((t) => t.key), ['note']);
  assert.deepEqual(lb.body.data.targets.map((t) => t.key), ['tagt']);
  assert.equal(la.body.data.quotaBytes, 1_000_000); assert.equal(lb.body.data.quotaBytes, 2_000_000);
  const refused = await get(A.at, '/api/v1/files?target=tagt&id=1', ta);
  assert.equal(refused.status, 400); assert.equal(refused.body.error.details?.reason, 'FILE_TARGET_UNKNOWN');
  assert.equal((await get(B.at, '/api/v1/files?target=note&id=1', tb)).status, 400);
  assert.notEqual((await get(A.at, '/api/v1/files?target=note&id=1', ta)).status, 400, 'A still accepts its own target');
});

// [2026-12-30 01:16 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — one upload configuration for the upload route and the list actions: they cannot disagree
test('one upload configuration: every listed target is the one upload accepts, an undeclared one is refused by both, the shown quota is the enforced one', { skip }, async () => {
  const U = await import('../../platform/dist/core/file-links-upload.js');
  const cfg = U.resolveFileUploads({ targets: [noteTarget], quotaBytes: 40 });
  assert.equal(U.resolveFileUploads(cfg), cfg, 'a resolved configuration passes through unchanged (same targets, same quota)');
  assert.ok(Object.isFrozen(cfg));
  assert.throws(() => U.resolveFileUploads({ targets: [{ ...noteTarget, docType: 'bad' }] }), /docType/, 'one check for both: bindFileList refuses what upload refuses');
  const { at } = await start({ files: { uploads: [noteTarget], quotaBytes: 40 } });
  const tok = await login(at, who.owner);
  const listed = await get(at, '/api/v1/files/targets', tok);
  assert.equal(listed.status, 200);
  const up = async (target, id, bytes) => {
    const fd = new FormData(); fd.set('target', target); fd.set('id', id);
    fd.set('file', new Blob([Buffer.alloc(bytes, 97)], { type: 'text/plain' }), 'q.txt');
    const r = await fetch(`${at}/api/v1/files/upload`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${tok}` } });
    return { status: r.status, body: await r.json() };
  };
  for (const t of listed.body.data.targets) assert.notEqual((await up(t.key, '999999', 10)).body.error?.details?.reason, 'FILE_TARGET_UNKNOWN', t.key);
  assert.equal((await up('nope', '1', 10)).body.error?.details?.reason, 'FILE_TARGET_UNKNOWN');
  assert.equal((await get(at, '/api/v1/files?target=nope&id=1', tok)).body.error?.details?.reason, 'FILE_TARGET_UNKNOWN');
  const note = await fetch(`${at}/api/v1/obc/notes`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}`, 'idempotency-key': 'ob08-one-config-1' }, body: JSON.stringify({ title: 'quota' }) });
  const id = String((await note.json()).data.id);
  const big = await up('note', id, 4096);
  assert.equal(big.status, 413, JSON.stringify(big.body));
  assert.equal(big.body.error.code, 'FILE_QUOTA_EXCEEDED');
  assert.equal(big.body.error.details.quotaBytes, listed.body.data.quotaBytes, 'the quota shown is the quota enforced');
});
