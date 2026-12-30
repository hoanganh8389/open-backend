// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the console on real Fastify + Postgres: off ⇒ nothing under /console/; on ⇒ fixed files with a strict CSP,
//   no key or secret in any served file or in the answers the console reads; the calls each screen makes, for an owner and for a reader with no permission;
//   the pure model (routes, the four states, locked buttons, rows of o2 / o4 / o5 / o6).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const M = await import('../src/console/model.mjs');
// [2026-12-29 04:01 AM Johnny Chu - Chu Hoàng Anh] OB-L4 I18N-F1 — the count cell is fed the same shared formatter the console app passes (web-shell num + intlLocale)
const { num, intlLocale } = await import('../../web-shell/dist/format.js');
const fmt = (l) => (n) => num(n, { locale: intlLocale(l) });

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
  assert.equal(mods[1].lock.why, 'Needs settings:write.'); assert.equal(mods[1].source, null, 'an older core returns no source: the cell says so');
  assert.equal(M.tr('en', 'tenant', { t: 'main' }), 'tenant main'); assert.equal(M.tr('xx', 'records'), 'Records');
  for (const k of Object.keys(M.MSG.en)) assert.ok(k in M.MSG.vi, `vi has ${k}`);
});

// [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — o6 Source / State from core.module.list: static vs packed (short digest + lock date), degraded with its reasons, modules that did not load with the fix
test('model o6 (G1): static, packed with digest and lock date, degraded, not loaded with how to fix', () => {
  const sha = 'sha256:' + '9f3c'.padEnd(64, '0').slice(0, 62) + 'a1';
  const [st, pk] = M.moduleRows('en', [
    { key: 'hello', label: 'Hello', version: '1.0.0', installed: '1.0.0', registryStatus: 'active', enabled: true, required: false, requiredBy: [], health: null, source: 'static' },
    { key: 'support', label: 'Support', version: '1.2.0', installed: '1.2.0', registryStatus: 'active', enabled: true, required: false, requiredBy: [], health: null, source: 'artifact',
      artifact: { file: 'support-1.2.0.tgz', sha256: sha, lockedAt: '2026-12-28T10:00:00.000Z' }, degraded: [{ need: 'mail', mode: 'hide', why: 'no mail port' }] },
  ], []);
  assert.equal(st.source, 'static'); assert.equal(st.digest, null); assert.deepEqual(st.degraded, []);
  assert.equal(pk.source, 'artifact'); assert.equal(pk.digest, 'sha256:9f3c…a1'); assert.equal(pk.lockedAt, '2026-12-28T10:00:00.000Z');
  assert.deepEqual(pk.degraded, ['no mail port (mail: hide)']);
  const nl = M.notLoadedRows('en', [
    { key: 'reports', source: 'artifact', version: '0.3.0', sha256: sha, reason: 'folder changed after install' },
    { key: 'x', source: 'static', version: '1.0.0', reason: 'not installed' },
  ]);
  assert.deepEqual(nl.map((r) => [r.key, r.source, r.digest, r.reason]), [['reports', 'artifact', 'sha256:9f3c…a1', 'folder changed after install'], ['x', 'static', null, 'not installed']]);
  assert.match(nl[0].fix, /bizcity module install reports-0\.3\.0\.tgz/); assert.match(nl[1].fix, /install/);
  assert.deepEqual(M.notLoadedRows('en', undefined), [], 'an older core has no notLoaded');
});

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 count cell (exact · estimate · capped · none) and o5 role columns (granted · denied by rule · not held · no permission)
test('model: o2 row count from list meta; o5 one column per active role', () => {
  assert.deepEqual(M.countCell('en', { total: 12, totalExact: true }, fmt('en')), { text: '12', title: '12', kind: 'exact' });
  assert.equal(M.countCell('en', { total: 1500, totalExact: false }, fmt('en')).text, '~1,500');
  assert.equal(M.countCell('en', { total: 100000, totalExact: false, totalCapped: true }, fmt('en')).text, '≥ 100,000', 'capped wins over estimate: "at least"');
  assert.equal(M.countCell('vi', { total: 1500, totalExact: false }, fmt('vi')).title, 'khoảng 1.500 (ước lượng của CSDL)');
  assert.deepEqual([M.countCell('en', null, fmt('en')).text, M.countCell('en', { nextCursor: null }, fmt('en')).kind], ['—', 'none']);
  const entity = { actions: { list: 'x.list', create: 'x.create', remove: 'x.remove' }, permissions: { read: 'x:read', write: 'x:write' } };
  const roles = [
    { key: 'owner', label: 'Owner', admin: true, isActive: true, permissions: [{ key: 'x:read' }, { key: 'x:write' }], denied: [] },
    { key: 'clerk', label: 'Clerk', admin: false, isActive: true, permissions: [{ key: 'x:read' }], denied: [{ key: 'x:write', deniedBy: 'rule-7' }] },
    { key: 'guest', label: 'Guest', admin: false, isActive: true, permissions: [], denied: [] },
    { key: 'old', label: 'Old', admin: false, isActive: false, permissions: [{ key: 'x:write' }], denied: [] },
  ];
  const rc = M.roleColumns(entity, roles);
  assert.deepEqual(rc.cols.map((c) => c.key), ['owner', 'clerk', 'guest'], 'archived roles are not a column');
  assert.deepEqual(rc.rows.map((r) => [r.verb, r.needs, r.by.owner.cell, r.by.clerk.cell, r.by.guest.cell]),
    [['list', 'x:read', 'yes', 'yes', 'no'], ['create', 'x:write', 'yes', 'denied', 'no'], ['remove', 'x:write', 'yes', 'denied', 'no']]);
  assert.equal(rc.rows[1].by.clerk.deniedBy, 'rule-7');
  assert.equal(M.roleColumns({ actions: { list: 'y.list' } }, roles).rows[0].by.owner.cell, 'na', 'no permission declared ⇒ not applicable');
});

// ---- real Fastify + Postgres -----------------------------------------------------------------------------------------------------
const url = await csdlMoi('oc_t_console');
// [2026-12-31 01:23 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — the action registry is one per process: a server started with the new default (users + roles)
//   would put core.roles.create in every later server's OpenAPI. This file tests the console path alone, so every server here starts with userAdmin: false
const F0 = skip ? null : await import('./fixtures/console-fixture.mjs');
const F = F0 && { ...F0, consoleServer: (x = {}) => F0.consoleServer({ userAdmin: false, ...x }) };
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

// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — the console pass of a user: sign in, then ask /api/v1/signin/next (what signin.mjs does)
const passOf = async (app, p) => {
  const h = await login(app, p);
  const r = await app.inject({ method: 'POST', url: '/api/v1/signin/next', headers: h });
  assert.equal(r.statusCode, 200, r.body);
  const sc = [r.headers['set-cookie']].flat().find((c) => c?.startsWith('bizcity_console=')) ?? '';
  const v = sc.split(';')[0].slice('bizcity_console='.length);
  return { next: r.json().data.next, cookie: v ? `bizcity_console=${v}` : null, setCookie: sc, headers: h };
};
const noId = (r) => { try { const j = JSON.parse(r.body); delete j.error?.requestId; return JSON.stringify(j); } catch { return r.body; } };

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
  const pass = await passOf(s.app, who.owner);
  assert.equal(pass.next, '/console/', 'the owner is sent to the console');
  assert.match(pass.setCookie, /HttpOnly/); assert.match(pass.setCookie, /Secure/); assert.match(pass.setCookie, /SameSite=Strict/); assert.match(pass.setCookie, /Path=\/console\//);
  const ck = { cookie: pass.cookie };
  const red = await s.app.inject({ method: 'GET', url: '/console', headers: ck });
  assert.deepEqual([red.statusCode, red.headers.location], [302, '/console/']);
  const page = await s.app.inject({ method: 'GET', url: '/console/', headers: ck });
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
  const files = [...A.consoleAssets().keys()].filter((f) => !f.startsWith('signin.'));
  assert.ok(files.includes('app.mjs') && files.includes('vendor/react.js') && files.some((f) => f.startsWith('web-shell/')), files.slice(0, 5).join(','));
  const secrets = [process.env.DATABASE_URL, process.env.JWT_SECRET, process.env.BIZCITY_SECRETS_KEY, new URL(url).password].filter((x) => x && x.length >= 6);
  let bytes = 0;
  for (const f of files) {
    const r = await s.app.inject({ method: 'GET', url: `/console/${f}`, headers: ck });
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
    const r = await s.app.inject({ method: 'GET', url: bad, headers: ck });
    assert.notEqual(r.statusCode, 200, bad);
  }
  const other = await F.consoleServer({ console: { path: '/admin-ui/' } });
  handles.push(other);
  const otherPass = await passOf(other.app, who.owner);
  assert.equal(otherPass.next, '/admin-ui/');
  assert.equal((await other.app.inject({ method: 'GET', url: '/admin-ui/', headers: { cookie: otherPass.cookie } })).statusCode, 200, 'console.path');
  assert.notEqual((await other.app.inject({ method: 'GET', url: '/console/' })).statusCode, 200);
  // a bad path is refused when mounting (checked here without createServer: a failed createServer closes the shared pool of the core)
  const C = await import('../dist/console.js');
  for (const bad of ['console', '/console', '/Console/', '/a/b/']) assert.throws(() => C.mountConsole({ get() {} }, { path: bad }, 'x'.repeat(32)), /console\.path/, bad);
  assert.throws(() => C.mountConsole({ get() {} }, {}, ''), /signing secret/, 'no secret, no console');
});

