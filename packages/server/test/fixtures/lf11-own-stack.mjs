// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 09:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 (OB-L0 2026-12-31) — which compose stacks the lf11-compose-proxy sweep may take down. Other lanes, sessions and the
//   owner run stacks on this machine: a stack is this test's only when BOTH its compose project name has the test's prefix (oclf11cpx + 6 hex) AND
//   its compose working dir is one of the test's temp folders (oc-lf11-cpx-…/app). Anything else is never touched, whatever its age. Pure, no Docker.
export const PROJECT_RE = /^oclf11cpx[0-9a-f]{6}$/;
const WORKDIR_RE = /(^|[\\/])oc-lf11-cpx-[^\\/]+[\\/]app[\\/]?$/;

/**
 * Projects to take down: rows are containers as docker reports them ({ project, workingDir, created: ms }); a project qualifies only when every one of
 * its containers is this test's (prefix + working dir) and the newest is older than maxAgeMs.
 */
export function staleOwnProjects(rows, now, maxAgeMs) {
  const by = new Map();
  for (const r of rows) {
    if (!r.project) continue;
    const g = by.get(r.project) ?? { own: true, newest: -Infinity };
    g.own &&= PROJECT_RE.test(r.project) && WORKDIR_RE.test(r.workingDir ?? '') && Number.isFinite(r.created);
    g.newest = Math.max(g.newest, r.created);
    by.set(r.project, g);
  }
  return [...by].filter(([, g]) => g.own && now - g.newest > maxAgeMs).map(([p]) => p).sort();
}
