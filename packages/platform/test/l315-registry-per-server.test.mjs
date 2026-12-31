// [2026-12-31 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server (L-314 đã dùng cho OB-L3) — the action registry is one per process, so before this fix server B's /mcp
//   listed AND ran an MCP tool that only server A mounted, and B's OpenAPI documented it. Now MCP and OpenAPI read the actions mounted on their own app (mountActions);
//   an app with no mounted action offers no MCP tool at all (fail closed, one warning), never the process-wide list. Real Fastify + authPlugin, Postgres as oc_app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { world } from './_workspace.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const W = await world('oc_t_l315_registry');
const { db } = W.url ? await import('../dist/db/client.js') : {};
const KEY = 'l313_key_0001';
const apps = {};
const warnings = [];
let k = 0;

const tool = (id, path) => ({
  id, title: id, permission: 'public', effect: 'read', idempotency: 'natural', input: z.object({}), output: z.object({ from: z.string() }),
  expose: { http: { method: 'GET', path }, mcp: true, ai: 'read' }, async handler() { return { from: id }; },
});

before(async () => {
  if (!W.url) return;
  await W.user(60);
  const who = W.auth(60, W.t1, 'staff', ['documents:read']);
  const { registerApiKeyResolver, authPlugin } = await import('../dist/core/auth.js');
  registerApiKeyResolver({ prefix: 'l313_', async resolve(_req, key) { return key === KEY ? who : null; } });
  const Fastify = (await import('fastify')).default;
  const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
  const { registerRequestContext } = await import('../dist/core/request-context.js');
  const { registerErrorHandler } = await import('../dist/core/http.js');
  const { defineAction, mountActions, registerActions } = await import('../dist/core/actions.js');
  const { mountMcpRoutes } = await import('../dist/core/mcp.js');
  const { mountOpenApi } = await import('../dist/core/openapi.js');
  const A = defineAction(tool('l313.alpha.peek', '/api/v1/l313/alpha'));
  const B = defineAction(tool('l313.beta.peek', '/api/v1/l313/beta'));
  const loose = defineAction(tool('l313.loose.peek', '/api/v1/l313/loose'));
  registerActions([loose]); // in the process registry, mounted on no app
  const make = async (defs, label) => {
    const app = Fastify({ logger: { level: 'warn', stream: { write: (s) => warnings.push(`${label} ${s}`) } } });
    app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
    registerRequestContext(app); registerErrorHandler(app);
    await app.register(authPlugin);
    if (defs) { mountActions(app, defs); mountOpenApi(app); }
    await mountMcpRoutes(app);
    await app.ready();
    return app;
  };
  apps.a = await make([A], 'A');
  apps.b = await make([B], 'B');
  apps.c = await make(null, 'C'); // MCP on an app that never went through mountActions
});
after(async () => { for (const a of Object.values(apps)) await a.close(); await W.c?.end(); await db?.destroy(); });

const rpc = (app, method, params) => app.inject({ method: 'POST', url: '/mcp', headers: { 'x-api-key': KEY }, payload: { jsonrpc: '2.0', id: ++k, method, params } });
const names = async (app) => (await rpc(app, 'tools/list', {})).json().result.tools.map((t) => t.name);
const call = async (app, name) => (await rpc(app, 'tools/call', { name, arguments: {} })).json().result;

test('two servers in one process: B neither lists nor runs the MCP tool only A mounted; each runs its own', { skip: !W.url }, async () => {
  assert.deepEqual((await names(apps.a)).filter((n) => n.startsWith('l313')).sort(), ['l313.alpha.peek']);
  assert.deepEqual((await names(apps.b)).filter((n) => n.startsWith('l313')).sort(), ['l313.beta.peek'], 'B lists only what B mounted');
  const viaB = await call(apps.b, 'l313.alpha.peek');
  assert.equal(viaB.isError, true, `B must not run A's tool: ${JSON.stringify(viaB).slice(0, 300)}`);
  assert.equal((await call(apps.a, 'l313.alpha.peek')).structuredContent?.data?.from, 'l313.alpha.peek', 'A runs its own tool');
  assert.equal((await call(apps.b, 'l313.beta.peek')).structuredContent?.data?.from, 'l313.beta.peek', 'B runs its own tool');
  assert.equal((await call(apps.b, 'l313.loose.peek')).isError, true, 'an action registered on no app is not a tool of B');
});

test('OpenAPI of B documents B\'s actions, not A\'s', { skip: !W.url }, async () => {
  const doc = (await apps.b.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: { 'x-api-key': KEY } })).json();
  assert.ok(doc.paths['/api/v1/l313/beta'], 'B documents its own path');
  assert.equal(doc.paths['/api/v1/l313/alpha'], undefined, 'B does not document A\'s path');
  assert.equal(doc.paths['/api/v1/l313/loose'], undefined, 'nor an action mounted on no app');
});

test('MCP on an app with no mounted action: no tool listed, no tool runs, one warning names the fix', { skip: !W.url }, async () => {
  assert.deepEqual((await names(apps.c)).filter((n) => n.startsWith('l313')), [], 'fail closed: not the process-wide list');
  assert.equal((await call(apps.c, 'l313.alpha.peek')).isError, true);
  await names(apps.c);
  const w = warnings.filter((s) => s.startsWith('C ') && s.includes('MCP_NO_MOUNTED_ACTIONS'));
  assert.equal(w.length, 1, `exactly one warning: ${w.join('\n')}`);
  assert.match(w[0], /mountActions/);
});
