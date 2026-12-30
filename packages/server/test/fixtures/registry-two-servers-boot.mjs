// [2026-12-31 03:36 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — child process: two modules (`rta`, `rtb`) each declare an entity, a screen
//   and an action at import. RT_MODE=two ⇒ createServer A loads only rta, createServer B loads only rtb, in ONE process. RT_MODE=one ⇒ a single server loads rta.
//   Prints one `JSON <…>` line: per server, the lock digest (status().registry), the digest of core.meta.registry, the rt* items of the snapshot, and the
//   registry findings (readiness check `registry`). The process ends on its own.
// [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 (a) — RT_MODE=two-rev boots B before A; RT_MODE=edge: rtb is installed and imported but only rta is
//   passed to the one server. `processWide` = the snapshot with no server scope (the algorithm before L-318) for the byte-identical check.
process.env.OTEL_SDK_DISABLED = 'true';
const { createRequire } = await import('node:module');
const S = await import('../../dist/index.js');
const A = await import('@bizcity/platform/core/auth');
const AC = await import('@bizcity/platform/core/actions');
const EN = await import('@bizcity/platform/entity/entity');
const SC = await import('@bizcity/platform/entity/screen');
const L = await import('@bizcity/platform/core/module-lifecycle');
const RI = await import('@bizcity/platform/core/registry-index');
const { z } = createRequire(new URL('../../../platform/package.json', import.meta.url))('zod');
const out = (s) => process.stdout.write(`${s}\n`);

const TENANT = process.env.RT_TENANT;
A.registerApiKeyResolver({
  prefix: 'rtk_',
  resolve: async (_req, key) => (key === 'rtk_aaaaaaaaaaaaaaaaaaaaaaaa'
    ? { tenantId: TENANT, actor: 'install:rt', actorName: 'rt', kind: 'apikey', role: null, permissions: new Set(['devtools:read', 'documents:read']) } : null),
});

function declare(key) {
  EN.defineEntity({ key: `${key}.item`, label: `Item ${key}`, class: 'record', storage: { table: `${key}_items` }, lifecycle: 'archive',
    permissions: { read: 'documents:read', write: 'documents:write' }, fields: { name: EN.field.text('Name') } });
  SC.defineScreen({ key: `${key}.items`, entity: `${key}.item`, views: ['list'], menu: { group: 'main', label: `Screen ${key}` } });
  const peek = AC.defineAction({ id: `${key}.thu.xem`, title: `Peek ${key}`, permission: 'documents:read', effect: 'read', idempotency: 'natural', input: z.object({}),
    output: z.object({ ok: z.boolean() }), expose: { http: { method: 'GET', path: `/api/v1/${key}/xem` }, mcp: true, ai: 'read' }, async handler() { return { ok: true }; } });
  return { manifest: { key, version: '1.0.0' }, actions: [peek] };
}
const MODE = process.env.RT_MODE ?? 'one';
const two = MODE !== 'one';
const mods = two ? { rta: declare('rta'), rtb: declare('rtb') } : { rta: declare('rta') }; // one: rtb is not even imported (a lone server of A)
const inst = await L.installModules(Object.values(mods), { by: 'rt', hashOf: L.hashOfIdentity, connectionString: process.env.DATABASE_URL });
if (inst.errors.length) throw new Error(`install failed: ${inst.errors.join('; ')}`);
L.resetModules();

const boot = (m) => S.createServer({ profile: 'dev', modules: [m] });
const servers = {};
if (MODE === 'two') { servers.a = await boot(mods.rta); servers.b = await boot(mods.rtb); }
else if (MODE === 'two-rev') { servers.b = await boot(mods.rtb); servers.a = await boot(mods.rta); }
else servers.a = await boot(mods.rta); // one, edge
const processWide = RI.registrySnapshot().digest;
const report = {};
for (const [name, server] of Object.entries(servers)) {
  const r = await server.app.inject({ method: 'GET', url: '/api/v1/meta/registry', headers: { 'x-api-key': 'rtk_aaaaaaaaaaaaaaaaaaaaaaaa' } });
  const body = r.json();
  const ready = await server.readiness();
  report[name] = {
    lock: server.status().registry, meta: body.data?.digest, status: r.statusCode,
    items: (body.data?.items ?? []).filter((i) => /^rt[ab]/.test(i.key)).map((i) => `${i.kind}:${i.key}`).sort(),
    findings: (body.data?.findings ?? []).filter((f) => /rt[ab]/.test(f)),
    registryCheck: String(ready.checks.registry ?? ''),
  };
}
out(`JSON ${JSON.stringify({ ...report, processWide })}`);
for (const s of Object.values(servers)) await s.close();
out('END');