test('what the console reads: an owner sees collections, screens, modules, routes; a reader with no permission is refused by the server', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const get = async (h, u) => s.app.inject({ method: 'GET', url: u, headers: h });
  const ents = (await get(owner, '/api/v1/meta/entities')).json().data.entities.map((e) => e.key).sort();
  assert.deepEqual(ents, ['obc.note', 'obc.tag', 'obc.ticket']); // [2026-12-29 11:11 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — obc.ticket (per-operation access) added to the sample module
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

// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: console + inspector for the highest role only; NOT SHOWN to anyone else.
test('not shown: a guest, a signed-in non-admin, a forged or stale pass get the same 404 as "console off" for /console and every console file', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  const off = await F.consoleServer({ console: undefined });
  handles.push(s, off);
  const reader = await passOf(s.app, who.reader);
  assert.equal(reader.next, null, 'the server names no place for a non-admin');
  assert.equal(reader.cookie, null, 'and gives no pass');
  assert.match(reader.setCookie, /Max-Age=0/, 'a pass left in the browser from before is cleared');
  const owner = await passOf(s.app, who.owner);
  const [p, m] = owner.cookie.slice('bizcity_console='.length).split('.');
  const C = await import('../dist/console.js');
  const stale = C.consolePassCodec(process.env.JWT_SECRET ?? '').sign('user:1', '1', Math.floor(Date.now() / 1000) - 2 * C.CONSOLE_PASS_TTL_SEC);
  const visitors = {
    guest: {}, readerBearer: reader.headers, readerWithOwnerBearerNoCookie: { ...owner.headers },
    forged: { cookie: `bizcity_console=${p}.${Buffer.from('x'.repeat(32)).toString('base64url')}` }, tampered: { cookie: `bizcity_console=${Buffer.from('{"u":"user:9","t":"1","e":9999999999}').toString('base64url')}.${m}` },
    stale: { cookie: `bizcity_console=${stale}` }, junk: { cookie: 'bizcity_console=a.b.c' },
  };
  const urls = ['/console', '/console/', '/console/index.html', '/console/nope.js', ...[...A.consoleAssets().keys()].map((f) => `/console/${f}`)];
  let checked = 0;
  for (const [who2, headers] of Object.entries(visitors)) {
    for (const u of urls) {
      const r = await s.app.inject({ method: 'GET', url: u, headers });
      const o = await off.app.inject({ method: 'GET', url: u, headers });
      assert.equal(r.statusCode, 404, `${who2} ${u}`);
      assert.equal(r.statusCode, o.statusCode, `${who2} ${u}: same status as console off`);
      assert.equal(noId(r), noId(o), `${who2} ${u}: same body as console off`);
      assert.equal(r.headers['content-type'], o.headers['content-type'], `${who2} ${u}: same content type`);
      assert.ok(!r.headers['set-cookie'] && !r.headers['content-security-policy'], `${who2} ${u}: nothing that tells a console is there`);
      checked += 1;
    }
  }
  assert.ok(checked > 100, `${checked} requests compared`);
  // the owner with the pass does get it (the same request that a guest is refused)
  assert.equal((await s.app.inject({ method: 'GET', url: '/console/', headers: { cookie: owner.cookie } })).statusCode, 200);
  // after sign-out the pass is gone
  const end = await s.app.inject({ method: 'POST', url: '/api/v1/signin/end' });
  assert.match([end.headers['set-cookie']].flat()[0], /^bizcity_console=; Max-Age=0; Path=\/console\//);
});

test('the sign-in page is neutral: it names no console and serves none of the console code', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  handles.push(s);
  const page = await s.app.inject({ method: 'GET', url: '/signin/' });
  assert.equal(page.statusCode, 200);
  const script = await s.app.inject({ method: 'GET', url: '/signin/signin.mjs' });
  assert.equal(script.statusCode, 200);
  for (const r of [page, script]) assert.doesNotMatch(r.body.replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, ''), /console/i, 'no word "console" in what a stranger can read');
  for (const f of ['app.mjs', 'model.mjs', 'console.css', 'index.html']) assert.equal((await s.app.inject({ method: 'GET', url: `/signin/${f}` })).statusCode, 404, `/signin/${f}`);
  assert.equal((await s.app.inject({ method: 'GET', url: '/signin/vendor/react.js' })).statusCode, 200);
  assert.equal((await s.app.inject({ method: 'POST', url: '/api/v1/signin/next' })).statusCode, 401, 'next needs a session');
  const doc = (await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: await login(s.app, who.owner) })).body;
  assert.doesNotMatch(doc, /signin\/next|\/console\//, 'the OpenAPI document names neither');
});

test('inspector: the owner reads core.inspect.*; a non-admin and a guest are refused by the server', { skip }, async () => {
  await seed();
  const s = await F.consoleServer();
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const reader = await login(s.app, who.reader);
  for (const u of ['/api/v1/system/inspect/traces', '/api/v1/system/inspect/caches', '/api/v1/system/inspect/traces/0123456789abcdef0123456789abcdef', '/api/v1/system/inspect/traces/0123456789abcdef0123456789abcdef/links']) {
    const o = await s.app.inject({ method: 'GET', url: u, headers: owner });
    assert.ok(o.statusCode !== 401 && o.statusCode !== 403, `owner ${u} ⇒ ${o.statusCode}`);
    assert.equal((await s.app.inject({ method: 'GET', url: u, headers: reader })).statusCode, 403, `reader ${u}`);
    assert.equal((await s.app.inject({ method: 'GET', url: u })).statusCode, 401, `guest ${u}`);
  }
  assert.equal((await s.app.inject({ method: 'GET', url: '/api/v1/system/inspect/traces', headers: owner })).statusCode, 200);
  const rOps = Object.values((await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: reader })).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id);
  assert.ok(!rOps.some((id) => id?.startsWith('core.inspect.')), "the reader's OpenAPI leaves the inspector out (the bar has nothing to call)");
  const me = (await s.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: reader })).json().data;
  assert.ok(!me.permissions.includes('devtools:read'), 'a non-admin role does not get devtools:read by default');
  assert.ok((await s.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: owner })).json().data.permissions.includes('devtools:read'), 'the owner role does');
});

test('production: INSPECTOR=sampled (the template default) boots with the inspector on; INSPECTOR=dev is still refused', { skip, timeout: 240_000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  const run = async (extra) => {
    const db = await csdlMoi(`oc_t_console_prod_${extra.INSPECTOR ?? 'unset'}`); // made here: csdlMoi in the child would set NODE_ENV=test
    const env = { ...process.env, JWT_SECRET: 'prod-like-secret-for-the-console-test-0123456789', ...extra };
    if (extra.INSPECTOR === undefined) delete env.INSPECTOR;
    const r = spawnSync(process.execPath, [new URL('./fixtures/console-prod.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), db], { env, encoding: 'utf8', timeout: 200_000 });
    const line = r.stdout.trim().split('\n').pop();
    assert.ok(line, `child printed nothing: ${r.stderr.slice(-400)}`);
    return JSON.parse(line);
  };
  const def = await run({ INSPECTOR: undefined });
  assert.deepEqual([def.booted, def.nodeEnv, def.mode, def.inspector, def.next], [true, 'production', 'sampled', { status: 200, enabled: true, mode: 'sampled' }, '/console/'], JSON.stringify(def));
  const dev = await run({ INSPECTOR: 'dev' });
  assert.equal(dev.booted, false, JSON.stringify(dev));
  assert.match(dev.error, /INSPECTOR=dev/);
});

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — what o2 / o5 read on a real server: count=estimate on the list route (OB-L2 G2); core.roles.effective
//   mounted with the console, admin only (users:write); the role WRITE actions are not mounted by the console
test('o2 count + o5 roles: list meta.total with count=estimate; roles/effective for the owner only; no role write route', { skip }, async () => {
  await seed();
  // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — auth now mounts users + roles by default; userAdmin: false keeps this test on what the console path alone mounts
  const s = await F.consoleServer({ userAdmin: false });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const get = async (h, u) => s.app.inject({ method: 'GET', url: u, headers: h });
  for (let i = 0; i < 2; i++) {
    const c = await s.app.inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...owner, 'idempotency-key': `ob08-count-${i}` }, payload: { title: `Count ${i}` } });
    assert.equal(c.statusCode, 200, c.body);
  }
  const pageR = await get(owner, '/api/v1/obc/notes?count=estimate&limit=1');
  const page = pageR.json().data; // the envelope's data = what client.call returns to the console
  assert.equal(pageR.statusCode, 200, pageR.body.slice(0, 400));
  assert.equal(page.data.length, 1, 'limit=1: the count read moves one row at most');
  assert.ok(typeof page.meta.total === 'number' && page.meta.total >= 2, JSON.stringify(page.meta));
  assert.equal(typeof page.meta.totalExact, 'boolean', 'totalExact tells exact from estimate');
  assert.equal(M.countCell('en', page.meta, fmt('en')).kind, page.meta.totalExact ? 'exact' : 'estimate');
  const eff = await get(owner, '/api/v1/roles/effective');
  assert.equal(eff.statusCode, 200, eff.body);
  const roles = eff.json().data.roles;
  const ownerRole = roles.find((r) => r.key === 'owner');
  assert.ok(ownerRole?.admin, 'the owner role is listed as admin');
  const ent = (await get(owner, '/api/v1/meta/entities')).json().data.entities.find((e) => e.key === 'obc.note');
  const rc = M.roleColumns(ent, roles);
  assert.ok(rc.rows.every((r) => r.by.owner.cell === 'yes'), 'the owner may do every action of obc.note');
  for (const u of ['/api/v1/roles', '/api/v1/roles/matrix']) assert.equal((await get(owner, u)).statusCode, 200, `${u}: read role action mounted`);
  const reader = await login(s.app, who.reader);
  assert.equal((await get(reader, '/api/v1/roles/effective')).statusCode, 403, 'users:write: a non-admin is refused by the server');
  const ops = Object.values((await get(owner, '/api/v1/openapi.json')).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id).filter(Boolean);
  assert.ok(ops.includes('core.roles.effective'));
  // [2026-12-29 11:06 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — narrowed: the approved rules editor writes through core.roles.update only (users:write, step-up for high risk); every other role write stays off
  for (const id of ['core.roles.create', 'core.roles.archive', 'core.roles.restore', 'core.roles.assign', 'core.roles.revoke']) assert.ok(!ops.includes(id), `${id}: no role write from the console path`);
  assert.ok(ops.includes('core.roles.update') && ops.includes('core.roles.get'), 'the rules editor: one role read and one role write');
  const create = await s.app.inject({ method: 'POST', url: '/api/v1/roles', headers: { ...owner, 'idempotency-key': 'ob08-role-1' }, payload: { code: 'x', label: 'X' } });
  assert.equal(create.statusCode, 404, 'POST /api/v1/roles is not mounted');
});

