// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — child process of ob08-console.test: the sample app with NODE_ENV=production, profile production and
//   the INSPECTOR of the parent (the core reads its environment once per process). The parent made the database (argv[2]); this process never calls csdlMoi, which sets
//   NODE_ENV=test. Prints one JSON line: { booted, error?, inspector? } — the owner's view of core.inspect.traces.
//   Same rule as templates/tarball-app/main.mjs: in production INSPECTOR defaults to `sampled` when unset.
process.env.NODE_ENV = 'production';
process.env.OTEL_SDK_DISABLED = 'true';
process.env.DATABASE_URL = process.argv[2];
if (process.env.NODE_ENV === 'production') process.env.INSPECTOR ??= 'sampled';
const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(0); };
try {
  const F = await import('./console-fixture.mjs');
  const who = await F.seedConsoleApp(process.argv[2]);
  const s = await F.consoleServer({ profile: 'production' });
  const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who.owner });
  const h = { authorization: `Bearer ${r.json().data.accessToken}` };
  const t = await s.app.inject({ method: 'GET', url: '/api/v1/system/inspect/traces', headers: h });
  const next = (await s.app.inject({ method: 'POST', url: '/api/v1/signin/next', headers: h })).json().data.next;
  await s.close();
  const { env } = await import('../../../platform/dist/config/env.js');
  out({ booted: true, nodeEnv: env.NODE_ENV, mode: env.INSPECTOR, inspector: { status: t.statusCode, enabled: t.json().data?.enabled, mode: t.json().data?.mode }, next });
} catch (e) { out({ booted: false, error: String(e?.message ?? e).slice(0, 300) }); }
