// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-04 06:40 PM Johnny Chu - Chu Hoàng Anh] TPL-0.1 — the app's own copy of the shared examples/_deps.mjs: zod / kysely / fastify exactly as the core resolves them
//   (one copy shared with the core), found through core.mjs instead of "../" so this folder works as a template anywhere.
import { fromCore } from './core.mjs';

export const { z } = await fromCore('zod');
export const { sql } = await fromCore('kysely');
// [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a — no Fastify here any more: the server is the core's createServer (app.mjs, run.mjs preview)