// [2026-12-29 11:13 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs + p3 Events (docs/ui/CONSOLE-OPS.md, approved 2026-12-29, Q6 order): pure model first
test('model p2 / p3: routes, availability, job rows with locked Run now, consumer rows, writes only after confirmation', () => {
  assert.deepEqual(M.parseRoute('#/jobs'), { page: 'jobs', q: '' });
  assert.deepEqual(M.parseRoute('#/events'), { page: 'events', q: '' });
  assert.equal(M.routeHash({ page: 'events', q: '' }), '#/events');
  const routes = { 'core.jobs.list': { method: 'GET', path: '/api/v1/jobs' }, 'core.jobs.run': { method: 'POST', path: '/api/v1/jobs/:id/run' } };
  assert.equal(M.opsAvailability(routes, ['documents:read'], 'core.jobs.list', 'documents:read'), 'ok');
  assert.equal(M.opsAvailability({}, ['documents:read'], 'core.jobs.list', 'documents:read'), 'absent', 'held permission, route missing ⇒ the server does not mount it');
  assert.equal(M.opsAvailability({}, [], 'core.jobs.list', 'documents:read'), 'denied', 'no permission ⇒ denied (the OpenAPI document leaves it out)');
  assert.deepEqual([M.everyText('en', 'daily'), M.everyText('en', { dailyAt: 7 }), M.everyText('vi', { dailyAt: 7 }), M.everyText('en', { cron: '*/5 * * * *', tz: 'UTC' }), M.everyText('en', null)],
    ['daily', 'daily at 07:00', 'hằng ngày lúc 07:00', 'cron */5 * * * * (UTC)', '—']);
  const items = [
    { id: 'obc.digest', module: 'obc', kind: 'schedule', label: 'Daily digest', every: 'daily', pending: 1, retry: 0, dead: 2, lastDoneAt: null, lastError: 'boom' },
    { id: 'obc.export', module: 'obc', kind: 'job', label: 'Export', every: null, pending: 0, retry: 0, dead: 0, lastDoneAt: null, lastError: null },
  ];
  const ok = M.jobRows('en', items, ['settings:write'], routes);
  assert.deepEqual(ok.map((r) => [r.id, r.every, r.run]), [['obc.digest', 'daily', { ok: true }], ['obc.export', '—', null]], 'a job is run by enqueue, not from the console');
  assert.deepEqual(M.jobRows('en', items, [], routes)[0].run.lock, { why: 'Needs settings:write.', how: 'Ask an owner for this permission.' });
  assert.match(M.jobRows('en', items, ['settings:write'], { 'core.jobs.list': routes['core.jobs.list'] })[0].run.lock.how, /JOBS_ACTIONS/);
  const status = { subscribers: [{ id: 'obc.audit-copy', module: 'obc', on: ['obc.note.created'] }, { id: 'obc.digest', module: 'obc', on: ['core.clock.daily'] }],
    consumers: [{ consumer: 'obc.digest', pending: 1, done: 3, dead: 0, oldestPendingAt: '2026-12-29T00:00:00.000Z' }, { consumer: 'gone.x', pending: 0, done: 1, dead: 1, oldestPendingAt: null }] };
  const cr = M.consumerRows(status);
  assert.deepEqual(cr.map((r) => [r.consumer, r.on, r.pending, r.done, r.dead, r.registered]),
    [['gone.x', [], 0, 1, 1, false], ['obc.audit-copy', ['obc.note.created'], 0, 0, 0, true], ['obc.digest', ['core.clock.daily'], 1, 3, 0, true]]);
  // writes: nothing is sent until the box is ticked; the key is the one of this sheet (a retry inside the sheet reuses it)
  assert.equal(M.runRequest({ id: 'obc.digest', key: 'k1', confirmed: false }), null);
  assert.deepEqual(M.runRequest({ id: 'obc.digest', key: 'k1', confirmed: true }), { action: 'core.jobs.run', input: { id: 'obc.digest' }, idempotencyKey: 'k1' });
  assert.equal(M.runRequest({ id: 'obc.digest', confirmed: true }), null, 'no key, no write');
  const base = { consumer: 'obc.audit-copy', from: '2026-12-28T10:00', to: '', type: '', subject: '', key: 'k2', confirmed: true };
  assert.deepEqual(M.replayRequest('en', base).request, { action: 'core.events.replay', input: { consumer: 'obc.audit-copy', from: new Date('2026-12-28T10:00').toISOString() }, idempotencyKey: 'k2' });
  assert.equal(M.replayRequest('en', { ...base, confirmed: false }).request, null);
  assert.match(M.replayRequest('en', { ...base, from: '' }).error, /From/);
  assert.match(M.replayRequest('en', { ...base, to: '2026-12-27T10:00' }).error, /after/);
  assert.deepEqual(M.replayRequest('en', { ...base, to: '2026-12-29T10:00', type: 'obc.note.created', subject: 'n:1' }).request.input,
    { consumer: 'obc.audit-copy', from: new Date('2026-12-28T10:00').toISOString(), to: new Date('2026-12-29T10:00').toISOString(), type: 'obc.note.created', subject: 'n:1' });
});

test('p2 / p3 on a real server: the console adds no route; the app mounts the ops actions; the owner reads and writes through them; a reader is refused by the server', { skip }, async () => {
  await seed();
  const plain = await F.consoleServer();
  handles.push(plain);
  const owner0 = await login(plain.app, who.owner);
  const ops0 = Object.values((await plain.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: owner0 })).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id).filter(Boolean);
  for (const id of ['core.jobs.list', 'core.jobs.run', 'core.jobs.cancel', 'core.events.status', 'core.events.replay']) assert.ok(!ops0.includes(id), `console on alone does not mount ${id}`);
  for (const [m, u] of [['GET', '/api/v1/jobs'], ['POST', '/api/v1/jobs/obc.digest/run'], ['GET', '/api/v1/system/events'], ['POST', '/api/v1/system/events/replay']]) {
    assert.equal((await plain.app.inject({ method: m, url: u, headers: { ...owner0, 'idempotency-key': `ob08r3-none-${u}` }, payload: m === 'POST' ? {} : undefined })).statusCode, 404, `${m} ${u}: no route`);
  }
  const me0 = (await plain.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: owner0 })).json().data;
  const r0 = Object.fromEntries(ops0.map((id) => [id, {}]));
  assert.equal(M.opsAvailability(r0, me0.permissions, 'core.jobs.list', 'documents:read'), 'absent', 'the screen says how to mount it');

  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const get = async (h2, u) => s.app.inject({ method: 'GET', url: u, headers: h2 });
  const post = async (h2, u, payload, key) => s.app.inject({ method: 'POST', url: u, headers: { ...h2, ...(key ? { 'idempotency-key': key } : {}) }, payload });
  const me = (await get(owner, '/api/v1/auth/me')).json().data;
  const doc = (await get(owner, '/api/v1/openapi.json')).json();
  const routes = Object.fromEntries(Object.entries(doc.paths).flatMap(([p, ms]) => Object.entries(ms).map(([m, o]) => [o['x-bizcity-action']?.id, { method: m.toUpperCase(), path: p }])).filter(([id]) => id));
  assert.equal(M.opsAvailability(routes, me.permissions, 'core.jobs.list', 'documents:read'), 'ok');
  assert.equal(M.opsAvailability(routes, me.permissions, 'core.events.status', 'reports:read'), 'ok');
  const list = await get(owner, '/api/v1/jobs');
  assert.equal(list.statusCode, 200, list.body);
  const rows = M.jobRows('en', list.json().data.items, me.permissions, routes);
  const digest = rows.find((r) => r.id === 'obc.digest');
  assert.deepEqual([digest.kind, digest.run], ['schedule', { ok: true }]);
  assert.equal(rows.find((r) => r.id === 'obc.export').run, null);
  assert.ok((await post(owner, '/api/v1/jobs/obc.digest/run', { id: 'obc.digest' })).statusCode >= 400, 'a write without Idempotency-Key is refused by the server');
  const req = M.runRequest({ id: 'obc.digest', key: `ob08r3-run-${Date.now()}`, confirmed: true });
  const ran = await post(owner, '/api/v1/jobs/obc.digest/run', req.input, req.idempotencyKey);
  assert.equal(ran.statusCode, 200, ran.body);
  const again = await post(owner, '/api/v1/jobs/obc.digest/run', req.input, req.idempotencyKey);
  assert.equal(again.json().data.eventId, ran.json().data.eventId, 'the same key replays the same answer (a retry in the sheet runs once)');
  assert.ok((await get(owner, '/api/v1/jobs')).json().data.items.find((i) => i.id === 'obc.digest').pending >= 1, 'the run waits for the event runtime');
  const ev = await get(owner, '/api/v1/system/events');
  assert.equal(ev.statusCode, 200, ev.body);
  const cr = M.consumerRows(ev.json().data);
  assert.ok(cr.some((r) => r.consumer === 'obc.audit-copy' && r.registered) && cr.some((r) => r.consumer === 'obc.digest' && r.pending >= 1), JSON.stringify(cr));
  const rr = M.replayRequest('en', { consumer: 'obc.audit-copy', from: new Date(Date.now() - 3600_000).toISOString(), to: '', type: '', subject: '', key: `ob08r3-replay-${Date.now()}`, confirmed: true });
  const rep = await post(owner, '/api/v1/system/events/replay', rr.request.input, rr.request.idempotencyKey);
  assert.equal(rep.statusCode, 200, rep.body);
  assert.equal(typeof rep.json().data.replayed, 'number');
  assert.equal((await post(owner, '/api/v1/system/events/replay', { ...rr.request.input, consumer: 'obc.nobody' }, `ob08r3-replay-x-${Date.now()}`)).statusCode, 404, 'an unknown consumer is refused');

  const reader = await login(s.app, who.reader);
  const rme = (await get(reader, '/api/v1/auth/me')).json().data;
  for (const [m, u, perm] of [['GET', '/api/v1/jobs'], ['POST', '/api/v1/jobs/obc.digest/run'], ['GET', '/api/v1/system/events'], ['POST', '/api/v1/system/events/replay']]) {
    const r = m === 'GET' ? await get(reader, u) : await post(reader, u, m === 'POST' && u.includes('replay') ? rr.request.input : { id: 'obc.digest' }, `ob08r3-reader-${u}`);
    assert.equal(r.statusCode, 403, `reader ${m} ${u}`);
  }
  const rOps = Object.values((await get(reader, '/api/v1/openapi.json')).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id).filter(Boolean);
  assert.ok(!rOps.some((id) => /^core\.(jobs|events)\./.test(id)), "the reader's OpenAPI leaves them out");
  assert.equal(M.opsAvailability({}, rme.permissions, 'core.jobs.list', 'documents:read'), 'denied');
});

// [2026-12-30 06:45 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab: the route in the URL, rows (error cut to 200 in the table), the badge link, the mount hint
test('model p3b: the Dead tab and its receiver filter live in the URL; rows cut the error; the dead badge links to the filtered tab', () => {
  assert.deepEqual(M.parseRoute('#/events?tab=dead&consumer=obc.export'), { page: 'events', q: '', tab: 'dead', consumer: 'obc.export' });
  for (const hsh of ['#/events', '#/events?tab=dead', '#/events?tab=dead&consumer=obc.audit-copy']) assert.equal(M.routeHash(M.parseRoute(hsh)), hsh, `F5 lands on ${hsh}`);
  assert.deepEqual(M.parseRoute('#/events?tab=dead&consumer=a%20b'), { page: 'events', q: '', tab: 'dead' }, 'a receiver id the core would refuse is dropped');
  assert.deepEqual(M.parseRoute('#/events?tab=other'), { page: 'events', q: '' });
  assert.equal(M.deadHref('obc.export'), '#/events?tab=dead&consumer=obc.export');
  const long = 'x'.repeat(500);
  const rows = M.deadRows('en', [{ eventId: 'e1', consumer: 'obc.export', type: 'core.jobs.run', subject: 's', attempts: 5, lastError: long, deadAt: '2026-12-30T01:00:00.000Z' },
    { eventId: 'e2', consumer: 'obc.export', type: 'core.jobs.run', subject: 's', attempts: 5, lastError: null, deadAt: null }]);
  assert.equal(rows[0].errorShort.length, 200); assert.ok(rows[0].errorShort.endsWith('…')); assert.equal(rows[0].error, long, 'the sheet keeps the whole error');
  assert.deepEqual([rows[1].errorShort, rows[1].at], [null, 'before this was recorded']);
  assert.equal(M.deadRows('vi', [{ ...rows[1], lastError: null, deadAt: null }])[0].at, 'trước khi lõi ghi lại');
  assert.match(M.notMountedLock('en', 'core.events.dead').how, /EVENTS_READ_ACTIONS/);
});

