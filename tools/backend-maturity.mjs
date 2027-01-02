// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer platform
// [2026-12-27 11:07 PM Johnny Chu - Chu Hoàng Anh] OB-L0-01 — Open Backend Lean maturity board (OPEN-BACKEND-LEAN-MODE-PRIORITY §6):
//   product levels C0–C5 per pillar OB01–OB16, stage M0–M5, Lean gates. Machine-generated from docs/backend-maturity/rubric.json + evidence.json.
//   Reuses parseTap / sha256 / checkResult of tools/trust-scoreboard.mjs (no second evidence rule): skip, not run, stale evidence never count as PASS.
//   Level rule (rubric.levels): C1 = mapped; C2 = every check PASS on current evidence AND every M2/M3 Lean requirement present.
//   C3+ need external evidence that does not exist yet, so the tool never returns them.
//   node tools/backend-maturity.mjs            print the board
//   node tools/backend-maturity.mjs --run      run the declared test files (needs TEST_DATABASE_URL, TEST_PG_CONTAINER), write evidence.json + board
//   node tools/backend-maturity.mjs --write    regenerate SCOREBOARD.md / SCOREBOARD.json from the stored evidence
//   node tools/backend-maturity.mjs --check    rubric valid + generated files up to date (exit 1 otherwise)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseTap, sha256, checkResult } from './trust-scoreboard.mjs';
// [2026-12-30 05:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 — FR gates read journey-evidence@1 records (tools/journey-evidence.mjs)
import { FILES as JFILES, frGateStatus, journeyStatus, loadRecords } from './journey-evidence.mjs';
// [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — candidate receipt (full suite + pre-merge gate on the candidate commit): G19 status and G24 freshness
import { candidateStatus, candidateFresh } from './candidate-receipt.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIR = 'docs/backend-maturity';
export const FILES = { rubric: `${DIR}/rubric.json`, evidence: `${DIR}/evidence.json`, md: `${DIR}/SCOREBOARD.md`, json: `${DIR}/SCOREBOARD.json`, ggates: `${DIR}/G-GATES.md` };
const LANES = ['OB-L0', 'OB-L1', 'OB-L2', 'OB-L3', 'OB-L4'];
const STAGES = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5'];
const UPTO_C2 = new Set(['M2', 'M3']);
const WP_STATUS = ['planned', 'in-progress', 'merged', 'verified', 'blocked'];
// [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G01–G24 status sources: 'lean' = status of a LEAN gate, 'checks' = own check files (same evidence rule), 'none' = no source yet (never PASS)
const G_SOURCES = ['lean', 'checks', 'receipt', 'journey', 'approval', 'readme-section', 'none'];
// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — 'approval' = the owner's recorded approval of the declared candidate (G23); 'readme-section' = a README section whose bullets match a declared list (G24 limits)
// [2026-12-30 10:29 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G01 journey source — 'journey': status from a journey-evidence@1 record pinned to journeys.json › target.tag (published release);
//   its listed checks are supporting only: a FAIL makes the gate FAIL, but source-tree checks alone never make it PASS
// [2026-12-30 08:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G15 receipt source — 'receipt': status from receipts measured on the pinned published release (journeys.json › target.tag), never from source-tree checks
// [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — lean10-footprint: the footprint receipt of measure-footprint (runs under installs.runs), read like the G15 receipts
const RECEIPT_TYPES = ['ob09-r2-quickstart', 'lf05-run', 'candidate-suite', 'candidate-fresh', 'candidate-review', 'lean10-footprint'];
// [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — decision statuses: a decision may only make a gate stricter (FAIL > NOT_RUN > PASS), never PASS
const STRICT = { PASS: 0, NOT_RUN: 1, FAIL: 2 };
const DECISION_STATUSES = ['FAIL', 'NOT_RUN'];
// [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — candidate receipts live in a folder, one file per candidate commit (<dir>/<sha12>.json); the candidate is declared in rubric.gGates.candidate
//   and only lane R or the owner choose a release candidate (OB-L0 2026-12-30)
const CANDIDATE_RECEIPTS = ['candidate-suite', 'candidate-fresh', 'candidate-review'];
// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — candidate-review@1 (G22): <dir>/<sha12>.review.json, written by lane R or the owner; areas every review must cover
// [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5a — `silk` is a required area (no review existed yet, so none is invalidated)
const REVIEW_AREAS = ['trust', 'uar', 't09', 'silk'];
const CANDIDATE_BY = ['owner', 'lane R'];
const G_ID = /^G(0[1-9]|1\d|2[0-4])$/;

