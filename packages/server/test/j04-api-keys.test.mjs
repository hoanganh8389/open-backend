// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 07:49 PM Johnny Chu - Chu Hoàng Anh] OB-L1 J04 API keys — createServer({ auth: true }) mounts core.api-key.* (opt out: apiKeys: false), Fastify + Postgres as oc_app:
//   the owner creates a scoped key; with x-api-key the key does list / get / create / update / archive inside its scope; outside its scope FORBIDDEN
//   (a reports-only key cannot write, no key manages keys); revoke ⇒ 401; the raw key shows once and never again — not in the list, not in a replayed
//   response, not in evidence, not in stored responses, not in the server log.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_j04_api_keys');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
const pg = (await import('node:module')).createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const q = async (text, params = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } };

test('J04: scoped API key — create, use within scope, refused outside, revoke; the key never shows again', { skip, timeout: 180_000 }, async () => {
  const who = await F.seedConsoleApp(url);
  const { loggerOptions } = await import('../../platform/dist/core/logger.js');
  const lines = [];
  const logger = { ...loggerOptions({ service: 'j04', level: 'trace' }), stream: { write: (s) => { lines.push(s); } } };
  const s = await F.consoleServer({ logger });
  handles.push(s);
  const r = async (method, path, headers, payload) => {
    const res = await s.app.inject({ method, url: path, headers: { ...headers, ...(method === 'GET' ? {} : { 'idempotency-key': `j04-${method}-${path}-${Math.random()}` }) }, ...(payload ? { payload } : {}) });
    const j = res.json(); return { status: res.statusCode, data: j.data, error: j.error, body: res.body };
  };
  const login = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who.owner });
  const owner = { authorization: `Bearer ${login.json().data.accessToken}` };

  // mounted by createServer({ auth: true }) and described in OpenAPI
  const doc = await r('GET', '/api/v1/openapi.json', owner);
  for (const [m, p] of [['get', '/api/v1/api-keys'], ['post', '/api/v1/api-keys'], ['delete', '/api/v1/api-keys/{id}']]) assert.ok(JSON.parse(doc.body).paths[p]?.[m], `${m} ${p} in OpenAPI`);

  // create: the raw key once
  const idem = `j04-create-${Date.now()}`;
  const create = (key) => s.app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: { ...owner, 'idempotency-key': key }, payload: { name: 'nightly import', scopes: ['documents:write'] } });
  const c1 = await create(idem);
  assert.equal(c1.statusCode, 201, c1.body);
  const { id, key, keyPrefix } = c1.json().data;
  assert.ok(key.startsWith(keyPrefix) && key.length > keyPrefix.length + 8);
  const replay = await create(idem);
  assert.equal(replay.statusCode, 201, replay.body);
  assert.ok(!replay.body.includes(key), 'a replayed response does not hand the key out again');
  const reports = (await r('POST', '/api/v1/api-keys', owner, { name: 'reports only', scopes: ['reports:read'] })).data;

  // within scope: CRUD on a collection that needs documents:read / documents:write
  const K = { 'x-api-key': key };
  const made = await r('POST', '/api/v1/obc/notes', K, { title: 'From a key', body: 'x' });
  assert.equal(made.status, 200, made.body);
  assert.equal((await r('GET', `/api/v1/obc/notes/${made.data.id}`, K)).data.title, 'From a key');
  const listed = (await r('GET', '/api/v1/obc/notes', K)).data;
  assert.ok((listed.data ?? listed).some((n) => n.id === made.data.id));
  assert.equal((await r('PATCH', `/api/v1/obc/notes/${made.data.id}`, K, { title: 'Edited by a key' })).status, 200);
  const arch = await r('POST', `/api/v1/obc/notes/${made.data.id}/archive`, K, {});
  assert.ok([200, 204].includes(arch.status), arch.body);
  const [ev] = await q("SELECT actor_kind FROM audit_logs WHERE action = 'obc.note.create' ORDER BY id DESC LIMIT 1");
  assert.equal(ev.actor_kind, 'apikey', 'the write is recorded as the key');

  // outside scope: FORBIDDEN
  const R = { 'x-api-key': reports.key };
  const w = await r('POST', '/api/v1/obc/notes', R, { title: 'nope', body: '' });
  assert.deepEqual([w.status, w.error?.code], [403, 'FORBIDDEN'], 'a reports-only key cannot write documents');
  for (const [m, p, b] of [['GET', '/api/v1/api-keys'], ['POST', '/api/v1/api-keys', { name: 'escalate', scopes: ['documents:write'] }], ['DELETE', `/api/v1/api-keys/${reports.id}`]]) {
    const x = await r(m, p, K, b);
    assert.equal(x.status, 403, `${m} ${p} with a key: ${x.body}`);
  }

  // the list shows prefixes, never a key
  const list = await r('GET', '/api/v1/api-keys', owner);
  assert.deepEqual(list.data.map((k) => k.keyPrefix).sort(), [keyPrefix, reports.keyPrefix].sort());
  assert.ok(!list.body.includes(key) && !list.body.includes(reports.key));

  // revoke ⇒ 401, the other key still works
  assert.equal((await r('DELETE', `/api/v1/api-keys/${id}`, owner)).status, 200);
  assert.equal((await r('GET', '/api/v1/obc/notes', K)).status, 401, 'a revoked key is refused');
  assert.equal((await r('DELETE', `/api/v1/api-keys/${id}`, owner)).status, 404, 'revoking twice ⇒ NOT_FOUND');
  assert.equal((await r('GET', '/api/v1/obc/notes', R)).status, 403, 'reports-only key: authenticated, but no documents:read');

  // the raw key never stored or logged
  for (const k of [key, reports.key]) {
    const hits = await q(`SELECT 'audit_logs' AS t FROM audit_logs WHERE coalesce(after_data::text, '') LIKE $1 OR coalesce(before_data::text, '') LIKE $1
      UNION ALL SELECT 'action_requests' FROM action_requests WHERE response::text LIKE $1
      UNION ALL SELECT 'api_keys' FROM api_keys WHERE key_hash LIKE $1`, [`%${k}%`]);
    assert.deepEqual(hits, [], 'no table holds the raw key');
    assert.ok(!lines.some((l) => l.includes(k)), 'no log line holds the raw key');
  }
  assert.ok(lines.some((l) => l.includes('x-api-key')) || lines.length > 0, 'the log ran at trace level');
});

test('apiKeys: false ⇒ no key routes', { skip, timeout: 60_000 }, async () => {
  const s = await F.consoleServer({ apiKeys: false });
  handles.push(s);
  const login = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: F.PASSWORD } });
  const h = { authorization: `Bearer ${login.json().data.accessToken}` };
  assert.equal((await s.app.inject({ method: 'GET', url: '/api/v1/api-keys', headers: h })).statusCode, 404, 'the owner finds no key route');
});