test('p3b on a real server: the console mounts core.events.dead; the owner reads dead rows by receiver and page by page; a reader and another tenant see none', { skip }, async () => {
  await seed();
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  await F.seedDead(url, { consumer: 'obc.g5-many', n: 51, error: 'e'.repeat(600) });
  const old = await F.seedDead(url, { consumer: 'obc.g5-old', n: 1, deadAt: null });
  await F.seedDead(url, { tenantCode: 'fresh', consumer: 'obc.g5-other', n: 1 });
  const owner = await login(s.app, who.owner);
  const get = async (h2, u) => s.app.inject({ method: 'GET', url: u, headers: h2 });
  const doc = (await get(owner, '/api/v1/openapi.json')).json();
  const ids = Object.values(doc.paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id).filter(Boolean);
  assert.ok(ids.includes('core.events.dead') && ids.includes('core.events.recent'), 'console on ⇒ EVENTS_READ_ACTIONS mounted');
  const p1 = await get(owner, '/api/v1/system/events/dead?consumer=obc.g5-many');
  assert.equal(p1.statusCode, 200, p1.body);
  const d1 = p1.json().data;
  assert.equal(d1.items.length, 50); assert.ok(d1.nextCursor, 'a second page');
  assert.ok(d1.items.every((i) => i.consumer === 'obc.g5-many' && i.lastError.length === 500 && i.deadAt), 'filtered, error ≤ 500, deadAt set');
  assert.ok(!JSON.stringify(d1).includes('payload-not-shown'), 'never the event payload');
  assert.equal(M.deadRows('en', d1.items)[0].errorShort.length, 200);
  const p2 = (await get(owner, `/api/v1/system/events/dead?consumer=obc.g5-many&cursor=${encodeURIComponent(d1.nextCursor)}`)).json().data;
  assert.equal(p2.items.length, 1); assert.equal(p2.nextCursor, null);
  assert.equal(new Set([...d1.items, ...p2.items].map((i) => i.eventId)).size, 51, 'the two pages do not overlap');
  const o = (await get(owner, '/api/v1/system/events/dead?consumer=obc.g5-old')).json().data.items;
  assert.deepEqual([o.length, o[0].eventId, o[0].deadAt], [1, old[0], null], 'a row that died before the core recorded it');
  assert.equal(M.deadRows('en', o)[0].at, 'before this was recorded');
  assert.equal((await get(owner, '/api/v1/system/events/dead?consumer=obc.g5-other')).json().data.items.length, 0, "another tenant's dead rows stay invisible");
  assert.equal((await get(owner, '/api/v1/system/events/dead?cursor=bad')).statusCode, 400, 'a broken cursor is refused, not read as page one');
  const reader = await login(s.app, who.reader);
  assert.equal((await get(reader, '/api/v1/system/events/dead')).statusCode, 403, 'reports:read is checked by the server');
  const plain = await F.consoleServer({ console: false });
  handles.push(plain);
  assert.equal((await plain.app.inject({ method: 'GET', url: '/api/v1/system/events/dead', headers: await login(plain.app, who.owner) })).statusCode, 404, 'console off ⇒ not mounted');
});

// [2026-12-30 07:06 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab: the route, rows (each event once across the polled page and older pages), the poll line
// [2026-12-30 08:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b: the evidence filters round-trip through the URL (bad values dropped), become the list input with ISO instants
//   (from not before to ⇒ said, no call), the actor is shown as written, list rows carry no changes
test('model p4b: evidence filters in the URL, the list input, from/to, actor text, rows', () => {
  const r = M.parseRoute('#/logs?tab=evidence&action=obc.note.create&actor=user%3A4&ok=false&from=2026-12-30T07%3A00&to=2026-12-31&ev=12');
  assert.deepEqual(r, { page: 'logs', q: '', tab: 'evidence', ev: '12', action: 'obc.note.create', actor: 'user:4', ok: 'false', from: '2026-12-30T07:00', to: '2026-12-31' });
  assert.equal(M.parseRoute(M.routeHash(r)).ev, '12'); assert.deepEqual(M.parseRoute(M.routeHash(r)), r, 'round trip');
  assert.deepEqual(M.parseRoute('#/logs?tab=evidence&ok=maybe&from=yesterday&action='), { page: 'logs', q: '', tab: 'evidence' }, 'bad values dropped');
  assert.deepEqual(M.parseRoute('#/logs?ok=false&action=x'), { page: 'logs', q: '', tab: 'requests' }, 'filters belong to the evidence tab only');
  const q = M.evidenceListInput('en', r, '40');
  assert.deepEqual(Object.keys(q.input), ['action', 'actor', 'ok', 'from', 'to', 'cursor']);
  assert.equal(q.input.from, new Date('2026-12-30T07:00').toISOString(), 'a typed time is the browser\'s local time, sent as an instant');
  assert.equal(q.input.to, new Date('2026-12-31T00:00').toISOString(), 'a date alone is its midnight');
  assert.deepEqual(M.evidenceListInput('en', { from: '2026-12-31T00:00', to: '2026-12-30T00:00' }), { error: '"From" must be before "To".' });
  assert.deepEqual(M.evidenceListInput('vi', { from: '2026-12-30T00:00', to: '2026-12-30T00:00' }), { error: '"Từ" phải trước "Đến".' });
  assert.deepEqual(M.evidenceListInput('en', {}), { input: {} });
  assert.equal(M.actorText({ kind: 'user', id: 'user:4' }), 'user:4');
  assert.equal(M.actorText({ kind: 'apikey', id: '2', via: 'app:x' }), 'apikey:2 via app:x');
  const rows = M.evidenceListRows([{ id: '9', at: '2026-12-30T00:00:00.000Z', actor: { kind: 'user', id: 'user:4', via: null }, action: 'a.b', object: { type: 'obc_note', id: '7' }, result: { ok: false, code: 'FORBIDDEN' }, chain: { seq: '5' } }]);
  assert.deepEqual(rows, [{ key: '9', id: '9', seq: '5', at: '2026-12-30T00:00:00.000Z', actor: 'user:4', action: 'a.b', object: 'obc_note 7', ok: false, code: 'FORBIDDEN' }]);
});

test('model p3c: the Recent tab and its type filter live in the URL; rows dedupe the polled page and older pages; the poll line', () => {
  assert.deepEqual(M.parseRoute('#/events?tab=recent&type=obc.note.created'), { page: 'events', q: '', tab: 'recent', type: 'obc.note.created' });
  for (const hsh of ['#/events?tab=recent', '#/events?tab=recent&type=core.jobs.run']) assert.equal(M.routeHash(M.parseRoute(hsh)), hsh, `F5 lands on ${hsh}`);
  assert.deepEqual(M.parseRoute('#/events?tab=recent&type=Bad'), { page: 'events', q: '', tab: 'recent' }, 'a type event_outbox would refuse is dropped');
  assert.equal(M.RECENT_POLL_MS, 5000);
  const ev = (id, d = { pending: 0, done: 0, dead: 0, skipped: 0 }) => ({ eventId: id, type: 'obc.note.created', subject: 's', source: 'obc', actorKind: 'user', actorId: '7', occurredAt: '2026-12-30T01:00:00.000Z', deliveries: d });
  const rows = M.recentRows('en', [ev('e3'), ev('e2', { pending: 1, done: 2, dead: 1, skipped: 0 })], [ev('e2'), ev('e1')]);
  assert.deepEqual(rows.map((r) => r.eventId), ['e3', 'e2', 'e1'], 'an event that moved into the polled page is not shown twice');
  assert.deepEqual([rows[0].total, rows[1].total, rows[1].actor], [0, 4, 'user:7']);
  assert.deepEqual([M.pollState(false, false, false), M.pollState(true, false, false), M.pollState(false, false, true), M.pollState(true, true, true)], ['live', 'paused', 'hidden', 'failed']);
});

test('p3c on a real server: the owner reads recent events with delivery counts, by type and page by page; never the payload; a reader and another tenant see none', { skip }, async () => {
  await seed();
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  await F.seedDead(url, { consumer: 'obc.g6-recv', type: 'obc.g6.made', n: 51, subject: 'g6' });
  await F.seedDead(url, { tenantCode: 'fresh', consumer: 'obc.g6-other', type: 'obc.g6.made', n: 1, subject: 'g6-other' });
  const owner = await login(s.app, who.owner);
  const get = async (h2, u) => s.app.inject({ method: 'GET', url: u, headers: h2 });
  const p1 = await get(owner, '/api/v1/system/events/recent?type=obc.g6.made');
  assert.equal(p1.statusCode, 200, p1.body);
  const d1 = p1.json().data;
  assert.equal(d1.items.length, 50); assert.ok(d1.nextCursor);
  assert.ok(d1.items.every((i) => i.type === 'obc.g6.made' && i.subject.startsWith('g6:') && i.deliveries.dead === 1 && i.source === 'obc'), 'filtered by type, own tenant only, counts');
  assert.ok(!JSON.stringify(d1).includes('payload-not-shown'), 'never the event payload');
  const p2 = (await get(owner, `/api/v1/system/events/recent?type=obc.g6.made&cursor=${encodeURIComponent(d1.nextCursor)}`)).json().data;
  assert.deepEqual([p2.items.length, p2.nextCursor], [1, null]);
  assert.equal(M.recentRows('en', d1.items, p2.items).length, 51, 'the two pages make 51 rows, none twice');
  assert.equal((await get(owner, '/api/v1/system/events/recent?type=obc.g6.made&cursor=bad')).statusCode, 400);
  const reader = await login(s.app, who.reader);
  assert.equal((await get(reader, '/api/v1/system/events/recent')).statusCode, 403, 'reports:read is checked by the server');
});

