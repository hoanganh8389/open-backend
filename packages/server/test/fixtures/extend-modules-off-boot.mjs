// [2027-01-01 02:42 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 extend-modules-off — child process: a UAR app that loads one of its modules itself in `extend`
//   (open-ketoan's phân hệ: installed in module_registry, never passed to createServer). `rtx` is installed and its actions are mounted by the app in extend;
//   `rtc` is planned through createServer but not installed (cannot load). Prints the status of the app's own action, the rtc route, and core.meta screens / entities.
process.env.OTEL_SDK_DISABLED = 'true';
const { createRequire } = await import('node:module');
const S = await import('../../dist/index.js');
const A = await import('@bizcity/platform/core/auth');
const AC = await import('@bizcity/platform/core/actions');
const EN = await import('@bizcity/platform/entity/entity');
const SC = await import('@bizcity/platform/entity/screen');
const L = await import('@bizcity/platform/core/module-lifecycle');
const { z } = createRequire(new URL('../../../platform/package.json', import.meta.url))('zod');
const out = (s) => process.stdout.write(`${s}\n`);

const TENANT = process.env.RT_TENANT;
A.registerApiKeyResolver({
  prefix: 'rtm_',
  resolve: async (_req, key) => (key === 'rtm_aaaaaaaaaaaaaaaaaaaaaaaa'
    ? { tenantId: TENANT, actor: 'install:rtm', actorName: 'rtm', kind: 'apikey', role: null, permissions: new Set(['devtools:read', 'documents:read', 'documents:write']) } : null),
});

function declare(key) {
  const E = EN.defineEntity({ key: `${key}.item`, label: `Item ${key}`, class: 'record', storage: { table: `${key}_items` }, lifecycle: 'archive',
    permissions: { read: 'documents:read', write: 'documents:write' }, fields: { name: EN.field.text('Name') } });
  SC.defineScreen({ key: `${key}.items`, entity: `${key}.item`, views: ['list'], menu: { group: 'main', label: `Screen ${key}` } });
  const peek = AC.defineAction({ id: `${key}.thu.xem`, title: `Peek ${key}`, permission: 'documents:read', effect: 'read', idempotency: 'natural', input: z.object({}),
    output: z.object({ ok: z.boolean() }), expose: { http: { method: 'GET', path: `/api/v1/${key}/xem` }, mcp: false, ai: 'deny' }, async handler() { return { ok: true }; } });
  return { manifest: { key, version: '1.0.0' }, actions: [...Object.values(E.actions), peek] };
}
const mods = { rtx: declare('rtx'), rtc: declare('rtc') };
const inst = await L.installModules([mods.rtx], { by: 'rtm', hashOf: L.hashOfIdentity, connectionString: process.env.DATABASE_URL });
if (inst.errors.length) throw new Error(`install failed: ${inst.errors.join('; ')}`);
L.resetModules();

const MODE = process.env.RT_MODE ?? 'extend';
const server = await S.createServer({ profile: 'dev', modules: [mods.rtc], ...(MODE === 'extend' ? { extend: (app) => { AC.mountActions(app, mods.rtx.actions); } } : {}) });
const KEY = { 'x-api-key': 'rtm_aaaaaaaaaaaaaaaaaaaaaaaa' };
const get = async (url) => server.app.inject({ method: 'GET', url, headers: KEY });
const rt = (k) => /^rt[xc]/.test(k);
const own = await get('/api/v1/rtx/xem');
const scr = (await get('/api/v1/meta/screens')).json(), ents = (await get('/api/v1/meta/entities')).json();
out(`JSON ${JSON.stringify({
  modules: server.status().modules,
  own: { status: own.statusCode, code: own.json()?.error?.code ?? own.json()?.code ?? null },
  rtcRoute: (await get('/api/v1/rtc/xem')).statusCode,
  screens: (scr.data?.screens ?? []).map((s) => s.key).filter(rt).sort(),
  entities: (ents.data?.entities ?? []).map((e) => e.key).filter(rt).sort(),
})}`);
await server.close();
out('END');
