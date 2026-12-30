// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-21 07:52 PM Johnny Chu - Chu Hoàng Anh] WSF-1 (ADR-0024) — the bootstrap: `workspace: true` mounts seats, desks, queue, closing and coverage. No copy of the core, no Fastify setup.
import { createServer } from '@bizcity/server';
import { fileURLToPath } from 'node:url';
import { modules, migrations } from './modules.mjs';
import './wiring.mjs';

// a UAR error (wrong configuration, module plan…) prints one line + the fix, no stack trace
const uarExit = (e) => { if (e?.name !== 'UarError') throw e; console.error(e.message + (e.remedy ? `\n  ${e.remedy}` : '')); process.exit(1); };
const server = await createServer({
  modules,
  workspace: true,
  migrations,
  root: fileURLToPath(new URL('.', import.meta.url)), // module code must live inside this folder (UAR-AT-05)
  service: 'workspace-app',
}).catch(uarExit);
await server.start({ port: Number(process.env.PORT ?? 4100), host: '127.0.0.1' }).catch(uarExit);
// [2026-12-30 11:51 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — a migration not applied ⇒ NOT READY with the code (writes refused until migrate), never READY
const st = server.status();
console.log(st.notReady ? `NOT READY ${st.notReady} (${st.state}) — run the migrate operation` : `READY ${st.state}`);
const stop = async () => { await server.close(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