// [2026-12-30 07:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — collection draft model: route, form ⇄ spec (the server's rules said under the field), the code preview equals the
//   server's collectionModuleText, call outcomes (step-up ⇒ password, dev only, stale plan, refused file), plan rows
test('model m1–m5: the migrations route, form ⇒ spec with field errors, the code preview is the server text, outcomes and plan rows', async () => {
  assert.deepEqual(M.parseRoute('#/migrations'), { page: 'migrations', q: '' });
  assert.deepEqual(M.parseRoute('#/migrations?collection=obc.note'), { page: 'migrations', q: '', collection: 'obc.note' });
  assert.equal(M.routeHash(M.parseRoute('#/migrations?collection=obc.note')), '#/migrations?collection=obc.note');
  assert.deepEqual(M.parseRoute('#/migrations?collection=Bad Key'), { page: 'migrations', q: '' });
  assert.equal(M.tableOfKey('support.feed-back'), 'support_feed_back');
  const bad = M.specOf('en', { key: 'Nope', label: '', archive: true, write: '', read: 'documents', fields: [{ ...M.blankField(), name: 'id' }, { ...M.blankField(), name: 'x', kind: 'enum' },
    { ...M.blankField(), name: 'x', kind: 'number', def: 'abc' }, { ...M.blankField(), name: 'r', kind: 'ref', to: 'nope' }] });
  assert.equal(bad.spec, null);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['fields.0.name', 'fields.1.values', 'fields.2.def', 'fields.2.name', 'fields.3.to', 'key', 'label', 'read', 'write'].sort());
  assert.equal(bad.errors['fields.0.name'], 'id is a system column.'); assert.equal(bad.errors['fields.2.name'], 'Field x appears twice.');
  assert.equal(M.specOf('vi', { ...M.blankForm(), key: 'x' }).errors.key, 'Dùng module.tên: chữ thường, số, gạch ngang.');
  const form = { key: 'support.feedback', label: 'Feedback', archive: true, read: 'documents:read', write: 'documents:write', fields: [
    { ...M.blankField(), name: 'title', label: 'Title', search: true }, { ...M.blankField(), name: 'rating', kind: 'number', label: 'Rating', def: '0' },
    { ...M.blankField(), name: 'note', label: 'Note', required: false }, { ...M.blankField(), name: 'mood', kind: 'enum', label: 'Mood', values: 'good, bad' },
    { ...M.blankField(), name: 'owner', kind: 'ref', label: 'Owner', to: 'obc.note', required: false }, { ...M.blankField(), name: 'sku', kind: 'code', label: 'SKU' }] };
  const ok = M.specOf('en', form);
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.spec.fields[1], { name: 'rating', kind: 'number', label: 'Rating', default: 0 });
  assert.deepEqual(ok.spec.fields[3].values, ['good', 'bad']);
  assert.deepEqual(ok.spec.permissions, { read: 'documents:read', write: 'documents:write' }); assert.equal(ok.spec.lifecycle, 'archive');
  const MC = await import('../../platform/dist/core/migration-console.js');
  const server = MC.collectionModuleText(ok.spec, { generatedAt: 'x' });
  assert.ok(server.includes(M.previewCode(ok.spec)), 'the preview is exactly the declaration the server writes');
  MC.CollectionSpec.parse(ok.spec); // the server accepts the spec the form builds
  const ro = M.specOf('en', { ...form, archive: false, write: '' });
  assert.deepEqual(ro.spec.permissions, { read: 'documents:read' }); MC.CollectionSpec.parse(ro.spec);
  const ent = { key: 'obc.note', label: 'Note', permissions: { read: 'documents:read', write: 'documents:write' }, actions: { archive: 'obc.note.archive' },
    fields: [{ name: 'title', label: 'Title', kind: 'text', required: true, search: true }, { name: 'body', label: 'Body', kind: 'longtext', required: false, default: '' }] };
  const ef = M.formFromEntity(ent);
  assert.deepEqual([ef.key, ef.archive, ef.fields.map((f) => [f.name, f.kind, f.required, f.search])], ['obc.note', true, [['title', 'text', true, true], ['body', 'text', false, false]]]);
  const E = (code, reason, extra = {}) => Object.assign(new Error(code), { code, details: { reason, ...extra } });
  assert.deepEqual(['AUTH_STEP_UP_REQUIRED', 'MIGRATION_CONSOLE_DEV_ONLY'].map((r) => M.migOutcome(E('FORBIDDEN', r))), ['stepUp', 'devOnly']);
  assert.deepEqual(['MIGRATION_PLAN_STALE', 'MIGRATION_DESTRUCTIVE_UNREVIEWED', 'MIGRATION_PENDING', 'MIGRATION_DRAFT_WAITING'].map((r) => M.migOutcome(E('CONFLICT', r))), ['stale', 'refused', 'pending', 'waiting']);
  assert.equal(M.migOutcome(E('NOT_READY', 'MIGRATION_DRAFT_NO_OWNER_URL')), 'notReady');
  const sent = [];
  const fake = (seq) => async (id, input) => { sent.push(input); const x = seq.shift(); if (x instanceof Error) throw x; return x; };
  const r0 = await M.migCall(fake([E('FORBIDDEN', 'AUTH_STEP_UP_REQUIRED')]), 'core.migrations.apply', { confirm: 'apply' }, '');
  assert.deepEqual([r0.status, r0.wrong, sent[0]], ['needPassword', false, { confirm: 'apply' }], 'no password yet ⇒ ask for it, nothing extra sent');
  sent.length = 0;
  const r1 = await M.migCall(fake([{ applied: [] }]), 'core.migrations.apply', { confirm: 'apply' }, 'pw');
  assert.deepEqual([r1.status, sent[0]], ['ok', { confirm: 'apply', confirmPassword: 'pw' }], 'the password goes inline as confirmPassword');
  const r2 = await M.migCall(fake([E('FORBIDDEN', 'AUTH_STEP_UP_REQUIRED')]), 'x', {}, 'wrong');
  assert.deepEqual([r2.status, r2.wrong, M.migMessage('en', r2)], ['needPassword', true, 'Wrong password.']);
  assert.equal(M.migMessage('en', { status: 'refused', error: E('CONFLICT', 'MIGRATION_DESTRUCTIVE_UNREVIEWED', { files: ['0006_x.sql'] }) }), 'Stopped: 0006_x.sql drops data and has no review marker. Nothing was applied.');
  const rows = M.planRows('en', { pending: [{ file: '0006_x.sql', source: 'app', verdict: 'refused', statements: [{ line: 3, kind: 'drop-column', text: 'DROP COLUMN note' }] },
    { file: '0005_y.sql', source: 'app', verdict: 'reviewed', reason: 'checked', statements: [] }] });
  assert.deepEqual(rows.map((r) => [r.verdict, r.statements, M.verdictTone(r.verdict)]), [['refused', [':3 DROP COLUMN note'], 'danger'], ['reviewed', [], 'success']]);
  assert.match(rows[0].todo, /destructive-reviewed/); assert.equal(rows[1].todo, 'Reviewed: checked');
  assert.equal(M.draftTable('0007_draft_support_feedback.sql.draft'), 'support_feedback');
});

// [2026-12-29 12:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p3 Live chip: the notification stream read with fetch + Bearer + Last-Event-ID (EventSource cannot send Bearer)
test('model p3 Live: SSE parser across chunks, the chip state from every frame, back-off', () => {
  const a = M.parseSse('retry: 2000\n\nevent: ready\ndata: {"cursor":"5"}\n\n: ping\n\nid: 6\nevent: notifi');
  assert.deepEqual(a.events, [{ event: 'ready', id: null, data: { cursor: '5' } }]);
  const b = M.parseSse(a.rest + 'cation\ndata: {"title":"Hi",\ndata: "id":"6"}\n\nevent: end\ndata: {"reason":"reconnect"}\n\n');
  assert.deepEqual(b.events.map((e) => [e.event, e.id, e.data]), [['notification', '6', { title: 'Hi', id: '6' }], ['end', null, { reason: 'reconnect' }]]);
  assert.equal(b.rest, '');
  let s = M.liveStart();
  assert.equal(s.status, 'connecting');
  s = M.liveStep(s, { http: 200 }); s = M.liveStep(s, { event: 'ready', data: { cursor: '5' } });
  assert.deepEqual([s.status, s.cursor], ['live', '5']);
  s = M.liveStep(s, { event: 'notification', id: '6', data: { title: 'Hi' } });
  assert.deepEqual([s.count, s.last, s.cursor], [1, 'Hi', '6'], 'the cursor moves with every id (Last-Event-ID on reconnect)');
  assert.equal(M.liveChip('en', s).text, 'Live · 1 new');
  const r = M.liveStep(s, { event: 'reset', data: { reason: 'unknown_cursor', cursor: '9' } });
  assert.deepEqual([r.cursor, r.reload], ['9', true], 'reset ⇒ reload the list, go on from the new cursor');
  s = M.liveStep(s, { event: 'end', data: { reason: 'reconnect' } });
  assert.equal(s.status, 'reconnecting');
  assert.equal(M.liveStep(s, { event: 'end', data: { reason: 'revoked' } }).reason, 'session');
  assert.deepEqual([M.liveStep(M.liveStart(), { http: 404 }).status, M.liveStep(M.liveStart(), { http: 404 }).reason], ['off', 'absent']);
  assert.match(M.liveChip('en', M.liveStep(M.liveStart(), { http: 404 })).title, /mountNotificationStreamRoutes/);
  assert.equal(M.liveStep(M.liveStart(), { http: 401 }).reason, 'session');
  assert.equal(M.liveStep(M.liveStart(), { error: 'network' }).status, 'reconnecting');
  assert.equal(M.liveChip('vi', M.liveStart()).text, 'Đang nối…');
  assert.deepEqual([0, 1, 5, 9].map(M.retryDelay), [1000, 2000, 30000, 30000]);
  assert.equal(M.streamHeaders('tok', null).authorization, 'Bearer tok');
  assert.deepEqual(M.streamHeaders('tok', '6'), { authorization: 'Bearer tok', accept: 'text/event-stream', 'last-event-id': '6' });
});

test('p3 Live on a real server: the app mounts the stream (extend); the owner gets ready + a notification + end; a reset on an unknown cursor; a guest is refused', { skip }, async () => {
  await seed();
  const { mountNotificationStreamRoutes, openNotificationStreams } = await import('../../platform/dist/core/events-stream.js');
  const s = await F.consoleServer({ actions: await F.opsActions(), extend: (app) => mountNotificationStreamRoutes(app, { maxMs: 3000, pollMs: 100 }) });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const me = (await s.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: owner })).json().data;
  const pg = (await import('node:module')).createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  // the stream gives what arrives AFTER it opens: open it, then a notification for the owner comes in
  const open = s.app.inject({ method: 'GET', url: '/api/v1/notifications/stream', headers: M.streamHeaders(owner.authorization.slice(7), null) });
  for (let i = 0; i < 100 && openNotificationStreams() === 0; i++) await new Promise((ok) => setTimeout(ok, 50)); // wait until the stream is open (no race under load)
  assert.ok(openNotificationStreams() > 0, 'the stream opened');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    const t = (await c.query("SELECT id FROM tenants WHERE code = 'main'")).rows[0].id;
    await c.query('INSERT INTO notifications (tenant_id, source, recipient_user_id, title) VALUES ($1, $2, $3, $4)', [t, 'obc', me.user.id, 'Digest ready']);
  } finally { await c.end(); }
  const r = await open;
  let st = M.liveStep(M.liveStart(), { http: r.statusCode });
  for (const e of M.parseSse(r.body).events) st = M.liveStep(st, e);
  assert.equal(r.statusCode, 200, r.body.slice(0, 300));
  assert.match(r.headers['content-type'], /text\/event-stream/);
  assert.deepEqual([st.status, st.count, st.last], ['reconnecting', 1, 'Digest ready'], 'ready ⇒ the notification ⇒ end reconnect (maxMs)');
  const reset = await s.app.inject({ method: 'GET', url: '/api/v1/notifications/stream', headers: M.streamHeaders(owner.authorization.slice(7), '999999999') });
  let rs = M.liveStart();
  for (const e of M.parseSse(reset.body).events) rs = M.liveStep(rs, e);
  assert.equal(rs.reload, true, 'an unknown Last-Event-ID ⇒ reset ⇒ the chip reloads');
  const guest = await s.app.inject({ method: 'GET', url: '/api/v1/notifications/stream' });
  assert.equal(guest.statusCode, 401);
  assert.equal(M.liveStep(M.liveStart(), { http: guest.statusCode }).reason, 'session');
  const plain = await F.consoleServer();
  handles.push(plain);
  const p = await plain.app.inject({ method: 'GET', url: '/api/v1/notifications/stream', headers: await login(plain.app, who.owner) });
  assert.equal(p.statusCode, 404, 'the console does not mount the stream');
  assert.equal(M.liveStep(M.liveStart(), { http: p.statusCode }).reason, 'absent');
});

