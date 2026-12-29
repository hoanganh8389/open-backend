// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B — createServer({ files, streams, notifications }) on real Fastify (listen + fetch) + real Postgres under oc_app.
//   Off (default) ⇒ the routes and the OpenAPI document are the same as with no flag and none of the new paths exists.
//   On ⇒ upload / signed link / revoke, the two SSE streams and the in-app notification reads are mounted; guest 401, a reader with no permission 403,
//   another tenant 404 / nothing delivered; the owner is the positive control on the same routes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_lf10_flags');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const S = await import('../dist/index.js');
const D = await import('../../platform/dist/core/domain-event-stream.js');
const { sendNotification } = await import('../../platform/dist/core/notify.js');
const { db } = await import('../../platform/dist/db/client.js');

const CHANGED = 'obc.note.changed';
const NEW_ROUTES = [['POST', '/api/v1/files/link'], ['GET', '/api/v1/files/dl'], ['POST', '/api/v1/files/link/revoke'], ['POST', '/api/v1/files/upload'],
  ['GET', '/api/v1/notifications/stream'], ['GET', '/api/v1/events/stream'], ['GET', '/api/v1/notifications'], ['POST', '/api/v1/notifications/read'],
  ['GET', '/api/v1/notifications/prefs'], ['POST', '/api/v1/notifications/prefs']];
const OTHER = { tenantCode: 'lf10x', email: 'owner@lf10x.local', password: 'Lf10-other-owner-2026!' };
const handles = [];
let who, tA, tX, ownerId;
const base = (extra = {}) => S.createServer({ profile: 'dev', auth: true, openapi: true, modules: [F.consoleModule()], ...extra });
const upTarget = { key: 'note', docType: 'obc.note', permission: 'documents:write',
  authorize: async ({ tx, tenantId, id }) => !!(await tx.selectFrom('obc_note').select('id').where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirst()) };

before(async () => {
  if (skip) return;
  D.defineStreamEvent({ type: CHANGED, permission: 'documents:read', fields: ['id', 'op'] });
  who = await F.seedConsoleApp(url);
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    await c.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'lf10x', 'lf10x') ON CONFLICT DO NOTHING");
    tA = String((await c.query("SELECT id FROM tenants WHERE code = 'main'")).rows[0].id);
    tX = String((await c.query("SELECT id FROM tenants WHERE code = 'lf10x'")).rows[0].id);
    ownerId = String((await c.query('SELECT id FROM users WHERE email = $1', [who.owner.email])).rows[0].id);
  } finally { await c.end(); }
  await S.createFirstOwner({ ...OTHER, by: 'test' });
});
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

