// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 06:31 PM Johnny Chu - Chu Hoàng Anh] OB-L1 OB08-R3 G7 — core.evidence.list (owner approved G7 "evidence list only" 2026-12-30), Fastify + Postgres as oc_app:
//   devtools:read only (a reader ⇒ FORBIDDEN); the tenant's rows only (rows of another tenant never show, not even when filtered by their actor / action);
//   same fields as core.evidence.get without `changes` (a value written in a note is in get, never in list); filters action / actor / ok / from / to;
//   pages by chain sequence, newest first, nextCursor until the end, no row twice, none missing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob08_evidence_list');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
const pg = (await import('node:module')).createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const q = async (text, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };

test('evidence list: permission, tenant isolation, no changes, filters, paging by chain sequence', { skip, timeout: 180_000 }, async () => {
  const who = await F.seedConsoleApp(url);
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  const login = async (p) => { const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: p }); assert.equal(r.statusCode, 200, r.body); return { authorization: `Bearer ${r.json().data.accessToken}` }; };
  const owner = await login(who.owner);
  const get = async (h, path) => { const r = await s.app.inject({ method: 'GET', url: path, headers: h }); const j = r.json(); return { status: r.statusCode, data: j.data, error: j.error, body: r.body }; };

  // real evidence of the main tenant: three note writes, one of them carries a marker in its body
  const SECRET = 'evidence-list-body-marker-7731';
  for (const [i, body] of [['1', 'plain'], ['2', SECRET], ['3', 'plain']]) {
    const r = await s.app.inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...owner, 'idempotency-key': `evl-note-${i}-${Date.now()}` }, payload: { title: `Note ${i}`, body } });
    assert.equal(r.statusCode, 200, r.body);
  }
  // the other tenant: rows written straight to its chain (the trigger numbers them)
  const [fresh] = await q("SELECT id FROM tenants WHERE code = 'fresh'");
  for (let i = 0; i < 3; i += 1) {
    await q("INSERT INTO audit_logs (tenant_id, actor, action, object_type, object_id, after_data) VALUES ($1, 'user:999999', 'obc.note.create', 'obc_note', $2, $3)",
      [fresh.id, String(i), JSON.stringify({ other: 'fresh-tenant-row' })]);
  }

  // permission: devtools:read; someone who may read documents (and so core.evidence.get) but not devtools is refused
  const { registerRoles } = await import('../../platform/dist/core/roles.js');
  const { hashPassword } = await import('../../platform/dist/core/security/password.js');
  registerRoles('evl', [{ key: 'evl_docs', label: 'Documents reader', permissions: ['documents:read'] }]);
  await q("INSERT INTO users (tenant_id, email, full_name, password_hash, role, password_set_at, must_change_password, invited_by) SELECT id, 'docs@main.local', 'Docs', $1, 'evl_docs', now(), false, 'test' FROM tenants WHERE code = 'main'",
    [await hashPassword('Evidence-docs-2026!')]);
  const docs = await login({ tenantCode: 'main', email: 'docs@main.local', password: 'Evidence-docs-2026!' });
  const denied = await get(docs, '/api/v1/evidence');
  assert.deepEqual([denied.status, denied.error?.code], [403, 'FORBIDDEN'], denied.body);
  const reader = await login(who.reader);
  assert.equal((await get(reader, '/api/v1/evidence')).status, 403);

  // the list: this tenant only, newest first, no `changes`, the marker never shows
  const all = await get(owner, '/api/v1/evidence?limit=200');
  assert.equal(all.status, 200, all.body);
  const mine = (await q("SELECT count(*)::int AS n FROM audit_logs WHERE tenant_id = (SELECT id FROM tenants WHERE code = 'main') AND chain_seq IS NOT NULL"))[0].n;
  assert.equal(all.data.items.length, mine, 'every chained row of the tenant, nothing more');
  assert.equal(all.data.nextCursor, null);
  assert.ok(!all.body.includes('fresh-tenant-row') && !all.body.includes('user:999999'), 'rows of another tenant never show');
  assert.ok(all.data.items.every((x) => !('changes' in x)), 'no before / after in the list');
  assert.ok(!all.body.includes(SECRET), 'the written value is not in the list');
  const seqs = all.data.items.map((x) => Number(x.chain.seq));
  assert.deepEqual(seqs, [...seqs].sort((a, b) => b - a), 'newest first by chain sequence');
  const notes = all.data.items.filter((x) => x.action === 'obc.note.create');
  assert.equal(notes.length, 3);
  for (const x of notes) {
    const one = await get(owner, `/api/v1/evidence/${x.id}`);
    const { changes, ...rest } = one.data;
    assert.deepEqual(x, rest, 'each list row = core.evidence.get without changes');
    assert.ok(changes !== undefined);
  }
  assert.ok(notes.every((x) => x.verify.hashValid === true && x.verify.linked === true));
  assert.ok((await Promise.all(notes.map((x) => get(owner, `/api/v1/evidence/${x.id}`)))).some((r) => r.body.includes(SECRET)), 'the value stays reachable through get');

  // filters
  const byAction = await get(owner, '/api/v1/evidence?action=obc.note.create');
  assert.deepEqual(byAction.data.items.map((x) => x.id), notes.map((x) => x.id), 'action filter; the other tenant\'s rows with the same action stay hidden');
  const actor = notes[0].actor.id;
  assert.ok((await get(owner, `/api/v1/evidence?actor=${encodeURIComponent(actor)}`)).data.items.every((x) => x.actor.id === actor));
  assert.deepEqual((await get(owner, '/api/v1/evidence?actor=user%3A999999')).data.items, [], 'another tenant\'s actor ⇒ nothing');
  assert.ok((await get(owner, '/api/v1/evidence?ok=true')).data.items.length >= 3);
  assert.ok((await get(owner, '/api/v1/evidence?ok=false')).data.items.every((x) => x.result.ok === false), '"false" is false (queryBool, not z.coerce.boolean)');
  const newest = all.data.items[0].at;
  assert.deepEqual((await get(owner, `/api/v1/evidence?from=${encodeURIComponent(new Date(Date.parse(newest) + 1).toISOString())}`)).data.items, [], 'from is inclusive of later rows only');
  assert.equal((await get(owner, `/api/v1/evidence?to=${encodeURIComponent(newest)}`)).data.items.some((x) => x.at === newest), false, 'to is exclusive');
  assert.equal((await get(owner, `/api/v1/evidence?from=${encodeURIComponent(newest)}&to=2000-01-01`)).status, 400, 'from after to ⇒ validation');
  assert.equal((await get(owner, '/api/v1/evidence?cursor=abc')).status, 400);

  // paging: limit 2, follow nextCursor to the end; same rows, same order, none twice
  const paged = [];
  let cursor = null;
  for (let i = 0; i < 100; i += 1) {
    const p = await get(owner, `/api/v1/evidence?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(p.status, 200, p.body);
    assert.ok(p.data.items.length <= 2);
    paged.push(...p.data.items.map((x) => x.id));
    cursor = p.data.nextCursor;
    if (!cursor) break;
  }
  assert.deepEqual(paged, all.data.items.map((x) => x.id));

  // the route is a console read: not an MCP tool, not for AI
  const ops = (await get(owner, '/api/v1/openapi.json')).body;
  assert.match(ops, /core\.evidence\.list/);
});