// [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6 API Playground: operations only from the caller's own OpenAPI document, requests built from the schema,
//   the token never in a model value or a curl line, a write only from a ticked sheet with a new Idempotency-Key per send; the server decides (owner sends, reader refused).
const DOC = {
  paths: {
    '/api/v1/obc/notes': {
      get: { summary: 'List notes', parameters: [{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }], 'x-bizcity-action': { id: 'obc.note.list', permission: 'documents:read', effect: 'read', idempotency: 'none' } },
      post: { summary: 'Create a note', parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title', 'n'], properties: { title: { type: 'string' }, n: { type: 'integer' }, kind: { enum: ['a', 'b'] }, body: { type: 'string', default: '' } } } } } },
        'x-bizcity-action': { id: 'obc.note.create', permission: 'documents:write', effect: 'write', idempotency: 'optional' } },
    },
    '/api/v1/obc/notes/{id}': { get: { summary: 'One note', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], 'x-bizcity-action': { id: 'obc.note.view', permission: 'documents:read', effect: 'read', idempotency: 'none' } } },
    '/api/v1/health': { get: { summary: 'Health' } },
  },
};

test('model p5 · p6: route, operations of the document, body template, request, curl with $TOKEN, write only after confirmation with a new key', () => {
  assert.deepEqual(M.parseRoute('#/playground?q=note&op=obc.note.view'), { page: 'playground', q: 'note', op: 'obc.note.view' });
  assert.deepEqual(M.parseRoute('#/playground'), { page: 'playground', q: '' });
  assert.equal(M.routeHash(M.parseRoute('#/playground?q=note&op=obc.note.view')), '#/playground?q=note&op=obc.note.view', 'F5 lands on the same operation');
  assert.deepEqual(M.parseRoute('#/jobs'), { page: 'jobs', q: '' }, 'other pages unchanged');
  const all = M.playgroundOps(DOC);
  assert.deepEqual([all.total, all.ops.map((o) => `${o.method} ${o.id} ${o.effect}`)], [3, ['POST obc.note.create write', 'GET obc.note.list read', 'GET obc.note.view read']], 'an operation without x-bizcity-action is not listed');
  assert.deepEqual(M.playgroundOps(DOC, 'NOTES/{').ops.map((o) => o.id), ['obc.note.view']);
  assert.equal(M.playgroundOps(DOC, 'zzz').ops.length, 0);
  assert.equal(M.playgroundOps(null).total, 0);
  const create = all.ops[0]; const view = all.ops[2]; const list = all.ops[1];
  assert.deepEqual(create.params, [], 'the Idempotency-Key header is not a field: the console makes it');
  assert.deepEqual(JSON.parse(M.bodyTemplate(create.body)), { title: '', n: 0 }, 'required fields with a sample value');
  assert.deepEqual(M.bodyFields(create.body), { required: ['title', 'n'], optional: ['kind', 'body'] });
  assert.equal(M.bodyTemplate(null), '');
  assert.match(M.buildRequest('en', view, {}).error, /id is required/);
  assert.deepEqual(M.buildRequest('en', view, { id: 'a/b c' }).request, { method: 'GET', url: '/api/v1/obc/notes/a%2Fb%20c' }, 'path values are encoded');
  assert.deepEqual(M.buildRequest('en', list, { q: '' }).request, { method: 'GET', url: '/api/v1/obc/notes' });
  assert.deepEqual(M.buildRequest('en', list, { q: 'x&y' }).request, { method: 'GET', url: '/api/v1/obc/notes?q=x%26y' });
  assert.match(M.buildRequest('en', create, {}, '{bad').error, /not valid JSON/);
  assert.match(M.buildRequest('vi', create, {}, '[1]').error, /đối tượng JSON/);
  assert.match(M.buildRequest('en', create, {}, '').error, /JSON object/, 'a required body cannot be empty');
  const built = M.buildRequest('en', create, {}, '{"title":"x","n":1}').request;
  assert.deepEqual(built, { method: 'POST', url: '/api/v1/obc/notes', body: { title: 'x', n: 1 } });
  const curl = M.curlOf('https://api.example.test/', built, 'write');
  assert.match(curl, /^curl -X POST 'https:\/\/api\.example\.test\/api\/v1\/obc\/notes' -H "Authorization: Bearer \$TOKEN"/);
  assert.match(curl, /"Idempotency-Key: \$\(uuidgen\)"/, 'a new key on every run of the curl line');
  assert.match(M.curlOf('', { method: 'POST', url: '/x', body: { t: "it's" } }, 'write'), /--data '\{"t":"it'\\''s"\}'/, 'shell quoting of a quote');
  assert.doesNotMatch(M.curlOf('', M.buildRequest('en', view, { id: '1' }).request, 'read'), /Idempotency-Key|--data/, 'a read has no key and no body');
  assert.equal(M.writeSend(null), null);
  assert.equal(M.writeSend({ request: built, key: 'k-1', confirmed: false }), null, 'not ticked ⇒ nothing is sent');
  assert.equal(M.writeSend({ request: built, key: '', confirmed: true }), null, 'no key ⇒ nothing is sent');
  assert.deepEqual(M.writeSend({ request: built, key: 'k-1', confirmed: true }), { ...built, idempotencyKey: 'k-1' });
  assert.deepEqual(M.sendHeaders('tok', { ...built, idempotencyKey: 'k-1' }), { authorization: 'Bearer tok', accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': 'k-1' });
  assert.deepEqual(M.sendHeaders(undefined, { method: 'GET', url: '/x' }), { accept: 'application/json' });
  assert.equal(M.prettyBody('en', '{"ok":true}'), '{\n  "ok": true\n}');
  assert.match(M.prettyBody('en', 'x'.repeat(50), 10), /^x{10}\n… \(cut at 10 characters\)$/);
  for (const k of Object.keys(M.MSG.en).filter((k) => k.startsWith('pg.') || k === 'nav.playground')) assert.ok(M.MSG.vi[k], `vi has ${k}`);
});

test('p5 · p6 on a real server: the owner\'s document builds requests that the server answers; a write needs a key; a reader\'s document leaves writes out and the server refuses them', { skip }, async () => {
  await seed();
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const token = owner.authorization.slice(7);
  const send = (req, tok = token) => s.app.inject({ method: req.method, url: req.url, headers: M.sendHeaders(tok, req), ...(req.body !== undefined ? { payload: JSON.stringify(req.body) } : {}) });
  const doc = (await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: owner })).json();
  const ops = M.playgroundOps(doc).ops;
  const create = ops.find((o) => o.method === 'POST' && o.path === '/api/v1/obc/notes');
  const view = ops.find((o) => o.method === 'GET' && o.path === '/api/v1/obc/notes/{id}');
  const jobs = ops.find((o) => o.id === 'core.jobs.list');
  assert.ok(create && view && jobs, ops.map((o) => o.id).join(' '));
  assert.equal(create.effect, 'write');
  assert.ok(JSON.parse(M.bodyTemplate(create.body)).title !== undefined, 'the body box starts from the request schema');
  const r1 = await send(M.buildRequest('en', jobs, {}).request);
  assert.equal(r1.statusCode, 200, r1.body);
  assert.ok(r1.headers['x-request-id'], 'the response panel shows a request id');
  const built = M.buildRequest('en', create, {}, JSON.stringify({ title: `pg ${Date.now()}` })).request;
  assert.equal(M.writeSend({ request: built, key: 'k', confirmed: false }), null);
  const w1 = M.writeSend({ request: built, key: `ob08r3-pg-${Date.now()}-a`, confirmed: true });
  const made = await send(w1);
  assert.ok(made.statusCode === 200 || made.statusCode === 201, made.body);
  const id = made.json().data.id;
  const w2 = M.writeSend({ request: built, key: `ob08r3-pg-${Date.now()}-b`, confirmed: true });
  const made2 = await send(w2);
  assert.notEqual(made2.json().data.id, id, 'a new key per send ⇒ a second send is a second write');
  const got = await send(M.buildRequest('en', view, { id: String(id) }).request);
  assert.equal(got.statusCode, 200, got.body);
  assert.equal(String(got.json().data.id), String(id));
  const curl = M.curlOf('http://127.0.0.1:3000', built, 'write');
  assert.ok(!curl.includes(token) && curl.includes('$TOKEN'), 'the curl line never carries the session token');
  assert.equal((await send(built, null)).statusCode, 401, 'without the session the server refuses');

  const reader = await login(s.app, who.reader);
  const rOps = M.playgroundOps((await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: reader })).json()).ops;
  assert.ok(!rOps.some((o) => o.id === create.id || o.id === 'core.jobs.list'), "the reader's playground does not list what it may not call");
  const rw = await send({ ...w1, idempotencyKey: `ob08r3-pg-r-${Date.now()}` }, reader.authorization.slice(7));
  assert.equal(rw.statusCode, 403, 'a request copied from the owner is refused by the server');
});

