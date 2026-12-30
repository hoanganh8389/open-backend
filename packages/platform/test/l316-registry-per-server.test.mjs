// [2026-12-31 03:26 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server — rest of L-315. Two servers in one process: inside a request,
//   callAction only reaches the serving server's actions; the registry index (core.meta.registry) and the lock digest
//   (registrySnapshot({ actions: mountedActions(app) })) cover that server's actions. Actions mounted in a child plugin context belong to the same server
//   (before, the per-app record was a decorator a child set only on itself). Real Fastify + authPlugin, Postgres as oc_app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { world } from './_workspace.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const W = await world('oc_t_l316_registry');
const { db } = W.url ? await import('../dist/db/client.js') : {};
const KEY = 'l316_key_0001';
const apps = {};
const m = {};
let k = 0;

const peek = (id, path) => ({
  id, title: id, permission: 'public', effect: 'read', idempotency: 'natural', input: z.object({}), output: z.object({ from: z.string() }),
  expose: { http: { method: 'GET', path }, mcp: true, ai: 'read' }, async handler() { return { from: id }; },
});

before(async () => {
  if (!W.url) return;
  await W.user(61);
  const who = W.auth(61, W.t1, 'staff', ['documents:read', 'devtools:read']);
  const { registerApiKeyResolver, authPlugin } = await import('../dist/core/auth.js');
  registerApiKeyResolver({ prefix: 'l316_', async resolve(_req, key) { return key === KEY ? who : null; } });
  const Fastify = (await import('fastify')).default;
  const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
  const { registerRequestContext } = await import('../dist/core/request-context.js');
  const { registerErrorHandler } = await import('../dist/core/http.js');
  Object.assign(m, await import('../dist/core/actions.js'), await import('../dist/core/registry-index.js'));
  const { mountMcpRoutes } = await import('../dist/core/mcp.js');
  const { defineAction, mountActions, callAction, registryMetaAction } = m;
  const call = defineAction({
    id: 'l316.alpha.call', title: 'call another action', permission: 'public', effect: 'read', idempotency: 'natural',
    input: z.object({ target: z.string() }), output: z.object({ from: z.string() }),
    expose: { http: { method: 'GET', path: '/api/v1/l316/call' }, mcp: true, ai: 'read' },
    async handler(ctx, { target }) { return callAction(target, {}, ctx.auth); },
  });
  const make = async (label, mount) => {
    const app = Fastify({ logger: false });
    app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
    registerRequestContext(app); registerErrorHandler(app);
    await app.register(authPlugin);
    await mount(app);
    await mountMcpRoutes(app);
    await app.ready();
    return app;
  };
  apps.a = await make('A', (app) => mountActions(app, [call, defineAction(peek('l316.alpha.peek', '/api/v1/l316/alpha')), registryMetaAction]));
  apps.b = await make('B', (app) => mountActions(app, [defineAction(peek('l316.beta.peek', '/api/v1/l316/beta')), registryMetaAction]));
  // D mounts its actions only inside a child plugin context (how an app's `extend` plugin may do it)
  apps.d = await make('D', (app) => app.register(async (child) => { mountActions(child, [defineAction(peek('l316.gamma.peek', '/api/v1/l316/gamma'))]); }));
});
after(async () => { for (const a of Object.values(apps)) await a.close(); await W.c?.end(); await db?.destroy(); });

const get = (app, url) => app.inject({ method: 'GET', url, headers: { 'x-api-key': KEY } });
const rpc = (app, method, params) => app.inject({ method: 'POST', url: '/mcp', headers: { 'x-api-key': KEY }, payload: { jsonrpc: '2.0', id: ++k, method, params } }).then((r) => r.json().result);

test('callAction inside a request reaches only the serving server\'s actions (HTTP and MCP)', { skip: !W.url }, async () => {
  const own = await get(apps.a, '/api/v1/l316/call?target=l316.alpha.peek');
  assert.equal(own.statusCode, 200, own.body);
  assert.equal(own.json().data.from, 'l316.alpha.peek');
  const other = await get(apps.a, '/api/v1/l316/call?target=l316.beta.peek');
  assert.equal(other.statusCode, 404, `A must not reach B's action: ${other.body}`);
  assert.equal(other.json().error.code, 'NOT_FOUND');
  const viaMcp = await rpc(apps.a, 'tools/call', { name: 'l316.alpha.call', arguments: { target: 'l316.beta.peek' } });
  assert.equal(viaMcp.isError, true, `MCP tool of A must not reach B's action: ${JSON.stringify(viaMcp).slice(0, 300)}`);
  const ownMcp = await rpc(apps.a, 'tools/call', { name: 'l316.alpha.call', arguments: { target: 'l316.alpha.peek' } });
  assert.equal(ownMcp.structuredContent?.data?.from, 'l316.alpha.peek');
});

test('outside a request (job, CLI, boot) callAction still finds any registered action', { skip: !W.url }, async () => {
  const r = await m.callAction('l316.beta.peek', {}, W.auth(61, W.t1, 'staff', ['documents:read']));
  assert.equal(r.from, 'l316.beta.peek');
});

test('registry index and lock digest belong to one server', { skip: !W.url }, async () => {
  const keys = async (app) => (await get(app, '/api/v1/meta/registry?kinds=action')).json().data.items.map((i) => i.key).filter((x) => x.startsWith('l316'));
  assert.deepEqual((await keys(apps.a)).sort(), ['l316.alpha.call', 'l316.alpha.peek']);
  assert.deepEqual(await keys(apps.b), ['l316.beta.peek'], 'B\'s index lists B\'s actions only');
  const dA = m.registrySnapshot({ actions: m.mountedActions(apps.a) }).digest;
  const dB = m.registrySnapshot({ actions: m.mountedActions(apps.b) }).digest;
  assert.notEqual(dA, dB, 'two servers with different actions have different lock digests');
  const viaHttp = (await get(apps.b, '/api/v1/meta/registry')).json().data.digest;
  assert.equal(viaHttp, dB, 'core.meta.registry on B reports the digest createServer computes for B');
  assert.ok(!m.registrySnapshot({ actions: m.mountedActions(apps.b) }).items.some((i) => i.key === 'l316.alpha.peek'));
});

test('actions mounted in a child plugin context belong to the server (MCP lists them, the digest covers them)', { skip: !W.url }, async () => {
  assert.deepEqual(m.mountedActions(apps.d)?.map((a) => a.id), ['l316.gamma.peek']);
  const tools = (await rpc(apps.d, 'tools/list', {})).tools.map((t) => t.name).filter((n) => n.startsWith('l316'));
  assert.deepEqual(tools, ['l316.gamma.peek']);
});
