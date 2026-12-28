// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the console on real Fastify + Postgres: off ⇒ nothing under /console/; on ⇒ fixed files with a strict CSP,
//   no key or secret in any served file or in the answers the console reads; the calls each screen makes, for an owner and for a reader with no permission;
//   the pure model (routes, the four states, locked buttons, rows of o2 / o4 / o5 / o6).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const M = await import('../src/console/model.mjs');

test('model: route ⇄ hash, the URL is the only source of where the user is', () => {
  const cases = [
    ['#/collections', { page: 'collections', q: '' }], ['#/collections?q=no%20te', { page: 'collections', q: 'no te' }], ['', { page: 'collections', q: '' }], ['#/nope', { page: 'collections', q: '' }],
    ['#/modules', { page: 'modules', q: '' }], ['#/c/obc.note/records', { page: 'collection', entity: 'obc.note', tab: 'records', view: 'list', q: '' }],
    ['#/c/obc.note/records/new', { page: 'collection', entity: 'obc.note', tab: 'records', view: 'form', q: '' }],
    ['#/c/obc.note/records/12', { page: 'collection', entity: 'obc.note', tab: 'records', view: 'detail', id: '12', q: '' }],
    ['#/c/obc.note/records/12/edit', { page: 'collection', entity: 'obc.note', tab: 'records', view: 'form', id: '12', q: '' }],
    ['#/c/obc.note/schema', { page: 'collection', entity: 'obc.note', tab: 'schema' }], ['#/c/BAD KEY/schema', { page: 'collections', q: '' }],
  ];
  for (const [hash, want] of cases) assert.deepEqual(M.parseRoute(hash), want, hash);
  for (const [hash] of cases.filter(([h]) => /^#\/(modules|c\/obc|collections\?)/.test(h))) assert.equal(M.routeHash(M.parseRoute(hash)), hash, `round trip ${hash}`);
});

test('model: four states of every screen (o7) — loading · empty · error with code · no permission · session ended', () => {
  const screens = { o2: (d) => d.entities.length === 0, o6: (d) => d.modules.length === 0, api: (d) => Object.keys(d).length === 0 };
  const empty = { o2: { entities: [] }, o6: { modules: [] }, api: {} };
  const full = { o2: { entities: [{ key: 'a.b' }] }, o6: { modules: [{ key: 'a' }] }, api: { x: { method: 'GET', path: '/x' } } };
  for (const [s, isEmpty] of Object.entries(screens)) {
    assert.equal(M.viewState({ status: 'loading' }, isEmpty), 'loading', s);
    assert.equal(M.viewState({ status: 'done', data: empty[s] }, isEmpty), 'empty', s);
    assert.equal(M.viewState({ status: 'done', data: full[s] }, isEmpty), 'ready', s);
    assert.equal(M.viewState({ status: 'failed', error: { status: 500, code: 'INTERNAL_ERROR' } }, isEmpty), 'error', s);
    assert.equal(M.viewState({ status: 'failed', error: { status: 0, code: 'NETWORK_ERROR' } }, isEmpty), 'error', s);
    assert.equal(M.viewState({ status: 'failed', error: { status: 403, code: 'FORBIDDEN' } }, isEmpty), 'denied', s);
    assert.equal(M.viewState({ status: 'failed', error: { status: 0, code: 'NOT_FOUND' } }, isEmpty), 'denied', `${s}: an action left out of your OpenAPI document`);
    assert.equal(M.viewState({ status: 'failed', error: { status: 401, code: 'UNAUTHORIZED' } }, isEmpty), 'session', s);
  }
});

test('model: locked buttons say why and how; rows of o2 / o4 / o5 / o6', () => {
  assert.equal(M.lockReason('en', ['settings:write'], 'settings:write'), null);
  assert.deepEqual(M.lockReason('en', [], 'settings:write'), { why: 'Needs settings:write.', how: 'Ask an owner for this permission.' });
  assert.equal(M.lockReason('vi', [], 'settings:write').why, 'Cần quyền settings:write.');
  assert.equal(M.can(['documents:*'], 'documents:write'), true); assert.equal(M.can([], 'public'), true);
  const ent = { key: 'obc.note', label: 'Note', class: 'record', lifecycle: 'archive', permissions: { read: 'documents:read', write: 'documents:write' },
    fields: [{ name: 'title', label: 'Title', kind: 'text', required: true, search: true, list: true, max: 200 }, { name: 'body', label: 'Body', kind: 'text', required: false, search: false, list: false, max: 4000, unique: true }],
    actions: { list: 'obc.note.list', create: 'obc.note.create', archive: 'obc.note.archive' }, extensions: [] };
  const routes = { 'obc.note.list': { method: 'GET', path: '/api/v1/obc/notes' } };
  const [row] = M.collectionRows([ent], [{ entity: 'obc.note' }], routes, 'no');
  assert.deepEqual([row.module, row.fields, row.http, row.screen], ['obc', ['title', 'body'], 'GET /api/v1/obc/notes', true]);
  assert.equal(M.collectionRows([ent], [], routes, 'zzz').length, 0, 'filter by label or key');
  const s = M.schemaRows(ent, routes);
  assert.deepEqual(s.fields[1].flags, ['unique']);
  assert.deepEqual(s.actions.map((a) => [a.verb, a.route]), [['list', 'GET /api/v1/obc/notes'], ['create', null], ['archive', null]], 'a route you may not call is null');
  assert.deepEqual(M.ruleRows(ent, ['documents:read']).map((r) => [r.verb, r.needs, r.you]), [['list', 'documents:read', true], ['create', 'documents:write', false], ['archive', 'documents:write', false]]);
  const mods = M.moduleRows('en', [{ key: 'core-x', label: 'X', version: '1', installed: '1', registryStatus: 'active', enabled: true, required: true, requiredBy: ['b'], health: null },
    { key: 'hello', label: 'Hello', version: '1', installed: null, registryStatus: null, enabled: false, required: false, requiredBy: [], health: { ok: false, detail: 'db' } }], []);
  assert.equal(mods[0].lock.why, 'Required module.'); assert.match(mods[0].lock.how, /b/);
  assert.equal(mods[1].lock.why, 'Needs settings:write.'); assert.equal(mods[1].source, null, 'Source stays pending until core.module.list returns it (G1)');
  assert.equal(M.tr('en', 'tenant', { t: 'main' }), 'tenant main'); assert.equal(M.tr('xx', 'records'), 'Records');
  for (const k of Object.keys(M.MSG.en)) assert.ok(k in M.MSG.vi, `vi has ${k}`);
});

// ---- real Fastify + Postgres -----------------------------------------------------------------------------------------------------
const url = await csdlMoi('oc_t_console');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const S = await import('../dist/index.js');
const A = await import('../dist/console-assets.js');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
let who = null;
const seed = async () => (who ??= await F.seedConsoleApp(url));
const login = async (app, p) => {
  const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: p });
  assert.equal(r.statusCode, 200, r.body);
  return { authorization: `Bearer ${r.json().data.accessToken}` };
};