/** Rubric errors (empty = valid). `exists(file)` tells whether a repo path exists. */
export function validateRubric(r, exists = (f) => existsSync(path.join(ROOT, f))) {
  const bad = [];
  const ids = new Set();
  let total = 0;
  for (const p of r.pillars ?? []) {
    if (ids.has(p.id)) bad.push(`${p.id}: duplicate id`);
    ids.add(p.id);
    total += p.weight;
    if (!LANES.includes(p.lane)) bad.push(`${p.id}: unknown lane ${p.lane}`);
    if (!p.requirements?.length) bad.push(`${p.id}: no Lean requirement`);
    for (const q of p.requirements ?? []) {
      if (!STAGES.includes(q.stage)) bad.push(`${q.id}: unknown stage ${q.stage}`);
      if (!['present', 'partial', 'missing'].includes(q.status)) bad.push(`${q.id}: unknown status ${q.status}`);
    }
    for (const f of [...(p.sources ?? []), ...(p.checks ?? [])]) if (!exists(f)) bad.push(`${p.id}: path not found ${f}`);
  }
  if (total !== 100) bad.push(`weights sum to ${total}, not 100`);
  for (const g of r.gates ?? []) {
    if (!STAGES.includes(g.stage) || !LANES.includes(g.lane)) bad.push(`${g.id}: bad stage or lane`);
    // [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — a gate's check files must exist, like a pillar's
    for (const f of g.checks ?? []) if (!exists(f)) bad.push(`${g.id}: path not found ${f}`);
    // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — a Lean gate's release receipts: known type, a file, minRuns a positive integer
    for (const x of g.receipts ?? []) {
      if (!RECEIPT_TYPES.includes(x.type) || CANDIDATE_RECEIPTS.includes(x.type)) bad.push(`${g.id}: unknown receipt type ${x.type}`);
      else if (!x.file || !exists(x.file)) bad.push(`${g.id}: path not found ${x.file}`);
      if (x.minRuns !== undefined && !(Number.isInteger(x.minRuns) && x.minRuns > 0)) bad.push(`${g.id}: receipt minRuns must be a positive integer`);
    }
  }
  // [2026-12-28 09:01 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 — M2A release gates FR01–10 map only to known LEAN / G ids; LF items use one status vocabulary and known dependencies
  const leanIds = new Set((r.gates ?? []).map((g) => g.id));
  const frIds = new Set();
  for (const g of r.releaseGates?.gates ?? []) {
    if (frIds.has(g.id)) bad.push(`${g.id}: duplicate release gate`);
    frIds.add(g.id);
    if (!LANES.includes(g.lane)) bad.push(`${g.id}: unknown lane ${g.lane}`);
    for (const m of g.mapsTo ?? []) if (!leanIds.has(m) && !/^G(0[1-9]|1\d|2[0-4])$/.test(m)) bad.push(`${g.id}: maps to unknown gate ${m}`);
  }
  // [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G gates: known id, one source kind, LEAN ref known, check paths exist, a 'none' gate lists no check
  // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — a decision that sets a status names gate + release + status + ref, and is only ever stricter
  const knownGates = new Set([...(r.gates ?? []).map((g) => g.id), ...(r.gGates?.gates ?? []).map((g) => g.id)]);
  for (const d of r.gGates?.decisions ?? []) {
    if (d.gate === undefined && d.release === undefined && d.status === undefined && d.ref === undefined) continue;
    if (!d.gate || !d.release || !d.status || !d.ref) { bad.push(`decision ${d.at ?? '?'}: a decision with a status needs gate, release, status and ref`); continue; }
    if (d.status === 'PASS' || !DECISION_STATUSES.includes(d.status)) bad.push(`decision ${d.gate} ${d.release}: a decision can only make a gate stricter (FAIL or NOT_RUN), never PASS`);
    if (!knownGates.has(d.gate)) bad.push(`decision names unknown gate ${d.gate}`);
    if (!/^v\d+\.\d+\.\d+$/.test(d.release)) bad.push(`decision release must be vX.Y.Z (${d.release})`);
  }
  const ap = r.gGates?.approved;
  if (ap !== undefined && !(ap && ap.by && /^\d{4}-\d{2}-\d{2}$/.test(ap.at ?? '') && ap.source)) bad.push('gGates.approved needs { by, at: YYYY-MM-DD, source }');
  const gIds = new Set();
  for (const g of r.gGates?.gates ?? []) {
    if (!G_ID.test(g.id ?? '')) bad.push(`${g.id}: G gate id outside G01–G24`);
    if (gIds.has(g.id)) bad.push(`${g.id}: duplicate G gate`);
    gIds.add(g.id);
    if (!g.claim) bad.push(`${g.id}: no claim`);
    // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — a G gate has ONE source, or a list of parts (each a claim + one source; the gate is the worst part)
    if (g.parts !== undefined) {
      if (g.source !== undefined) bad.push(`${g.id}: a gate has a source or parts, not both`);
      if (!Array.isArray(g.parts) || g.parts.length < 2) bad.push(`${g.id}: parts needs at least two parts`);
      for (const [i, p] of (Array.isArray(g.parts) ? g.parts : []).entries()) { if (!p.claim) bad.push(`${g.id} part ${i + 1}: no claim`); checkSource(`${g.id} part ${i + 1}`, p.source); }
    } else checkSource(g.id, g.source);
  }
  function checkSource(id, src) {
    const k = src?.kind;
    if (!G_SOURCES.includes(k)) bad.push(`${id}: unknown source kind ${k}`);
    if (k === 'lean' && !leanIds.has(src.ref)) bad.push(`${id}: source LEAN gate ${src.ref} unknown`);
    if (k === 'checks' && !(src.checks ?? []).length) bad.push(`${id}: source 'checks' lists no check`);
    if (k === 'receipt' && !(src.receipts ?? []).length) bad.push(`${id}: source 'receipt' lists no receipt`);
    // [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — a release receipt may be judged on the candidate's tag instead of the journeys target; a README section names its file and heading
    if (src?.on !== undefined && !(k === 'receipt' && src.on === 'candidate-tag')) bad.push(`${id}: 'on' is only 'candidate-tag' on a 'receipt' source`);
    if (k === 'readme-section') {
      if (!src.file || !exists(src.file)) bad.push(`${id}: path not found ${src.file}`);
      if (typeof src.heading !== 'string' || !src.heading) bad.push(`${id}: source 'readme-section' needs a heading`);
      if (src.items !== undefined && !(Array.isArray(src.items) && src.items.length && src.items.every((x) => typeof x === 'string' && x))) bad.push(`${id}: readme-section items is a non-empty list of strings`);
    }
    for (const x of src?.receipts ?? []) {
      if (!RECEIPT_TYPES.includes(x.type)) bad.push(`${id}: unknown receipt type ${x.type}`);
      else if (CANDIDATE_RECEIPTS.includes(x.type)) { if (typeof x.dir !== 'string' || !x.dir || x.file !== undefined) bad.push(`${id}: a ${x.type} receipt names a folder (dir), one file per candidate commit`); }
      else if (!exists(x.file)) bad.push(`${id}: path not found ${x.file}`);
    }
    if (k !== 'receipt' && (src?.receipts ?? []).length) bad.push(`${id}: only a 'receipt' source lists receipts`);
    if (k !== 'checks' && k !== 'journey' && (src?.checks ?? []).length) bad.push(`${id}: only a 'checks' or 'journey' source lists checks`);
    if (k === 'journey' && !/^J\d{2}$/.test(src.journey ?? '')) bad.push(`${id}: source 'journey' needs a journey id`);
    for (const c of src?.checks ?? []) if (!exists(c)) bad.push(`${id}: path not found ${c}`);
  }
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — the release candidate: a full commit, a date, chosen by lane R or the owner only
  const cand = r.gGates?.candidate;
  // [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — the candidate may name its published tag; only the owner's approval counts (G23), and it names the commit it approved
  if (cand?.tag !== undefined && !/^v\d+\.\d+\.\d+(-[\w.]+)?$/.test(cand.tag)) bad.push('gGates.candidate.tag is a release tag like v0.9.19');
  const apv = cand?.approved;
  if (apv !== undefined && !(apv && apv.by === 'owner' && /^\d{4}-\d{2}-\d{2}$/.test(apv.at ?? '') && apv.source && /^[0-9a-f]{40}$/.test(apv.commit ?? ''))) bad.push('gGates.candidate.approved needs { by: owner, at: YYYY-MM-DD, source, commit: 40 hex } (only the owner approves a release candidate)');
  if (cand !== undefined && !(cand && /^[0-9a-f]{40}$/.test(cand.commit ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(cand.at ?? '') && CANDIDATE_BY.includes(cand.by))) bad.push(`gGates.candidate needs { commit: 40 hex, at: YYYY-MM-DD, by: ${CANDIDATE_BY.join(' | ')} } (only lane R or the owner choose a release candidate)`);
  const lfIds = new Set((r.workPackages?.items ?? []).map((w) => w.id));
  for (const w of r.workPackages?.items ?? []) {
    if (!WP_STATUS.includes(w.status)) bad.push(`${w.id}: unknown status ${w.status}`);
    if (!LANES.includes(w.lane)) bad.push(`${w.id}: unknown lane ${w.lane}`);
    for (const d of w.dependsOn ?? []) if (!lfIds.has(d)) bad.push(`${w.id}: depends on unknown ${d}`);
  }
  return bad;
}

/** M2A readiness: an FR gate is PASS only when every journey it lists has a valid journey-evidence@1 record AND every gate in its mapsTo is PASS (owner 2026-12-30);
 *  readiness = PASS / required (never estimated). journeys: id ⇒ { status, why }; lean: LEAN gate id ⇒ status. Missing input ⇒ NOT_RUN. */
// [2026-12-30 05:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 — status from journey records + mapped gates instead of a fixed NOT_RUN
// [2026-12-30 08:30 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES draft credit — (OB-L0): a PASS that rests on a G gate the owner has not approved (rubric.gGates.approved absent) is PASS_DRAFT:
//   shown as "PASS on draft gates (awaiting owner review)" and given no readiness credit until gGates.approved = { by, at, source } is recorded.
export const DRAFT_PASS = 'PASS_DRAFT';
export function gGatesApproved(r) { const a = r.gGates?.approved; return !!(a && a.by && a.at && a.source); }
export function m2aReadiness(r, { journeys = {}, lean = {} } = {}) {
  const approved = gGatesApproved(r);
  const gates = (r.releaseGates?.gates ?? []).map((g) => {
    const s = frGateStatus(g, journeys, lean);
    const drafts = (g.mapsTo ?? []).filter((m) => G_ID.test(m));
    if (s.status === 'PASS' && drafts.length && !approved) return { ...g, status: DRAFT_PASS, why: `PASS on draft gates (awaiting owner review): ${drafts.join(', ')}` };
    return { ...g, status: s.status, why: s.why };
  });
  const pass = gates.filter((g) => g.status === 'PASS').length;
  return { gates, pass, required: gates.length, readiness: gates.length ? Math.round(100 * pass / gates.length) : 0 };
}

// [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — Lean gate status from its own check files, same evidence rule as pillars (checkResult):
//   PASS only when every listed check is PASS on current evidence; any FAIL = FAIL; no check, skip, stale, WARN or never run = NOT_RUN.
//   Gates are reported, never weighted: rubric.json defines no gate weight, so the score formula is unchanged.
/** Status of one Lean gate: { status, checks, why }. */
export function gateStatus(g, evidence, current) {
  const checks = (g.checks ?? []).map((file) => ({ file, ...checkResult({ evidence: { kind: 'test', file } }, evidence, current) }));
  if (!checks.length) return { status: 'NOT_RUN', checks, why: 'no check listed' };
  if (checks.some((c) => c.status === 'FAIL')) return { status: 'FAIL', checks, why: 'a check failed' };
  if (checks.every((c) => c.status === 'PASS')) return { status: 'PASS', checks, why: 'every listed check PASS on current evidence' };
  return { status: 'NOT_RUN', checks, why: 'a check is skipped, stale or not run' };
}

// [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — a G gate takes its status only from its declared source; 'none' and undefined G ids stay NOT_RUN ("no source yet").
// [2026-12-30 08:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G15 receipt source — one receipt against the target tag (e.g. 'v0.9.18'). PASS only when the receipt says it ran on that published release
//   (`release` = tag) and every run is ok; a receipt from the source tree / packed tarball is NOT_RUN; a `notMeasurable` record for the
//   target version is FAIL (the README path cannot run on that release); a run that failed on the release is FAIL.
/** Status of one receipt: { status, why }. rec = parsed JSON or null. candidate = the declared candidate commit (candidate receipts only). */
// [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — opts.minRuns: fewer runs on the release than that ⇒ NOT_RUN (FR07 needs ≥ 5 fresh installs)
export function receiptStatus(type, rec, tag, candidate, opts = {}) {
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — candidate receipts are judged against the candidate commit, not the published tag
  if (type === 'candidate-suite') return candidateStatus(rec, candidate);
  if (type === 'candidate-review') return reviewStatus(rec, candidate, opts);
  if (type === 'candidate-fresh') {
    if (!candidate) return { status: 'NOT_RUN', why: 'no candidate commit declared' };
    if (!rec) return { status: 'NOT_RUN', why: 'no candidate receipt' };
    return candidateFresh(rec, candidate) ? { status: 'PASS', why: `receipt measured on the candidate ${candidate.slice(0, 12)}` } : { status: 'NOT_RUN', why: `stale: receipt for ${String(rec.commit ?? '?').slice(0, 12)}, candidate ${candidate.slice(0, 12)}` };
  }
  if (!tag) return { status: 'NOT_RUN', why: 'no target release' };
  if (!rec) return { status: 'NOT_RUN', why: 'receipt not found' };
  const ver = tag.replace(/^v/, '');
  if (type === 'lf05-run' && rec.notMeasurable?.version === ver) return { status: 'FAIL', why: `not measurable on ${tag}: ${String(rec.notMeasurable.reason ?? '').slice(0, 120)}` };
  if (rec.release !== tag) return { status: 'NOT_RUN', why: rec.release ? `measured on ${rec.release}, target ${tag}` : `measured on the source tree (${rec.version ?? '?'}), not on the published ${tag}` };
  const runs = type === 'lean10-footprint' ? rec.installs?.runs ?? [] : Object.values(rec.modes ?? {}).flatMap((m) => m.runs ?? []);
  if (!runs.length) return { status: 'NOT_RUN', why: `no run recorded on ${tag}` };
  if (runs.some((x) => !x.ok)) return { status: 'FAIL', why: `a run failed on ${tag}` };
  // [2027-01-01 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-413 — a receipt measured on a loaded machine (countsAgainstTarget: false) is reported, never counted: NOT_RUN
  if (rec.countsAgainstTarget === false) return { status: 'NOT_RUN', why: `measured on a loaded machine (countsAgainstTarget: false), does not count against the target` };
  if (opts.minRuns && runs.length < opts.minRuns) return { status: 'NOT_RUN', why: `${runs.length} run(s) on ${tag}, need ≥ ${opts.minRuns}` };
  return { status: 'PASS', why: `${runs.length} run(s) ok on ${tag}` };
}

// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — G22: a candidate-review@1 receipt by lane R or the owner on the candidate commit; every area and every checked app must pass
/** G22 review status: { status, why }. Pure. */
// [2027-01-01 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-413 — opts.draft: the file name of a draft review of the candidate, named in the reason when no final review exists
export function reviewStatus(rec, candidate, opts = {}) {
  if (!candidate) return { status: 'NOT_RUN', why: 'no candidate commit declared' };
  if (!rec) return { status: 'NOT_RUN', why: opts.draft ? `draft review present (${opts.draft}), not final` : 'no candidate review' };
  if (rec.schema !== 'candidate-review@1') return { status: 'NOT_RUN', why: 'not a candidate-review@1 receipt' };
  if (rec.commit !== candidate) return { status: 'NOT_RUN', why: `stale: review of ${String(rec.commit ?? '?').slice(0, 12)}, candidate ${candidate.slice(0, 12)}` };
  if (!CANDIDATE_BY.includes(rec.reviewer)) return { status: 'NOT_RUN', why: `reviewer ${rec.reviewer ?? '?'} is not lane R or the owner` };
  const missing = REVIEW_AREAS.filter((a) => !['pass', 'fail'].includes(rec.areas?.[a]?.result));
  if (missing.length) return { status: 'NOT_RUN', why: `area(s) not reviewed: ${missing.join(', ')}` };
  if (!Array.isArray(rec.appsChecked)) return { status: 'NOT_RUN', why: 'connected apps checked: not recorded' };
  const failA = REVIEW_AREAS.filter((a) => rec.areas[a].result === 'fail'); const failApps = rec.appsChecked.filter((x) => x?.result !== 'pass').map((x) => x?.app ?? '?');
  if (failA.length || failApps.length) return { status: 'FAIL', why: `failed: ${[...failA, ...failApps.map((x) => `app ${x}`)].join(', ')}` };
  return { status: 'PASS', why: `${REVIEW_AREAS.join(', ')} pass, ${rec.appsChecked.length} app(s) checked, by ${rec.reviewer}` };
}

// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — G23: the owner's approval recorded on gGates.candidate, for that commit
/** G23 approval status: { status, why }. cand = rubric.gGates.candidate. Pure. */
export function approvalStatus(cand) {
  if (!cand?.commit) return { status: 'NOT_RUN', why: 'no candidate commit declared' };
  const a = cand.approved;
  if (!a) return { status: 'NOT_RUN', why: 'no owner approval recorded' };
  if (a.by !== 'owner') return { status: 'NOT_RUN', why: `approval by ${a.by ?? '?'} does not count (owner only)` };
  if (a.commit !== cand.commit) return { status: 'NOT_RUN', why: `stale: approval of ${String(a.commit ?? '?').slice(0, 12)}, candidate ${cand.commit.slice(0, 12)}` };
  return { status: 'PASS', why: `approved by the owner on ${a.at} (source=${a.source})` };
}

// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — G24 limits: the bullets of one README section equal the declared list (order free); no list declared = NOT_RUN
/** Bullets of the section under `## <heading>` (up to the next `## `), or null when the heading is absent. Pure. */
export function sectionBullets(md, heading) {
  const lines = String(md ?? '').split(/\r?\n/); const i = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (i < 0) return null;
  const out = [];
  for (const l of lines.slice(i + 1)) { if (/^#{1,2} /.test(l)) break; const m = /^[-*] (.+)$/.exec(l.trim()); if (m) out.push(m[1].trim()); }
  return out;
}
/** readme-section status: { status, why }. Pure. */
export function readmeSectionStatus(src, md) {
  if (!src.items) return { status: 'NOT_RUN', why: 'no limits list declared' };
  if (md == null) return { status: 'NOT_RUN', why: `${src.file} not read` };
  const got = sectionBullets(md, src.heading);
  if (!got) return { status: 'FAIL', why: `${src.file} has no "## ${src.heading}" section` };
  const miss = src.items.filter((x) => !got.includes(x)); const extra = got.filter((x) => !src.items.includes(x));
  if (miss.length || extra.length) return { status: 'FAIL', why: `section differs from the declared list: missing ${miss.length}, extra ${extra.length}` };
  return { status: 'PASS', why: `${got.length} limit(s) stated as declared` };
}

/** Status of one G gate: { status, why, source }. leanStatus: LEAN id ⇒ status. ctx: { tag, readReceipt(file) } for 'receipt' sources, { journeys } for 'journey' sources. */
export function gGateStatus(g, leanStatus, evidence, current, ctx = {}) {
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — a gate made of parts is the worst of its parts (FAIL > NOT_RUN > PASS); a part with no source is NOT_RUN
  if (Array.isArray(g.parts)) {
    const ps = g.parts.map((p) => ({ claim: p.claim, ...gGateStatus({ id: g.id, source: p.source }, leanStatus, evidence, current, ctx) }));
    const why = ps.map((p) => `${p.claim}: ${p.status} (${p.why})`).join('; ');
    const status = ps.some((p) => p.status === 'FAIL') ? 'FAIL' : ps.every((p) => p.status === 'PASS') ? 'PASS' : 'NOT_RUN';
    return { status, why, source: 'parts', parts: ps.map((p) => ({ claim: p.claim, status: p.status, why: p.why, source: p.source })) };
  }
  const k = g.source?.kind;
  if (k === 'journey') {
    const j = (ctx.journeys ?? {})[g.source.journey] ?? { status: 'NOT_RUN', why: 'journey status not read' };
    const sup = (g.source.checks ?? []).length ? gateStatus({ checks: g.source.checks }, evidence, current) : null;
    const why = `${g.source.journey}: ${j.why || j.status}${sup ? `; supporting checks: ${sup.status}` : ''}`;
    if (j.status === 'FAIL' || sup?.status === 'FAIL') return { status: 'FAIL', why, source: k };
    return { status: j.status === 'PASS' ? 'PASS' : 'NOT_RUN', why, source: k };
  }
  if (k === 'receipt') {
    // [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — candidate-review files end in .review.json; 'on: candidate-tag' judges release receipts on the candidate's tag
    const ext = (x) => (x.type === 'candidate-review' ? '.review.json' : '.json');
    const fileOf = (x) => (CANDIDATE_RECEIPTS.includes(x.type) ? (ctx.candidate ? `${x.dir}/${ctx.candidate.slice(0, 12)}${ext(x)}` : null) : x.file);
    const tag = g.source.on === 'candidate-tag' ? ctx.candidateTag : ctx.tag;
    // [2027-01-01 11:36 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-413 — a candidate review with no final file: look for <sha12>.review.draft.json and name it
    const draftOf = (x, file) => (x.type === 'candidate-review' && file && ctx.readReceipt && ctx.readReceipt(file.replace(/\.review\.json$/, '.review.draft.json')) ? file.split('/').pop().replace(/\.review\.json$/, '.review.draft.json') : undefined);
    const parts = g.source.receipts.map((x) => { const file = fileOf(x); const rec = file && ctx.readReceipt ? ctx.readReceipt(file) : null; return { file: file ?? `${x.dir}/<candidate>${ext(x)}`, ...receiptStatus(x.type, rec, tag, ctx.candidate, rec ? {} : { draft: draftOf(x, file) }) }; });
    const why = parts.map((p) => `${p.file.split('/').pop()}: ${p.why}`).join('; ');
    if (parts.some((p) => p.status === 'FAIL')) return { status: 'FAIL', why, source: k };
    if (parts.every((p) => p.status === 'PASS')) return { status: 'PASS', why, source: k };
    return { status: 'NOT_RUN', why, source: k };
  }
  if (k === 'approval') return { ...approvalStatus(ctx.candidateInfo), source: k };
  if (k === 'readme-section') return { ...readmeSectionStatus(g.source, ctx.readText ? ctx.readText(g.source.file) : null), source: k };
  if (k === 'lean') { const st = leanStatus[g.source.ref] ?? 'NOT_RUN'; return { status: st, why: `from ${g.source.ref} (${st})`, source: k }; }
  if (k === 'checks') { const s = gateStatus({ checks: g.source.checks }, evidence, current); return { status: s.status, why: s.why, source: k }; }
  return { status: 'NOT_RUN', why: 'no source yet', source: 'none' };
}

/** An FR gate is scorable when every gate it maps to has a status source (a LEAN gate, or a G gate whose source is not 'none'). */
export function frScorable(fr, r) {
  const lean = new Set((r.gates ?? []).map((g) => g.id));
  const g = new Map((r.gGates?.gates ?? []).map((x) => [x.id, x]));
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — a gate made of parts has a source only when every part has one
  const sourced = (x) => (Array.isArray(x.parts) ? x.parts.every((p) => p.source?.kind && p.source.kind !== 'none') : x.source?.kind !== 'none');
  const missing = (fr.mapsTo ?? []).filter((m) => !lean.has(m) && !(g.get(m) && sourced(g.get(m))));
  return { scorable: missing.length === 0, missing };
}

/** Level of one pillar: { level, checks: [{ file, status, reason }], why }. */
export function pillarLevel(p, evidence, current) {
  const checks = (p.checks ?? []).map((file) => ({ file, ...checkResult({ evidence: { kind: 'test', file } }, evidence, current) }));
  const mapped = (p.sources ?? []).length > 0 && LANES.includes(p.lane) && (p.requirements ?? []).length > 0;
  if (!mapped) return { level: 0, checks, why: 'not mapped' };
  const notPass = checks.filter((c) => c.status !== 'PASS');
  const missing = p.requirements.filter((q) => UPTO_C2.has(q.stage) && q.status !== 'present');
  if (!checks.length) return { level: 1, checks, why: 'no check declared' };
  if (notPass.length) return { level: 1, checks, why: `${notPass.length} check(s) not PASS` };
  if (missing.length) return { level: 1, checks, why: `Lean requirement missing: ${missing.map((q) => q.id).join(', ')}` };
  return { level: 2, checks, why: 'checks PASS, M2/M3 requirements present; C3 needs an external consumer' };
}

/** Whole board, deterministic for the same rubric + evidence + file hashes. */
export function board(r, evidence, current, ctx = {}) {
  const pillars = r.pillars.map((p) => {
    const l = pillarLevel(p, evidence, current);
    return { id: p.id, name: p.name, weight: p.weight, lane: p.lane, owner: p.owner, level: l.level, points: Math.round(p.weight * l.level / 5 * 10) / 10, why: l.why, estimatePct: p.estimatePct, checks: l.checks, requirements: p.requirements };
  });
  const score = Math.round(pillars.reduce((s, p) => s + p.weight * p.level / 5, 0) * 10) / 10;
  const estimate = Math.round(pillars.reduce((s, p) => s + p.weight * p.estimatePct / 100, 0) * 10) / 10;
  const tests = pillars.flatMap((p) => p.checks);
  const m1Missing = pillars.filter((p) => p.level < 1 || !p.owner).map((p) => p.id);
  const stage = m1Missing.length ? 'M0' : 'M1';
  // [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — gates carry their own status (not part of score / stage)
  // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — a Lean gate with release receipts is the worst of its checks and its receipts (same receiptStatus as G15, on ctx.tag)
  const gates = (r.gates ?? []).map((g) => {
    const s = gateStatus(g, evidence, current);
    const base = { id: g.id, status: s.status, why: s.why, checks: s.checks.map((c) => c.file) };
    if (!(g.receipts ?? []).length) return base;
    const rs = g.receipts.map((x) => ({ file: x.file, ...receiptStatus(x.type, ctx.readReceipt ? ctx.readReceipt(x.file) : null, ctx.tag, undefined, { minRuns: x.minRuns }) }));
    const status = [s, ...rs].reduce((w, p) => (STRICT[p.status] > STRICT[w] ? p.status : w), 'PASS');
    return { ...base, status, why: [`checks: ${s.why}`, ...rs.map((p) => `${p.file.split('/').pop()}: ${p.why}`)].join('; '), receipts: rs.map((p) => ({ file: p.file, status: p.status, why: p.why })) };
  });
  // [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G gates carry their own status too (not part of score / stage)
  const leanSt = Object.fromEntries(gates.map((g) => [g.id, g.status]));
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — the candidate commit comes from the rubric unless the caller passes one
  const gctx = { ...ctx, candidate: ctx.candidate ?? r.gGates?.candidate?.commit, candidateInfo: ctx.candidateInfo ?? r.gGates?.candidate, candidateTag: ctx.candidateTag ?? r.gGates?.candidate?.tag };
  const gGates = (r.gGates?.gates ?? []).map((g) => { const s = gGateStatus(g, leanSt, evidence, current, gctx); return { id: g.id, status: s.status, why: s.why, source: s.source, ...(s.parts ? { parts: s.parts } : {}) }; });
  // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — decisions with a status, on the target release only, make a gate stricter and name themselves
  const decisionsApplied = [];
  for (const d of r.gGates?.decisions ?? []) {
    if (!d.gate || !d.status || d.release !== ctx.tag || !DECISION_STATUSES.includes(d.status)) continue;
    const row = [...gates, ...gGates].find((g) => g.id === d.gate);
    if (!row) continue;
    const computed = row.status;
    if (STRICT[d.status] > STRICT[computed]) row.status = d.status;
    row.why = `${row.status} by decision (${d.by} ${d.at}, ${d.ref}); computed: ${computed} (${row.why})`;
    decisionsApplied.push({ gate: d.gate, release: d.release, status: d.status, by: d.by, at: d.at, ref: d.ref, computed });
  }
  return { rubric: r.version, profile: r.profile, commit: evidence?.commit ?? null, measuredAt: evidence?.at ?? null, score, estimate, stage, m1Missing, checksPass: tests.filter((c) => c.status === 'PASS').length, checksTotal: tests.length, pillars, gates, gGates, decisionsApplied };
}

/** LEAN + G gate status map for the FR gates. */
export function statusMap(b) { return Object.fromEntries([...(b.gates ?? []), ...(b.gGates ?? [])].map((g) => [g.id, g.status])); }

// [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G-GATES.md, generated from rubric.gGates + the board (one source; the claims live in rubric.json)
/** G-GATES.md. */
export function renderGGates(r, b) {
  const G = r.gGates; if (!G) return null;
  const st = new Map((b.gGates ?? []).map((g) => [g.id, g]));
  const used = new Map();
  for (const fr of r.releaseGates?.gates ?? []) for (const m of fr.mapsTo ?? []) if (G_ID.test(m)) used.set(m, [...(used.get(m) ?? []), fr.id]);
  const L = ['<!-- GENERATED by tools/backend-maturity.mjs from docs/backend-maturity/rubric.json (gGates) — do not edit -->', '# G01–G24 release gates', ''];
  L.push(`> **${G.label}.** ${G.note}`, '');
  L.push(gGatesApproved(r) ? `Approved: ${G.approved.by} / ${G.approved.at} / source=${G.approved.source}.` : 'Approval: none recorded (`gGates.approved` = { by, at, source }). Until then a FR PASS that rests on a G gate is PASS_DRAFT and gives no readiness credit.', '');
  for (const d of G.decisions ?? []) L.push(`- Decision: ${d.by} / ${d.at} / source=${d.source} — ${d.text}`);
  // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — the declared release candidate (or none)
  L.push('', G.candidate ? `Release candidate: \`${G.candidate.commit}\` (${G.candidate.by} / ${G.candidate.at}).` : 'Release candidate: none declared (`gGates.candidate` = { commit, at, by: owner | lane R }). Until then G19 and the freshness part of G24 are NOT_RUN.');
  L.push('', 'A G gate takes its status only from its source: `lean` = the status of that LEAN gate on the board; `checks` = its own test files under the board\'s evidence rule (PASS only when every file passes on current evidence; skip, stale or never run = NOT_RUN); `journey` = a journey record pinned to the published release (supporting checks can make it FAIL, never PASS); `receipt` = receipts measured on the pinned published release (a source-tree receipt is NOT_RUN, `notMeasurable` for that release is FAIL); `none` = no source yet, always NOT_RUN. A candidate receipt (`tools/candidate-receipt.mjs`: full suite + pre-merge gate on the candidate commit) counts only for the declared candidate; another commit is NOT_RUN (stale). `approval` = the owner\'s approval recorded for the declared candidate commit (another author or commit is NOT_RUN); `readme-section` = the README section\'s bullets equal a declared list (no list = NOT_RUN). A candidate review (`candidate-review@1`, by lane R or the owner) counts only when every area and every checked app pass on the candidate commit. A gate with parts is the worst of its parts. No gate is ever typed PASS.', '');
  L.push('| Gate | Claim | Used by | Source | Evidence / test | Status | Why |', '|---|---|---|---|---|---|---|');
  for (const g of G.gates) {
    const s = st.get(g.id) ?? { status: 'NOT_RUN', why: '' };
    // [2026-12-30 10:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — a gate with parts lists each part (claim · source · evidence); candidate receipts name their folder
    // [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — evidence text for approval / readme-section sources and candidate-tag receipts
    const evOf = (src) => src.kind === 'approval' ? 'the owner\'s approval recorded in `gGates.candidate.approved` for the candidate commit' : src.kind === 'readme-section' ? `\`${src.file}\` section "${src.heading}" matches ${src.items ? `the declared list (${src.items.length})` : 'a declared list (none declared yet)'}` : src.kind === 'receipt' && src.on === 'candidate-tag' ? src.receipts.map((x) => `\`${x.file}\` (${x.type}, on the candidate's release tag)`).join('<br>') : src.kind === 'lean' ? src.ref : src.kind === 'journey' ? [`journey ${src.journey} on the target release`, ...(src.checks ?? []).map((c) => `supporting: \`${c}\``)].join('<br>') : src.kind === 'receipt' ? src.receipts.map((x) => CANDIDATE_RECEIPTS.includes(x.type) ? `\`${x.dir}/<candidate sha12>${x.type === 'candidate-review' ? '.review' : ''}.json\` (${x.type}, on the candidate commit)` : `\`${x.file}\` (${x.type}, on the target release)`).join('<br>') : src.kind === 'checks' ? src.checks.map((c) => `\`${c}\``).join('<br>') : `no source yet${src.note ? ` — ${src.note}` : ''}`;
    const ev = Array.isArray(g.parts) ? g.parts.map((p, i) => `${i + 1}. ${p.claim} — ${p.source.kind}: ${evOf(p.source)}`).join('<br>') : evOf(g.source);
    L.push(`| ${g.id} | ${g.claim} | ${(used.get(g.id) ?? []).join(', ') || '—'} | ${Array.isArray(g.parts) ? 'parts' : g.source.kind} | ${ev} | ${s.status} | ${s.why} |`);
  }
  const undef = Array.from({ length: 24 }, (_, i) => `G${String(i + 1).padStart(2, '0')}`).filter((id) => !G.gates.some((g) => g.id === id));
  L.push('', `Not drafted (no FR01–FR10 gate needs them): ${undef.join(', ') || 'none'}.`, '');
  L.push('## FR gates and their sources', '', '| FR | Maps to | Scorable | Missing a source |', '|---|---|---|---|');
  for (const fr of r.releaseGates?.gates ?? []) { const sc = frScorable(fr, r); L.push(`| ${fr.id} | ${fr.mapsTo.join(', ')} | ${sc.scorable ? 'yes' : 'no'} | ${sc.missing.join(', ') || '—'} |`); }
  L.push('', 'Scorable means every mapped gate has a status source; the FR gate still needs its journey records and every mapped gate PASS to pass.', '');
  return L.join('\n');
}

/** Markdown board. */
export function render(r, b, journeys = {}) {
  const L = [];
  L.push('<!-- [2026-12-27 11:07 PM Johnny Chu - Chu Hoàng Anh] OB-L0-01 -->');
  L.push('# Open Backend — Lean maturity board');
  L.push('');
  L.push('<!-- GENERATED by tools/backend-maturity.mjs — do not edit; change docs/backend-maturity/rubric.json and rerun -->');
  L.push('');
  L.push(`Rubric **${b.rubric}** (${r.approved ? 'approved' : 'draft, weights not approved'}) · profile \`${b.profile}\` · evidence commit \`${String(b.commit ?? 'none').slice(0, 10)}\` · measured ${b.measuredAt ?? 'never'}`);
  L.push('');
  L.push(`**Verified score ${b.score} / 100 · stage ${b.stage} · checks ${b.checksPass}/${b.checksTotal} PASS**`);
  L.push('');
  L.push(`Functional estimate ${b.estimate} % — an analyst estimate from reading code, not measured, never part of the score.`);
  L.push('');
  L.push('Product levels C0–C5 and stages M0–M5 are not the Silk maturity levels. Skipped, not run or stale evidence never counts as PASS. Evidence is local (CI is down, OB-B2).');
  L.push('');
  L.push('| Pillar | Weight | Level | Points | Lane | Owner | Estimate | Why |');
  L.push('|---|---:|---|---:|---|---|---:|---|');
  for (const p of b.pillars) L.push(`| ${p.id} ${p.name} | ${p.weight} | C${p.level} | ${p.points} | ${p.lane} | ${p.owner ?? 'unassigned'} | ${p.estimatePct} % | ${p.why} |`);
  L.push('');
  L.push('## Lean requirements still missing');
  L.push('');
  L.push('| Requirement | Stage | What | Where |');
  L.push('|---|---|---|---|');
  for (const p of b.pillars) for (const q of p.requirements) if (q.status !== 'present') L.push(`| ${q.id} | ${q.stage} | ${q.what} | ${q.ref} |`);
  L.push('');
  L.push('## Gates');
  L.push('');
  L.push('| Gate | Stage | Lane | What | Status |');
  L.push('|---|---|---|---|---|');
  // [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — status from the gate's check files; a gate never changes the score
  const gs = new Map((b.gates ?? []).map((g) => [g.id, g.status]));
  for (const g of r.gates) L.push(`| ${g.id} | ${g.stage} | ${g.lane} | ${g.what} | ${gs.get(g.id) ?? 'NOT_RUN'} |`);
  L.push('');
  L.push('A gate is PASS only when every check file it lists passes on current evidence; skipped, stale or not-run checks leave it NOT_RUN. Gates are not weighted in the score.');
  L.push('');
  // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 — a gate bound to release receipts says why it is not PASS; decisions that set a status are listed
  const bound = (b.gates ?? []).filter((g) => g.receipts && g.status !== 'PASS');
  if (bound.length) { L.push(`Release-bound gates not PASS on the target release: ${bound.map((g) => `${g.id} ${g.status} (${g.why})`).join('; ')}.`); L.push(''); }
  if ((b.decisionsApplied ?? []).length) { L.push(`Decisions applied: ${b.decisionsApplied.map((d) => `${d.gate} ${d.status} on ${d.release} (${d.by} ${d.at}, ${d.ref}; computed ${d.computed})`).join('; ')}.`); L.push(''); }
  L.push(`M1 is open for: ${b.m1Missing.length ? b.m1Missing.join(', ') + ' (owner not assigned or not mapped)' : 'none'}.`);
  L.push('');
  // [2026-12-28 09:01 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 — M2A release view + LF work packages (status from rubric, never a checkmark typed into the board)
  const m = m2aReadiness(r, { journeys, lean: statusMap(b) });
  if (m.required) {
    L.push('## M2A Launchable Preview gates');
    L.push('');
    L.push(`**Readiness ${m.readiness} / 100 (${m.pass}/${m.required} PASS).** A gate passes only when every journey it lists has a valid \`journey-evidence@1\` record (published release, real PostgreSQL, consumer outside every repository — see [JOURNEYS.md](JOURNEYS.md), an OB-L2 draft awaiting the owner's review) and every gate it maps to passes. A G gate takes its status from the source listed in [G-GATES.md](G-GATES.md) (OB-L1 draft, approved by the owner on 2026-12-30); a G gate with no source stays NOT_RUN. ${gGatesApproved(r) ? `G gates approved by ${r.gGates.approved.by} on ${r.gGates.approved.at}.` : 'Until the owner approves the G gates (`rubric.json › gGates.approved`), a PASS that rests on one is shown as "PASS on draft gates" and gives no readiness credit.'} M2A is a sub-release gate, not a maturity stage.`);
    L.push('');
    L.push('| Gate | Lane | What | Maps to | Journey | Scorable | Status | Why |');
    L.push('|---|---|---|---|---|---|---|---|');
    for (const g of m.gates) { const sc = frScorable(g, r); L.push(`| ${g.id} | ${g.lane} | ${g.what} | ${g.mapsTo.join(', ')} | ${g.journey.join(', ') || '—'} | ${sc.scorable ? 'yes' : `no (${sc.missing.join(', ')})`} | ${g.status === DRAFT_PASS ? 'PASS on draft gates (awaiting owner review)' : g.status} | ${g.why} |`); }
    L.push('');
  }
  const wp = r.workPackages?.items ?? [];
  if (wp.length) {
    L.push('## Work packages (LF)');
    L.push('');
    L.push('Routing lane is a proposal; the owner assigns the DRI and work is claimed in `docs/phases/CLAIMS.md` before code. Lane R is the only releaser.');
    L.push('');
    L.push('| ID | Lane | Routing | P | What | Depends on | Status | Ref |');
    L.push('|---|---|---|---|---|---|---|---|');
    for (const w of wp) L.push(`| ${w.id} | ${w.lane} | ${w.routing} | ${w.priority} | ${w.what} | ${w.dependsOn.join(', ') || '—'} | ${w.status} | ${w.ref ?? '—'} |`);
    L.push('');
  }
  L.push('## Blockers');
  L.push('');
  for (const x of r.blockers) L.push(`- **${x.id}** ${x.what} (\`${x.ref}\`)`);
  L.push('');
  L.push('## Check results');
  L.push('');
  L.push('| Pillar | Test file | Status | Detail |');
  L.push('|---|---|---|---|');
  for (const p of b.pillars) for (const c of p.checks) L.push(`| ${p.id} | \`${c.file}\` | ${c.status} | ${c.reason} |`);
  L.push('');
  L.push(`## Deferred (outside the Lean roadmap, not counted as pass or N/A)`);
  L.push('');
  L.push(r.deferred.map((d) => `- ${d}`).join('\n'));
  L.push('');
  return L.join('\n');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const read = (f) => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8'));
  const rubric = read(FILES.rubric);
  const bad = validateRubric(rubric);
  if (bad.length) { for (const x of bad) console.log(`✗ ${x}`); console.log('RESULT: FAIL (rubric invalid)'); process.exit(1); }
  const current = (f) => (existsSync(path.join(ROOT, f)) ? sha256(readFileSync(path.join(ROOT, f))) : null);
  let evidence = existsSync(path.join(ROOT, FILES.evidence)) ? read(FILES.evidence) : null;
  // [2026-12-28 06:46 PM Johnny Chu - Chu Hoàng Anh] OB-L0-03 — --rerun-stale reruns only check files that are new or changed since their evidence (R-TEST-RERUN); each rerun entry records its own commit and time
  const stale = process.argv.includes('--rerun-stale');
  if (process.argv.includes('--run') || stale) {
    const lack = rubric.runEnv.filter((v) => !process.env[v]);
    if (lack.length) { console.log(`✗ missing ${lack.join(', ')} — nothing measured. RESULT: FAIL (environment)`); process.exit(2); }
    const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
    // [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — gate check files are measured too
    // [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G gate check files are measured too
    const all = [...new Set([...rubric.pillars.flatMap((p) => p.checks), ...(rubric.gates ?? []).flatMap((g) => g.checks ?? []), ...(rubric.gGates?.gates ?? []).flatMap((g) => g.source?.checks ?? [])])];
    if (stale && !evidence) { console.log('✗ no evidence to refresh — use --run. RESULT: FAIL'); process.exit(2); }
    if (!stale) evidence = { rubric: rubric.version, commit: git('rev-parse', 'HEAD'), node: process.version, db: true, at: new Date().toISOString(), files: {} };
    const todo = stale ? all.filter((f) => evidence.files[f]?.sha !== current(f)) : all;
    if (stale) {
      for (const f of Object.keys(evidence.files)) if (!all.includes(f)) delete evidence.files[f];
      console.log(`rerun ${todo.length} of ${all.length} check files`);
    }
    for (const f of todo) {
      const t0 = Date.now();
      const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', f], { cwd: ROOT, encoding: 'utf8', env: process.env, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
      const tests = parseTap(r.stdout);
      evidence.files[f] = { sha: current(f), exit: r.status ?? -1, ms: Date.now() - t0, tests, ...(stale ? { commit: git('rev-parse', 'HEAD'), at: new Date().toISOString() } : {}) };
      console.log(`  ${r.status === 0 ? '✓' : '✗'} ${f} — ${tests.length} tests, ${tests.filter((x) => x.status === 'pass').length} pass`);
    }
    writeFileSync(path.join(ROOT, FILES.evidence), JSON.stringify(evidence, null, 2) + '\n');
  }
  // [2026-12-30 08:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G15 receipt source — receipts and the target tag for 'receipt' G sources
  const readReceipt = (f) => { try { return JSON.parse(readFileSync(path.join(ROOT, f), 'utf8')); } catch { return null; } };
  // [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 FR08/FR10 sources — README sections for 'readme-section' sources
  const readText = (f) => { try { return readFileSync(path.join(ROOT, f), 'utf8'); } catch { return null; } };
  // [2026-12-30 10:29 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G01 journey source — journey statuses before the board, for 'journey' G sources
  const journeysForG = journeyStatus(read(JFILES.defs), loadRecords(ROOT).records);
  const b = board(rubric, evidence, current, { tag: read(JFILES.defs).target?.tag, readReceipt, readText, journeys: journeysForG });
  // [2026-12-30 05:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 — journey records feed the M2A gates
  const jdefs = read(JFILES.defs);
  const journeys = journeyStatus(jdefs, loadRecords(ROOT).records);
  const lean = statusMap(b);
  const gdoc = renderGGates(rubric, b);
  const md = render(rubric, b, journeys);
  // [2026-12-28 09:01 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 — JSON view carries M2A readiness and LF status too
  const m2a = m2aReadiness(rubric, { journeys, lean });
  const json = JSON.stringify({ ...b, pillars: b.pillars.map(({ requirements, ...p }) => p), gGates: b.gGates, m2a: { readiness: m2a.readiness, pass: m2a.pass, required: m2a.required, gates: m2a.gates.map(({ id, status, why }) => ({ id, status, why, scorable: frScorable({ mapsTo: rubric.releaseGates.gates.find((x) => x.id === id).mapsTo }, rubric).scorable })), journeys }, workPackages: (rubric.workPackages?.items ?? []).map(({ id, status, ref }) => ({ id, status, ref })) }, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    const same = (f, s) => existsSync(path.join(ROOT, f)) && readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n') === s;
    if (!same(FILES.md, md) || !same(FILES.json, json) || (gdoc && !same(FILES.ggates, gdoc))) { console.log(`✗ ${FILES.md} / ${FILES.json} out of date — run node tools/backend-maturity.mjs --write. RESULT: FAIL`); process.exit(1); }
    console.log(`✓ board up to date: ${b.score} / 100, stage ${b.stage}. RESULT: PASS`);
  } else if (process.argv.includes('--write') || process.argv.includes('--run') || stale) {
    writeFileSync(path.join(ROOT, FILES.md), md);
    writeFileSync(path.join(ROOT, FILES.json), json);
    if (gdoc) writeFileSync(path.join(ROOT, FILES.ggates), gdoc);
    console.log(`wrote ${FILES.md}: ${b.score} / 100, stage ${b.stage}, checks ${b.checksPass}/${b.checksTotal}`);
  } else process.stdout.write(md);
}