// [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs: route, request rows, the inspector mode line, the sampling button (Q8) and its sheet, the evidence id box and
//   the hash verdict; on a real server the owner reads traces / one trace / links / pack and one evidence record, the sample write is refused outside sampled mode, a reader is refused.
test('model p4: route, rows, mode line, sampling button with reasons, sample write only after confirmation, evidence id and verdict', () => {
  const T = '0123456789abcdef0123456789abcdef';
  assert.deepEqual(M.parseRoute(`#/logs?trace=${T}`), { page: 'logs', q: '', tab: 'requests', trace: T });
  assert.deepEqual(M.parseRoute('#/logs?trace=nope'), { page: 'logs', q: '', tab: 'requests' }, 'a bad trace id is dropped');
  assert.deepEqual(M.parseRoute('#/logs?tab=evidence&ev=42'), { page: 'logs', q: '', tab: 'evidence', ev: '42' });
  assert.deepEqual(M.parseRoute('#/logs?tab=evidence&ev=1;drop'), { page: 'logs', q: '', tab: 'evidence' });
  for (const hsh of [`#/logs?trace=${T}`, '#/logs?tab=evidence&ev=42', '#/logs']) assert.equal(M.routeHash(M.parseRoute(hsh)), hsh, `round trip ${hsh}`);
  const rows = M.logRows('en', [{ traceId: T, root: 'POST /api/v1/obc/notes', startedAt: '2026-12-29T08:00:00.000Z', durationMs: 38, sqlCount: 4, errors: 0, rejected: 0 },
    { traceId: 'b'.repeat(32), root: 'POST /x', durationMs: 3, sqlCount: 0, errors: 0, rejected: 1 }, { traceId: 'c'.repeat(32), root: 'GET /y', errors: 2 }]);
  assert.deepEqual(rows.map((r) => [r.request, r.ms, r.sql, r.result.text, r.result.tone]), [['POST /api/v1/obc/notes', 38, 4, 'ok', null], ['POST /x', 3, 0, '1 refused', 'warning'], ['GET /y', 0, 0, '2 error', 'danger']]);
  const now = Date.parse('2026-12-29T08:00:00Z'); const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  assert.equal(M.modeText('en', { enabled: false }), null);
  assert.equal(M.modeText('en', { enabled: true, mode: 'dev' }), 'Inspector mode: dev · every request captured');
  assert.equal(M.modeText('en', { enabled: true, mode: 'sampled', sampling: null }, now), 'Inspector mode: sampled · not capturing');
  assert.equal(M.modeText('en', { enabled: true, mode: 'sampled', sampling: { rate: 0.05, until: now + 900_000 } }, now, hhmm), 'Inspector mode: sampled · capturing 5 % until 08:15');
  assert.equal(M.modeText('en', { enabled: true, mode: 'sampled', sampling: { rate: 0.05, until: now - 1 } }, now), 'Inspector mode: sampled · not capturing', 'an expired flag is not live');
  const R = { 'core.inspect.sample': { method: 'POST', path: '/api/v1/system/inspect/sample' } };
  const sampled = { enabled: true, mode: 'sampled', sampling: null };
  assert.equal(M.sampleControl('en', { enabled: false }, R, ['*']), null);
  assert.deepEqual(M.sampleControl('en', sampled, R, ['devtools:write']), { action: 'start' });
  assert.deepEqual(M.sampleControl('en', { ...sampled, sampling: { rate: 0.05, until: now + 1000 } }, R, ['devtools:write'], now), { action: 'stop' });
  assert.match(M.sampleControl('en', sampled, R, ['devtools:read']).lock.why, /devtools:write/, 'no permission ⇒ locked with the permission');
  assert.match(M.sampleControl('en', sampled, {}, ['devtools:write']).lock.how, /inspectSampleAction/, 'not mounted ⇒ how to mount the one action, not the read set');
  assert.match(M.sampleControl('en', { enabled: true, mode: 'dev' }, R, ['devtools:write']).lock.why, /dev mode/, 'dev mode ⇒ locked, says why');
  assert.match(M.notMountedLock('en', 'core.evidence.get').how, /EVIDENCE_ACTIONS/);
  assert.equal(M.sampleRequest({ action: 'start', key: 'k', confirmed: false }), null, 'not ticked ⇒ nothing is sent');
  assert.equal(M.sampleRequest({ action: 'bogus', key: 'k', confirmed: true }), null);
  assert.deepEqual(M.sampleRequest({ action: 'start', key: 'k', confirmed: true }), { action: 'core.inspect.sample', input: { rate: 0.05, minutes: 15 }, idempotencyKey: 'k' });
  assert.deepEqual(M.sampleRequest({ action: 'stop', key: 'k2', confirmed: true }).input, { off: true });
  assert.deepEqual(M.evidenceId('en', ' 42 '), { id: '42' });
  assert.match(M.evidenceId('vi', '4a').error, /số nguyên/);
  assert.deepEqual(['ev.valid', 'ev.broken', 'ev.unlinked', 'ev.legacy'].map((k) => M.tr('en', k)),
    [{ hashValid: true, linked: true }, { hashValid: false, linked: true }, { hashValid: true, linked: false }, { hashValid: null, linked: null }].map((v) => M.evidenceVerdict('en', { verify: v }).text));
  assert.deepEqual(M.traceFacts({ durationMs: 5, sqlCount: 2, spans: [{ spanId: 'a', attributes: { 'http.response.status_code': 201 } }, { spanId: 'b', parentSpanId: 'a' }], actions: [{ action: 'obc.note.create', outcome: 'ok', durationMs: 3 }] }),
    { status: 201, actions: [{ action: 'obc.note.create', outcome: 'ok', code: null, ms: 3 }], spans: 2, sql: 2, ms: 5 });
  for (const k of Object.keys(M.MSG.en).filter((k) => /^(log|ev)\./.test(k) || k === 'nav.logs')) assert.ok(M.MSG.vi[k], `vi has ${k}`);
});

test('p4 on a real server: the owner reads recent requests, one trace, its links and pack, and the evidence of a write; sampling is refused outside sampled mode; a reader is refused', { skip }, async () => {
  await seed();
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const get = (h2, u) => s.app.inject({ method: 'GET', url: u, headers: h2 });
  // the test profile keeps the inspector off (NODE_ENV=test); turn on the dev inspector of this process, as INSPECTOR=dev does on a development machine
  const C = await import('../../platform/dist/inspect/collector.js');
  const T2 = await import('../../platform/dist/core/tracing.js');
  const { env } = await import('../../platform/dist/config/env.js');
  const wasOn = C.inspectorEnabled(); const otel = env.OTEL_SDK_DISABLED;
  if (!wasOn) { env.OTEL_SDK_DISABLED = ''; T2.initTracing(); C.enableInspector(); } // real spans, no exporter: they go only to the in-process inspector
  try {
  const made = await s.app.inject({ method: 'POST', url: '/api/v1/obc/notes', headers: { ...owner, 'idempotency-key': `ob08r3-log-${Date.now()}` }, payload: { title: 'log me' } });
  assert.ok(made.statusCode < 300, made.body);
  const list = await get(owner, '/api/v1/system/inspect/traces?limit=50');
  assert.equal(list.statusCode, 200, list.body);
  const data = list.json().data;
  assert.equal(data.enabled, true, 'the dev profile runs the inspector');
  assert.equal(M.modeText('en', data), 'Inspector mode: dev · every request captured');
  const row = M.logRows('en', data.traces).find((r) => r.request.includes('POST /api/v1/obc/notes'));
  assert.ok(row, JSON.stringify(data.traces.map((x) => x.root)));
  const doc = (await get(owner, '/api/v1/openapi.json')).json();
  const routes = Object.fromEntries(Object.entries(doc.paths).flatMap(([p, ms]) => Object.entries(ms).map(([m, o]) => [o['x-bizcity-action']?.id, { method: m.toUpperCase(), path: p }])).filter(([id]) => id));
  const me = (await get(owner, '/api/v1/auth/me')).json().data;
  assert.match(M.sampleControl('en', data, routes, me.permissions).lock.why, /dev mode/, 'the app mounts the sample action, but the inspector is in dev mode');
  const sam = await s.app.inject({ method: 'POST', url: '/api/v1/system/inspect/sample', headers: { ...owner, 'idempotency-key': `ob08r3-sample-${Date.now()}` }, payload: { rate: 0.05, minutes: 15 } });
  assert.ok(sam.statusCode >= 400 && sam.statusCode !== 404, `the server refuses sampling in dev mode too: ${sam.statusCode} ${sam.body.slice(0, 200)}`);
  const tr1 = await get(owner, `/api/v1/system/inspect/traces/${row.traceId}`);
  assert.equal(tr1.statusCode, 200, tr1.body);
  const facts = M.traceFacts(tr1.json().data);
  assert.ok(facts.status === 200 || facts.status === 201, JSON.stringify(facts));
  assert.ok(facts.actions.some((a) => a.action.startsWith('obc.note.')), JSON.stringify(facts.actions));
  const links = await get(owner, `/api/v1/system/inspect/traces/${row.traceId}/links`);
  assert.equal(links.statusCode, 200, links.body);
  const audit = links.json().data.audit.find((a) => String(a.action).startsWith('obc.note.'));
  assert.ok(audit, links.body);
  assert.equal((await get(owner, `/api/v1/system/inspect/traces/${row.traceId}/pack`)).statusCode, 200, 'the trace pack downloads');
  const ev = await get(owner, `/api/v1/evidence/${M.evidenceId('en', String(audit.id)).id}`);
  assert.equal(ev.statusCode, 200, ev.body);
  assert.equal(ev.json().data.action, audit.action);
  assert.ok(['hash checked · linked', 'before the hash chain'].includes(M.evidenceVerdict('en', ev.json().data).text), JSON.stringify(ev.json().data.verify));

  const reader = await login(s.app, who.reader);
  for (const u of ['/api/v1/system/inspect/traces', `/api/v1/system/inspect/traces/${row.traceId}`, `/api/v1/system/inspect/traces/${row.traceId}/pack`]) assert.equal((await get(reader, u)).statusCode, 403, `reader ${u}`);
  const rs = await s.app.inject({ method: 'POST', url: '/api/v1/system/inspect/sample', headers: { ...reader, 'idempotency-key': `ob08r3-sample-r-${Date.now()}` }, payload: { off: true } });
  assert.equal(rs.statusCode, 403, 'a reader cannot touch the sampling flag');
  } finally { if (!wasOn) { C.disableInspector(); await T2.disableTracing(); env.OTEL_SDK_DISABLED = otel; } }
});

// [2026-12-30 12:52 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files model: route, record form, sizes, upload refusals in words, link and revoke requests
test('model p1: route with target + record, the record form, sizes, upload refusals, link request, revoke only after confirmation', () => {
  assert.deepEqual(M.parseRoute('#/files?target=note&id=12'), { page: 'files', target: 'note', id: '12' });
  assert.equal(M.routeHash({ page: 'files', target: 'note', id: '12' }), '#/files?target=note&id=12');
  assert.deepEqual(M.parseRoute('#/files?target=Bad Target&id=12'), { page: 'files' }, 'a bad target drops both');
  assert.deepEqual(M.parseRoute('#/files'), { page: 'files' });
  assert.deepEqual(M.filesOpen('en', 'note', ' 7 '), { route: { page: 'files', target: 'note', id: '7' } });
  assert.ok(M.filesOpen('en', 'note', '').error);
  assert.equal(M.sizeText(512), '512 B');
  assert.equal(M.sizeText(188416), '184 KB');
  assert.equal(M.sizeText(1258291), '1.2 MB');
  assert.match(M.uploadError('en', { code: 'FILE_TOO_LARGE', details: { maxBytes: 1048576 } }), /1 MB/);
  assert.match(M.uploadError('en', { code: 'FILE_TYPE_NOT_ALLOWED', details: { detected: 'html' } }), /html/);
  assert.match(M.uploadError('vi', { code: 'FILE_QUOTA_EXCEEDED', details: { usedBytes: 2048, quotaBytes: 4096 } }), /2 KB trên 4 KB/);
  assert.equal(M.uploadError('en', { code: 'X', message: 'other' }), 'other');
  assert.deepEqual(M.linkRequest({ attachmentId: 9, ttlSec: 300, inline: true }), { action: 'core.files.link', input: { attachmentId: '9', ttlSec: 300, inline: true } });
  assert.equal(M.linkRequest({ attachmentId: 9, ttlSec: 7200 }), null, 'only the offered lifetimes');
  assert.equal(M.revokeRequest({ attachmentId: 9, confirmed: false }), null);
  assert.deepEqual(M.revokeRequest({ attachmentId: 9, confirmed: true }), { method: 'POST', path: '/api/v1/files/link/revoke', body: { attachmentId: '9' } });
  for (const k of ['nav.files', 'fil.title', 'fil.absent', 'fil.revokeBody']) assert.notEqual(M.tr('vi', k), M.tr('en', k), k);
});

