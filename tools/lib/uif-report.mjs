// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-02 01:37 PM Johnny Chu - Chu Hoàng Anh] OB-L5 L-407 — text report of kiem-uif. The merge gate keeps only the last lines of a failing tool, so the
//   red ROOT checks (their own reason + run time) are printed last, right above the verdict; a check that is red only because other checks are red
//   (UIF-C15.coverage) is not a root and its lines come first.
/** A FAIL whose every finding names another FAIL check is derived, not a root. Pure. */
export function rootFails(results) {
  const failIds = results.filter((r) => r.status === 'FAIL').map((r) => r.id);
  return results.filter((r) => r.status === 'FAIL' && !(r.findings.length && r.findings.every((m) => failIds.some((id) => id !== r.id && m.includes(id)))));
}

/** Lines of the text report, verdict last. Pure. */
export function renderReport(results, verdict) {
  const roots = rootFails(results);
  const rootSet = new Set(roots);
  const out = results.map((r) => `${r.status === 'PASS' ? '✔' : r.status === 'SKIP' ? '·' : '✗'} ${r.id} — ${r.summary}`);
  for (const r of results.filter((x) => !rootSet.has(x))) for (const m of r.findings) out.push(`    ✗ ${r.id}: ${m}`);
  for (const r of roots) for (const m of r.findings) out.push(`    ✗ ${r.id}: ${m}`);
  for (const r of roots) out.push(`✗ đỏ gốc ${r.id}${typeof r.ms === 'number' ? ` (${r.ms} ms)` : ''}: ${String(r.summary).slice(0, 220)}`);
  out.push(verdict);
  return out;
}
