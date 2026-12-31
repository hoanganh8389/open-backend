// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-07 11:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — the whole bootstrap of an app on the released core. No copy of the core, no Fastify setup.
import { createServer } from '@bizcity/server';
import { fileURLToPath } from 'node:url';
import { allModules, migrations, orgUnits } from './modules.mjs';
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — the app's limited roles (viewer) before the server starts
import './roles.mjs';

// [2026-12-10 09:17 PM Johnny Chu - Chu Hoàng Anh] L-182 — a UAR error (wrong configuration, module plan…) prints one line + the fix, no stack trace
const uarExit = (e) => { if (e?.name !== 'UarError') throw e; console.error(e.message + (e.remedy ? `\n  ${e.remedy}` : '')); process.exit(1); };
// [2026-12-28 07:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-05 — the static modules + the packed ones installed with `bizcity module install <file.tgz>`; a packed module whose code changed since install is not loaded (one line says why)
// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: the inspector (Bàn soi, core.inspect.*) is on by default. Development: INSPECTOR=dev
//   (the core's default there). Production: INSPECTOR=sampled — the core refuses INSPECTOR=dev in production and this never weakens that; set INSPECTOR=off to turn it off.
if (process.env.NODE_ENV === 'production') process.env.INSPECTOR ??= 'sampled';
const { modules, skipped } = await allModules();
for (const x of skipped) console.error(`module ${x.key}: NOT LOADED — ${x.reason}`);
const server = await createServer({
  modules,
  migrations,
  // [2026-12-31 05:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — actions of the unit tree (catalog.org-unit.*), none on a core without @bizcity/server/org-units
  ...(orgUnits ? { actions: orgUnits.actions } : {}),
  root: fileURLToPath(new URL('.', import.meta.url)), // module code must live inside this folder (UAR-AT-05)
  service: 'tarball-app',
  openapi: true, // [2026-12-28 06:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-01b — GET /api/v1/openapi.json: the actions a caller may call (core newer than 0.9.17; older cores ignore it)
  auth: true, // [2026-12-28 06:45 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04a — sign-in routes of the core: /api/v1/auth/login, refresh, logout, me, change-password (core newer than 0.9.17)
  // [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: /console/ + its inspector bar for the highest role only (devtools:read: the owner role);
  //   everyone else gets the same 404 as "console off". Sign in at /signin/ (core newer than 0.9.17)
  console: true,
  // [2026-12-31 12:50 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — packed modules not loaded (with the reason) show on the console's Modules screen as "not loaded" (core newer than 0.9.18; older cores ignore it)
  skippedModules: skipped,
}).catch(uarExit);
// [2026-12-28 10:07 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — HOST: 127.0.0.1 by default; the container image sets 0.0.0.0 (compose publishes the port on 127.0.0.1 of the host)
await server.start({ port: Number(process.env.PORT ?? 4100), host: process.env.HOST ?? '127.0.0.1' }).catch(uarExit);
// [2026-12-30 11:51 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — a migration not applied ⇒ NOT READY with the code (writes refused until migrate), never READY
const st = server.status();
// [2026-12-31 01:23 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-PORT — the real bound address after the state (READY stays first, the state second: existing readers still match); PORT=0 works, the line says the port.
//   Pending migration ⇒ both ways out: the migrate operation, or (development) an admin signs in and applies it from the console (#1287 lets sign-in through the hold).
const at = st.url ? ` ${st.url}` : '';
console.log(st.notReady ? `NOT READY ${st.notReady} (${st.state})${at} — run the migrate operation, or sign in as an admin and apply it from the console (development only)` : `READY ${st.state}${at}`);
const stop = async () => { await server.close(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
