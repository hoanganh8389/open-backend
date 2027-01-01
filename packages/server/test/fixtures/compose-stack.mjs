// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 12:25 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — teardown of the compose tests that also survives a killed run, for every compose test (was in
//   lf11-compose-proxy only, #1372). finally covers a failing test; a run cut short before finally (caller timeout, Ctrl+C, SIGTERM, process.exit) is covered by the
//   exit / signal hook; a run killed hard (SIGKILL, a stopped gate on Windows) by the sweep at the next start of the same test: a stack of THAT test older than 2 h.
//   A stack is a test's only when BOTH its compose project has the test's prefix (+ 6 hex) AND its working dir is one of the test's temp folders (<tmp prefix>…/app).
//   Anything else (other lanes, sessions, the owner's stacks) is never touched, whatever its age.
import { spawnSync } from 'node:child_process';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The rule for one compose test: project `<prefix><6 hex>`, working dir `<tmpPrefix>…/app`. */
export function ownStackRule(prefix, tmpPrefix) {
  return { projectRe: new RegExp(`^${esc(prefix)}[0-9a-f]{6}$`), workdirRe: new RegExp(`(^|[\\\\/])${esc(tmpPrefix)}[^\\\\/]+[\\\\/]app[\\\\/]?$`) };
}
export const STACKS = {
  lf11: ownStackRule('oclf11cpx', 'oc-lf11-cpx-'), // lf11-compose-proxy
  rtlc: ownStackRule('rtlc', 'oc-rtlc-'), // rtlogin-compose
  obt15: ownStackRule('obt15', 'oc-ob15-'), // ob15-compose
  bkc: ownStackRule('bkc', 'oc-bkc-'), // backup-guide (compose part)
};

/**
 * Projects to take down: rows are containers as docker reports them ({ project, workingDir, created: ms }); a project qualifies only when every one of
 * its containers is this test's (prefix + working dir) and the newest is older than maxAgeMs. Pure, no Docker.
 */
export function staleOwnProjects(rows, now, maxAgeMs, rule) {
  const by = new Map();
  for (const r of rows) {
    if (!r.project) continue;
    const g = by.get(r.project) ?? { own: true, newest: -Infinity };
    g.own &&= rule.projectRe.test(r.project) && rule.workdirRe.test(r.workingDir ?? '') && Number.isFinite(r.created);
    g.newest = Math.max(g.newest, r.created);
    by.set(r.project, g);
  }
  return [...by].filter(([, g]) => g.own && now - g.newest > maxAgeMs).map(([p]) => p).sort();
}

/** Takes down this test's stacks older than maxAgeMs (down -v, then its images `<project>-<service>:local`); returns the projects taken down. */
export function sweepStale(rule, { maxAgeMs = 2 * 3600_000, services = ['app'] } = {}) {
  const ls = spawnSync('docker', ['ps', '-a', '--filter', 'label=com.docker.compose.project', '--format', '{{.ID}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}'], { encoding: 'utf8', timeout: 60_000 });
  const rows = [];
  for (const line of (ls.stdout || '').split('\n').filter(Boolean)) {
    const [id, project, workingDir] = line.trim().split('\t');
    if (!rule.projectRe.test(project ?? '')) continue; // never even inspect a container of another project
    rows.push({ project, workingDir, created: Date.parse(spawnSync('docker', ['inspect', '-f', '{{.Created}}', id], { encoding: 'utf8', timeout: 30_000 }).stdout.trim()) });
  }
  const old = staleOwnProjects(rows, Date.now(), maxAgeMs, rule);
  for (const proj of old) {
    spawnSync('docker', ['compose', '-p', proj, 'down', '-v'], { encoding: 'utf8', timeout: 300_000 });
    spawnSync('docker', ['image', 'rm', '-f', ...services.map((s) => `${proj}-${s}:local`)], { encoding: 'utf8' });
  }
  return old;
}

/** Runs `stop` once: from finally (call the returned function), or from process exit / SIGINT / SIGTERM when the run is cut short. */
export function teardownOnce(stop) {
  let done = false;
  const run = () => { if (done) return; done = true; try { stop(); } catch { /* nuot-loi: teardown on the way out, nothing left to report to */ } };
  const onSig = (sig) => () => { run(); process.exit(sig === 'SIGINT' ? 130 : 143); };
  const hooks = [['SIGINT', onSig('SIGINT')], ['SIGTERM', onSig('SIGTERM')]];
  process.once('exit', run);
  for (const [sig, h] of hooks) process.once(sig, h);
  return () => { run(); process.off('exit', run); for (const [sig, h] of hooks) process.off(sig, h); };
}