test('console off (default) ⇒ no route under /console/, not even the page', { skip }, async () => {
  await seed();
  const off = await F.consoleServer({ console: undefined });
  handles.push(off);
  for (const u of ['/console', '/console/', '/console/app.mjs', '/console/web-shell/components.js']) {
    const r = await off.app.inject({ method: 'GET', url: u });
    assert.ok([401, 404].includes(r.statusCode), `${u} ⇒ ${r.statusCode}`);
    assert.doesNotMatch(r.body, /<html|createRoot/, `${u} serves nothing of the console`);
  }
});

test('console on ⇒ fixed files with a strict CSP; no listing, no path escape, no secret in any file', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  handles.push(s);
  const red = await s.app.inject({ method: 'GET', url: '/console' });
  assert.deepEqual([red.statusCode, red.headers.location], [302, '/console/']);
  const page = await s.app.inject({ method: 'GET', url: '/console/' });
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.equal(page.headers['cache-control'], 'no-store');
  const csp = page.headers['content-security-policy'];
  const map = page.body.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
  assert.ok(csp.includes(`'sha256-${createHash('sha256').update(map).digest('base64')}'`), 'CSP allows exactly the import map');
  for (const d of ["default-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "object-src 'none'"]) assert.ok(csp.includes(d), d);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
  const imports = JSON.parse(map).imports;
  assert.equal(imports['@bizcity/web-shell/i18n'], imports['@bizcity/web-shell/i18n.js'], 'one URL per web-shell module (one React context)');
  // every served file, through HTTP
  const files = [...A.consoleAssets().keys()];
  assert.ok(files.includes('app.mjs') && files.includes('vendor/react.js') && files.some((f) => f.startsWith('web-shell/')), files.slice(0, 5).join(','));
  const secrets = [process.env.DATABASE_URL, process.env.JWT_SECRET, process.env.BIZCITY_SECRETS_KEY, new URL(url).password].filter((x) => x && x.length >= 6);
  let bytes = 0;
  for (const f of files) {
    const r = await s.app.inject({ method: 'GET', url: `/console/${f}` });
    assert.equal(r.statusCode, 200, f);
    assert.equal(r.headers['x-content-type-options'], 'nosniff', f);
    bytes += r.rawPayload.length;
    for (const x of secrets) assert.ok(!r.body.includes(x), `${f} carries no secret`);
    assert.doesNotMatch(r.body, /kt_[A-Za-z0-9_-]{32}/, `${f}: no API key (kt_…) in the browser`);
    // the console's own files never send an API key (the web-shell client supports one for other apps; the console does not pass it)
    if (!f.startsWith('web-shell/')) assert.doesNotMatch(r.body, /x-api-key|apiKey|service[_-]?key|BIZCITY_SECRETS_KEY|JWT_SECRET/i, `${f}: no key option in the console code`);
  }
  assert.ok(bytes > 100_000, `served ${bytes} bytes`);
  for (const bad of ['/console/../package.json', '/console/..%2fpackage.json', '/console/web-shell/index.d.ts', '/console/web-shell/', '/console/nope.js', '/console/vendor/', '/console/web-shell/components.js.map', '/console/web-shell/components']) {
    const r = await s.app.inject({ method: 'GET', url: bad });
    assert.notEqual(r.statusCode, 200, bad);
  }
  const other = await F.consoleServer({ console: { path: '/admin-ui/' } });
  handles.push(other);
  assert.equal((await other.app.inject({ method: 'GET', url: '/admin-ui/' })).statusCode, 200, 'console.path');
  assert.notEqual((await other.app.inject({ method: 'GET', url: '/console/' })).statusCode, 200);
  // a bad path is refused when mounting (checked here without createServer: a failed createServer closes the shared pool of the core)
  const C = await import('../dist/console.js');
  for (const bad of ['console', '/console', '/Console/', '/a/b/']) assert.throws(() => C.mountConsole({ get() {} }, { path: bad }), /console\.path/, bad);
});

test('what the console reads: an owner sees collections, screens, modules, routes; a reader with no permission is refused by the server', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const get = async (h, u) => s.app.inject({ method: 'GET', url: u, headers: h });
  const ents = (await get(owner, '/api/v1/meta/entities')).json().data.entities.map((e) => e.key).sort();
  assert.deepEqual(ents, ['obc.note', 'obc.tag']);
  const screens = (await get(owner, '/api/v1/meta/screens')).json().data.screens.map((x) => x.entity ?? x.key);
  assert.deepEqual(screens, ['obc.note'], 'obc.tag has no screen ⇒ Records is locked with a reason');
  const mods = (await get(owner, '/api/v1/modules')).json();
  assert.deepEqual(mods.data.modules.map((m) => m.key), ['obc']);
  const doc = (await get(owner, '/api/v1/openapi.json')).json();
  const ops = Object.values(doc.paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id).filter(Boolean);
  for (const id of ['core.meta.entities', 'core.module.list', 'core.module.disable', 'obc.note.list', 'obc.note.create']) assert.ok(ops.includes(id), `owner's OpenAPI has ${id}`);
  // create → list → archive through the same routes the screen uses
  const created = await s.app.inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...owner, 'idempotency-key': 'ob08-test-1' }, payload: { title: 'From the console test' } });
  assert.equal(created.statusCode, 200, created.body);
  const reason = await s.app.inject({ method: 'POST', url: '/api/v1/modules/obc/disable', headers: { ...owner, 'idempotency-key': 'ob08-test-2' }, payload: { key: 'obc', reason: 'x' } });
  assert.notEqual(reason.statusCode, 200, 'a reason of fewer than 3 characters is refused by the server, not only by the sheet');
  const reader = await login(s.app, who.reader);
  assert.deepEqual((await get(reader, '/api/v1/meta/entities')).json().data.entities, [], 'no read permission ⇒ no collection (o7 empty)');
  assert.equal((await get(reader, '/api/v1/modules')).statusCode, 403, 'modules need conformance:read (o7 no permission)');
  assert.equal((await get(reader, '/api/v1/obc/notes')).statusCode, 403, 'the server checks again, whatever the browser shows');
  const rOps = Object.values((await get(reader, '/api/v1/openapi.json')).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id);
  assert.ok(!rOps.includes('core.module.list') && !rOps.includes('obc.note.create'), 'the reader\'s OpenAPI leaves out what it may not call');
  assert.equal((await get({}, '/api/v1/meta/entities')).json().data?.entities?.length ?? 0, 0, 'no session ⇒ nothing');
  // no secret in what the console reads
  const secrets = [process.env.JWT_SECRET, process.env.BIZCITY_SECRETS_KEY, new URL(url).password].filter((x) => x && x.length >= 6);
  for (const u of ['/api/v1/auth/me', '/api/v1/meta/entities', '/api/v1/meta/screens', '/api/v1/modules', '/api/v1/openapi.json']) {
    const body = (await get(owner, u)).body;
    for (const x of secrets) assert.ok(!body.includes(x), `${u} carries no secret`);
    assert.doesNotMatch(body, /password_hash|\$argon2|\$scrypt/i, `${u}: no password hash`);
  }
});
