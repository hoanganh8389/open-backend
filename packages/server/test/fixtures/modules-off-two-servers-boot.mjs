// [2026-12-31 03:57 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-322 modules-off-per-server — child process: three modules declare an entity and a screen with a menu
//   item at import. `rta` and `rtb` are installed; `rtc` is not. RT_MODE=two: server A plans rta + rtc (rtc is not installed, so A does not load it), then server
//   B plans rtb only. RT_MODE=one: server A alone with the same plan (rtb not imported). For each server it prints what core.meta.screens, core.meta.menu and
//   core.meta.entities show for rt* keys. Ends on its own.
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
const MODE = process.env.RT_MODE ?? 'one';
const two = MODE !== 'one'; // two, b-alone: all three imported, rta + rtb installed
const mods = two ? { rta: declare('rta'), rtb: declare('rtb'), rtc: declare('rtc') } : { rta: declare('rta'), rtc: declare('rtc') };
const inst = await L.installModules([mods.rta, ...(two ? [mods.rtb] : [])], { by: 'rtm', hashOf: L.hashOfIdentity, connectionString: process.env.DATABASE_URL });
if (inst.errors.length) throw new Error(`install failed: ${inst.errors.join('; ')}`);
L.resetModules();

// [2026-12-31 04:01 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-322 — RT_MODE=b-alone: server B alone with the same imports (baseline for B)
const servers = {};
if (MODE !== 'b-alone') servers.a = await S.createServer({ profile: 'dev', modules: [mods.rta, mods.rtc] });
if (two) servers.b = await S.createServer({ profile: 'dev', modules: [mods.rtb] });
const report = {};
for (const [name, server] of Object.entries(servers)) {
  const get = async (url) => (await server.app.inject({ method: 'GET', url, headers: { 'x-api-key': 'rtm_aaaaaaaaaaaaaaaaaaaaaaaa' } })).json();
  const rt = (k) => /^rt[abc]/.test(k);
  const scr = await get('/api/v1/meta/screens'), menu = await get('/api/v1/meta/menu'), ents = await get('/api/v1/meta/entities');
  report[name] = {
    modules: server.status().modules,
    screens: (scr.data?.screens ?? []).map((s) => s.key).filter(rt).sort(),
    disabled: (scr.data?.disabled ?? []).map((d) => d.key).filter(rt).sort(),
    menu: (menu.data?.groups ?? []).flatMap((g) => g.items.map((m) => m.screen)).filter(rt).sort(),
    entities: (ents.data?.entities ?? []).map((e) => e.key).filter(rt).sort(),
    rtcRoute: (await server.app.inject({ method: 'GET', url: '/api/v1/rtc/xem', headers: { 'x-api-key': 'rtm_aaaaaaaaaaaaaaaaaaaaaaaa' } })).statusCode,
  };
}
out(`JSON ${JSON.stringify(report)}`);
for (const s of Object.values(servers)) await s.close();
out('END');