// [2026-12-30 01:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — p2: cancel one waiting run (core.jobs.cancel) behind the same confirmation as Run now
test('model p2 cancel: lock with the reason, one of event id / cron slot, nothing sent until ticked, the refusals in words', () => {
  const routes = { 'core.jobs.list': {}, 'core.jobs.run': {}, 'core.jobs.cancel': { method: 'POST', path: '/api/v1/jobs/:id/cancel' } };
  const item = { id: 'obc.digest', module: 'obc', kind: 'schedule', label: 'Daily digest', every: 'daily', pending: 1, retry: 0, dead: 0, lastDoneAt: null, lastError: null };
  assert.deepEqual(M.jobRows('en', [item], ['settings:write'], routes)[0].cancel, { ok: true });
  assert.equal(M.jobRows('en', [{ ...item, pending: 0 }], ['settings:write'], routes)[0].cancel, null, 'nothing waiting ⇒ no cancel button');
  assert.deepEqual(M.jobRows('en', [item], ['documents:read'], routes)[0].cancel.lock, { why: 'Needs settings:write.', how: 'Ask an owner for this permission.' });
  assert.match(M.jobRows('en', [item], ['settings:write'], { 'core.jobs.run': {} })[0].cancel.lock.how, /JOBS_ACTIONS/, 'not mounted ⇒ says how');
  const ev = '0f9a3c1e-2b4d-4e6f-8a9b-1c2d3e4f5a6b';
  const s = { id: 'obc.digest', eventId: ev, slot: '', key: 'k3', confirmed: true };
  assert.deepEqual(M.cancelRequest('en', s).request, { action: 'core.jobs.cancel', input: { id: 'obc.digest', eventId: ev }, idempotencyKey: 'k3' });
  assert.deepEqual(M.cancelRequest('en', { ...s, eventId: '', slot: '2026-12-30T07:00' }).request.input, { id: 'obc.digest', slot: '2026-12-30T07:00' });
  assert.deepEqual(M.cancelRequest('en', { ...s, confirmed: false }), { error: null, request: null }, 'not ticked ⇒ no write');
  assert.equal(M.cancelRequest('en', { ...s, key: '' }).request, null, 'no key ⇒ no write');
  assert.deepEqual(M.cancelRequest('en', { ...s, eventId: '' }), { error: null, request: null }, 'nothing named yet ⇒ no error, no write');
  assert.equal(M.cancelRequest('en', { ...s, slot: '2026-12-30T07:00' }).error, 'Fill in the event id or the cron slot, not both.');
  assert.equal(M.cancelRequest('en', { ...s, eventId: 'abc' }).error, 'Event id must be a UUID.');
  assert.equal(M.cancelRequest('vi', { ...s, eventId: '', slot: '30/12 7h' }).error, 'Lượt cron phải có dạng 2026-12-30T07:00.');
  assert.match(M.cancelError('en', { code: 'NOT_FOUND', message: 'x' }), /No such run/);
  assert.equal(M.cancelError('en', { code: 'CONFLICT', details: { reason: 'JOB_RUN_NOT_PENDING', status: 'skipped', attempts: 0 } }),
    'This run is no longer waiting (skipped, 0 attempts). Only a run that has not started can be cancelled.');
  assert.equal(M.cancelError('en', { code: 'INTERNAL_ERROR', message: 'boom' }), 'boom');
});

test('p2 cancel on a real server: Run now gives an event id, the console cancels that waiting run once; again ⇒ not waiting; unknown ⇒ not found; a reader is refused', { skip }, async () => {
  await seed();
  const s = await F.consoleServer({ actions: await F.opsActions() });
  handles.push(s);
  const owner = await login(s.app, who.owner);
  const post = (h2, u, payload, key) => s.app.inject({ method: 'POST', url: u, headers: { ...h2, ...(key ? { 'idempotency-key': key } : {}) }, payload });
  const pendingOf = async () => (await s.app.inject({ method: 'GET', url: '/api/v1/jobs', headers: owner })).json().data.items.find((i) => i.id === 'obc.digest').pending;
  const ran = await post(owner, '/api/v1/jobs/obc.digest/run', { id: 'obc.digest' }, `ob08-cancel-run-${Date.now()}`);
  assert.equal(ran.statusCode, 200, ran.body);
  const eventId = ran.json().data.eventId;
  const before = await pendingOf();
  assert.ok(before >= 1);
  const req = M.cancelRequest('en', { id: 'obc.digest', eventId, slot: '', key: `ob08-cancel-${Date.now()}`, confirmed: true }).request;
  const c1 = await post(owner, `/api/v1/jobs/${req.input.id}/cancel`, req.input, req.idempotencyKey);
  assert.equal(c1.statusCode, 200, c1.body);
  assert.deepEqual(c1.json().data, { id: 'obc.digest', eventId, cancelled: true });
  assert.equal(await pendingOf(), before - 1, 'the run no longer waits');
  const same = await post(owner, `/api/v1/jobs/${req.input.id}/cancel`, req.input, req.idempotencyKey);
  assert.deepEqual(same.json().data, c1.json().data, 'the same key (a retry in the sheet) answers the same');
  const c2 = await post(owner, '/api/v1/jobs/obc.digest/cancel', req.input, `ob08-cancel-2-${Date.now()}`);
  assert.equal(c2.statusCode, 409, c2.body);
  const e2 = c2.json().error;
  assert.equal(M.cancelError('en', e2), 'This run is no longer waiting (skipped, 0 attempts). Only a run that has not started can be cancelled.');
  const c3 = await post(owner, '/api/v1/jobs/obc.digest/cancel', { id: 'obc.digest', eventId: '0f9a3c1e-2b4d-4e6f-8a9b-1c2d3e4f5a6b' }, `ob08-cancel-3-${Date.now()}`);
  assert.equal(c3.statusCode, 404, c3.body);
  assert.match(M.cancelError('en', c3.json().error), /No such run/);
  const c4 = await post(owner, '/api/v1/jobs/obc.digest/cancel', { id: 'obc.digest', slot: '2026-12-30T07:00' }, `ob08-cancel-4-${Date.now()}`);
  assert.equal(c4.statusCode, 404, 'a cron slot that is not due has no run');
  const reader = await login(s.app, who.reader);
  assert.equal((await post(reader, '/api/v1/jobs/obc.digest/cancel', req.input, `ob08-cancel-r-${Date.now()}`)).statusCode, 403, 'the server refuses a reader');
});

// [2026-12-31 02:01 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — the Users page is in the menu only for users:write; its routes keep the list query and the opened user
test('model LF-04: Users in the menu only with users:write; #/users routes', () => {
  assert.equal(M.navVisible('users', ['users:write']), true);
  assert.equal(M.navVisible('users', ['users:*']), true);
  assert.equal(M.navVisible('users', ['documents:read', 'devtools:read']), false, 'no users:write ⇒ hidden');
  assert.equal(M.navVisible('users', []), false);
  assert.equal(M.navVisible('collections', []), true, 'other pages unchanged');
  assert.deepEqual(M.parseRoute('#/users'), { page: 'users', q: '' });
  assert.deepEqual(M.parseRoute('#/users?q=ann&sort=email'), { page: 'users', q: 'ann', search: '?q=ann&sort=email' });
  assert.deepEqual(M.parseRoute('#/users/42'), { page: 'users', q: '', id: '42' });
  assert.deepEqual(M.parseRoute('#/users/abc'), { page: 'users', q: '' }, 'not an id ⇒ the list');
  for (const h of ['#/users', '#/users?q=ann&sort=email', '#/users/42']) assert.equal(M.routeHash(M.parseRoute(h)), h);
});

// [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — L-312 guard on the source: the full menu, written out here; Roles visibility and route; step-up around a call
test('model ROLES: NAV has every group and item (L-312); Roles needs users:write; #/roles keeps its query', () => {
  assert.deepEqual(M.NAV, [
    ['nav.data', [['collections', 'nav.collections'], ['modules', 'nav.modules'], ['migrations', 'nav.migrations']]],
    ['nav.access', [['users', 'nav.users'], ['roles', 'nav.roles'], ['rules', 'nav.rules']]],
    ['nav.operate', [['files', 'nav.files'], ['jobs', 'nav.jobs'], ['events', 'nav.events'], ['logs', 'nav.logs'], ['playground', 'nav.playground']]],
    ['nav.instance', [['settings', 'nav.settings'], ['api', 'nav.api']]],
  ]);
  for (const [g, items] of M.NAV) { assert.notEqual(M.tr('en', g), g, `${g} has a label`); for (const [, k] of items) assert.notEqual(M.tr('en', k), k, `${k} has a label`); }
  assert.equal(M.navVisible('roles', ['users:write']), true);
  assert.equal(M.navVisible('roles', ['documents:read']), false);
  assert.deepEqual(M.parseRoute('#/roles'), { page: 'roles', q: '' });
  assert.deepEqual(M.parseRoute('#/roles?role=r-support&view=diff'), { page: 'roles', q: '', search: '?role=r-support&view=diff' });
  for (const h of ['#/roles', '#/roles?role=r-support&view=diff']) assert.equal(M.routeHash(M.parseRoute(h)), h);
});

test('model ROLES: callWithStepUp — no step-up passes through; step-up asks, steps up, sends the same call again; a wrong password asks again; cancel throws the first error', async () => {
  const stepUp = Object.assign(new Error('step up'), { code: 'FORBIDDEN', details: { reason: 'AUTH_STEP_UP_REQUIRED' } });
  const mk = (good) => { const log = []; let up = false;
    const call = async (id, input) => { log.push([id, input]); if (id === 'core.auth.step-up') { if (input.password !== good) throw stepUp; up = true; return { ok: true }; } if (!up) throw stepUp; return { saved: input.v }; };
    return { call, log }; };
  { const log = []; const out = await M.callWithStepUp(async (id, i) => { log.push(id); return { ok: i.v }; }, 'core.roles.update', { v: 1 }, () => { throw new Error('not asked'); });
    assert.deepEqual(out, { ok: 1 }); assert.deepEqual(log, ['core.roles.update']); }
  { const x = mk('pw'); const asks = [];
    const out = await M.callWithStepUp(x.call, 'core.roles.update', { v: 2 }, async (o) => { asks.push(o.wrong); return asks.length === 1 ? 'bad' : 'pw'; });
    assert.deepEqual(out, { saved: 2 }); assert.deepEqual(asks, [false, true], 'a wrong password asks again, marked wrong');
    assert.deepEqual(x.log.map(([id]) => id), ['core.roles.update', 'core.auth.step-up', 'core.auth.step-up', 'core.roles.update']); }
  { const x = mk('pw'); await assert.rejects(M.callWithStepUp(x.call, 'core.roles.update', { v: 3 }, async () => null), (e) => e === stepUp, 'cancel throws the first error');
    assert.deepEqual(x.log.map(([id]) => id), ['core.roles.update']); }
  { const other = Object.assign(new Error('x'), { code: 'CONFLICT', details: { reason: 'VERSION_STALE' } });
    await assert.rejects(M.callWithStepUp(async () => { throw other; }, 'core.roles.update', {}, () => { throw new Error('not asked'); }), (e) => e === other); }
});
