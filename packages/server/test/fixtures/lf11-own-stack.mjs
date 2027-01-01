// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 09:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 (OB-L0 2026-12-31) — which compose stacks the lf11-compose-proxy sweep may take down (prefix oclf11cpx + 6 hex AND
//   working dir oc-lf11-cpx-…/app). Pure, no Docker.
// [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — the rule now lives in compose-stack.mjs (one rule per compose test); this file keeps lf11's names for lf11-own-stack.test.mjs.
import { STACKS, staleOwnProjects as staleOf } from './compose-stack.mjs';
export const PROJECT_RE = STACKS.lf11.projectRe;
export const staleOwnProjects = (rows, now, maxAgeMs) => staleOf(rows, now, maxAgeMs, STACKS.lf11);