const start = async (extra) => { const s = await base(extra); handles.push(s); await s.app.listen({ port: 0, host: '127.0.0.1' }); return { s, at: `http://127.0.0.1:${s.app.server.address().port}` }; };
const routesOf = (s) => NEW_ROUTES.filter(([method, u]) => s.app.hasRoute({ method, url: u }));
async function login(at, p) {
  const r = await fetch(`${at}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()).data.accessToken;
}
const call = async (at, method, p, { token, body, key } = {}) => {
  const r = await fetch(`${at}${p}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) } });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const upload = async (at, token, id) => {
  const fd = new FormData(); fd.set('target', 'note'); fd.set('id', String(id));
  fd.set('file', new Blob([Buffer.from('lf10 flags')], { type: 'text/plain' }), 'n.txt');
  const r = await fetch(`${at}/api/v1/files/upload`, { method: 'POST', body: fd, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.status, body: await r.json() };
};
/** One SSE stream until the server ends it (maxMs), gathered as events. */
async function sse(at, p, token) {
  const r = await fetch(`${at}${p}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (r.status !== 200) return { status: r.status, events: [] };
  const events = [];
  for (const block of (await r.text()).split('\n\n')) {
    const e = {}; for (const line of block.split('\n')) { const m = /^(id|event|data): (.*)$/.exec(line); if (m) e[m[1]] = m[1] === 'data' ? JSON.parse(m[2]) : m[2]; }
    if (e.event) events.push(e);
  }
  return { status: 200, events };
}

test('LF-10 flags off (default): same routes and same OpenAPI as no flag; none of the new paths exists', { skip }, async () => {
  const a = await start();
  const b = await start({ files: false, streams: false, notifications: false });
  assert.deepEqual(routesOf(a.s), [], 'no flag ⇒ no new route');
  assert.equal(a.s.app.printRoutes({ commonPrefix: false }), b.s.app.printRoutes({ commonPrefix: false }), 'flags false ⇒ the same route tree');
  const tok = await login(a.at, who.owner);
  const doc = async (x) => (await fetch(`${x.at}/api/v1/openapi.json`, { headers: { authorization: `Bearer ${tok}` } })).text();
  const da = await doc(a);
  assert.equal(da, await doc(b), 'flags false ⇒ byte-identical OpenAPI');
  for (const p of ['/api/v1/files/', '/api/v1/notifications']) assert.ok(!da.includes(`"${p}`), `${p} absent from OpenAPI`);
});

test('LF-10 flags on: routes mounted; guest 401, reader 403, other tenant 404 / nothing delivered; owner gets each service', { skip }, async () => {
  const { s, at } = await start({ files: { uploads: [upTarget] }, streams: { pollMs: 50, maxMs: 1500, heartbeatMs: 5_000 }, notifications: true });
  assert.deepEqual(routesOf(s).length, NEW_ROUTES.length, JSON.stringify(routesOf(s)));
  const tok = { owner: await login(at, who.owner), reader: await login(at, who.reader), other: await login(at, OTHER) };
  const doc = JSON.parse(await (await fetch(`${at}/api/v1/openapi.json`, { headers: { authorization: `Bearer ${tok.owner}` } })).text());
  for (const p of ['/api/v1/files/link', '/api/v1/notifications']) assert.ok(doc.paths[p], `${p} in the owner's OpenAPI`);
  const readerDoc = JSON.parse(await (await fetch(`${at}/api/v1/openapi.json`, { headers: { authorization: `Bearer ${tok.reader}` } })).text());
  assert.ok(!readerDoc.paths['/api/v1/notifications'], 'a reader without documents:read does not see the notification reads');

  // guest
  for (const [m, p] of NEW_ROUTES.filter(([, p]) => p !== '/api/v1/files/dl')) assert.equal((await fetch(`${at}${p}${p.endsWith('/stream') && p.includes('events') ? `?types=${CHANGED}` : ''}`, { method: m })).status, 401, `${m} ${p}`);

  // files: owner creates a note and uploads; reader 403; other tenant 404; link + revoke
  const note = await call(at, 'POST', '/api/v1/obc/notes', { token: tok.owner, key: 'lf10-flags-1', body: { title: 'flags' } });
  assert.equal(note.status, 200, JSON.stringify(note.body));
  const id = note.body.data.id;
  assert.equal((await upload(at, tok.reader, id)).status, 403);
  assert.equal((await upload(at, tok.other, id)).status, 404);
  const up = await upload(at, tok.owner, id);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const attachmentId = up.body.data.attachment.id;
  assert.equal((await fetch(`${at}${up.body.data.link.url}`)).status, 200);
  assert.equal((await call(at, 'POST', '/api/v1/files/link', { token: tok.reader, body: { attachmentId } })).status, 403);
  assert.equal((await call(at, 'POST', '/api/v1/files/link', { token: tok.other, body: { attachmentId } })).status, 404);
  assert.equal((await call(at, 'POST', '/api/v1/files/link/revoke', { token: tok.reader, body: { attachmentId } })).status, 403);
  assert.equal((await call(at, 'POST', '/api/v1/files/link/revoke', { token: tok.other, body: { attachmentId } })).status, 404);
  const link = await call(at, 'POST', '/api/v1/files/link', { token: tok.owner, body: { attachmentId } });
  assert.equal(link.status, 200, JSON.stringify(link.body));
  assert.equal((await call(at, 'POST', '/api/v1/files/link/revoke', { token: tok.owner, body: { attachmentId } })).status, 200);
  assert.equal((await fetch(`${at}${link.body.data.url}`)).status, 410, 'revoked');

  // streams + notifications: open the streams, then emit (an update of the note) and notify the owner
  const q = `/api/v1/events/stream?types=${CHANGED}`;
  assert.equal((await sse(at, q, tok.reader)).status, 403, 'reader without documents:read');
  const streams = Promise.all([sse(at, q, tok.owner), sse(at, q, tok.other), sse(at, '/api/v1/notifications/stream', tok.owner), sse(at, '/api/v1/notifications/stream', tok.other)]);
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal((await call(at, 'PATCH', `/api/v1/obc/notes/${id}`, { token: tok.owner, key: 'lf10-flags-2', body: { title: 'flags 2' } })).status, 200);
  await db.transaction().execute((trx) => sendNotification(trx, tA, 'lf10', { to: { userId: ownerId }, title: 'LF-10 flag' }));
  const [domOwner, domOther, notOwner, notOther] = await streams;
  assert.ok(domOwner.events.some((e) => e.event === 'event' && e.data.type === CHANGED && String(e.data.data.id) === String(id) && e.data.data.op === 'update'), JSON.stringify(domOwner.events));
  assert.equal(domOther.events.filter((e) => e.event === 'event').length, 0, 'other tenant: no domain event');
  assert.ok(notOwner.events.some((e) => e.event === 'notification' && e.data.title === 'LF-10 flag'), JSON.stringify(notOwner.events));
  assert.equal(notOther.events.filter((e) => e.event === 'notification').length, 0, 'other tenant: no notification');
  const mine = await call(at, 'GET', '/api/v1/notifications', { token: tok.owner });
  assert.equal(mine.status, 200); assert.ok(mine.body.data.items.some((x) => x.title === 'LF-10 flag'));
  assert.equal((await call(at, 'GET', '/api/v1/notifications', { token: tok.reader })).status, 403);
  const otherMine = await call(at, 'GET', '/api/v1/notifications', { token: tok.other });
  assert.equal(otherMine.status, 200); assert.equal(otherMine.body.data.items.filter((x) => x.title === 'LF-10 flag').length, 0);
  assert.notEqual(tA, tX);
});
