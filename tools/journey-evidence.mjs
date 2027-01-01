#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 05:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 — evidence kind `journey-evidence@1` for the M2A / M2B release gates (owner decision 2026-12-30).
//   A journey (docs/backend-maturity/journeys.json, J01–J08, OB-L2 draft awaiting owner review) is proven by a record in docs/receipts/journeys/<Jxx>-<tag>.json that:
//   - pins the PUBLISHED GitHub Release of the target tag: every asset's sha256 equals the release's own digest (Q1 A);
//   - was produced from a clean tree by a consumer outside every repository: a separate process counts for M2A, M2B needs a container or another machine (Q3 C);
//   - ran exactly the journey's current step list, in order, every step passing, with at least one refused negative case — a skipped or missing step is never a pass;
//   - names the step-list hash, so a changed journey makes its old records stale.
//   An FR gate is PASS only when every journey it lists has such a record AND every gate in its mapsTo is PASS; any FAIL = FAIL; everything else NOT_RUN.
//   A G01–G24 id takes its status from its source in rubric.gGates (G-GATES.md, OB-L1 draft); with no source it stays NOT_RUN and says why (never assumed PASS).
// [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G gate statuses now come from rubric.gGates through backend-maturity statusMap
//
//   node tools/journey-evidence.mjs            print the status of every journey and FR gate
//   node tools/journey-evidence.mjs --write    regenerate docs/backend-maturity/JOURNEYS.md
//   node tools/journey-evidence.mjs --check    journeys.json valid, JOURNEYS.md up to date, every record valid or reported — exit 1 if not
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'journey-evidence@1';
export const FILES = { defs: 'docs/backend-maturity/journeys.json', md: 'docs/backend-maturity/JOURNEYS.md', records: 'docs/receipts/journeys' };
const HEX64 = /^[0-9a-f]{64}$/;

/** Hash of a journey's step list (ids, what, expect, negative): a record names it; a different hash = the record is stale. */
export function stepsHash(journey) {
  return createHash('sha256').update(JSON.stringify(journey.steps.map((s) => [s.id, s.what, s.expect, Boolean(s.negative)]))).digest('hex');
}

/** Errors of journeys.json against the release gates of the rubric (empty = valid). */
export function validateDefs(defs, releaseGates = []) {
  const bad = [];
  if (!defs?.target?.tag || !/^v\d+\.\d+\.\d+$/.test(defs.target.tag)) bad.push('target.tag must be a released vX.Y.Z');
  if (defs?.status === 'draft' && !defs.draftedBy) bad.push('a draft names who drafted it');
  // [2027-01-01 07:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-426 — decisions hold owner decisions only; anything else (a lane's or OB-L0's coordination) is a note and never counts as a decision
  for (const [i, d] of (defs?.decisions ?? []).entries()) if (d.by !== 'owner' || d.source !== 'decision') bad.push(`decision ${i} (${d.by} / ${d.source}): decisions hold owner decisions only; put it in notes`);
  for (const [i, n] of (defs?.notes ?? []).entries()) if (!n.by || !n.at || !n.source || !n.text) bad.push(`note ${i} needs by, at, source and text`);
  const ids = new Set();
  for (const j of defs?.journeys ?? []) {
    if (!/^J\d\d$/.test(j.id) || ids.has(j.id)) bad.push(`${j.id}: bad or duplicate id`);
    ids.add(j.id);
    if (!j.steps?.length) bad.push(`${j.id}: no steps`);
    const sids = new Set();
    for (const s of j.steps ?? []) { if (!s.id || sids.has(s.id)) bad.push(`${j.id}: bad or duplicate step ${s.id}`); sids.add(s.id); if (!s.what || !s.expect) bad.push(`${j.id}.${s.id}: what / expect missing`); }
    if (!(j.steps ?? []).some((s) => s.negative)) bad.push(`${j.id}: no negative step`);
  }
  for (const g of releaseGates) for (const jid of g.journey ?? []) {
    const j = (defs?.journeys ?? []).find((x) => x.id === jid);
    if (!j) bad.push(`${g.id}: journey ${jid} is not defined`);
    else if (!(j.gates ?? []).includes(g.id)) bad.push(`${jid}: does not list gate ${g.id} that uses it`);
  }
  for (const j of defs?.journeys ?? []) for (const gid of j.gates ?? []) if (!releaseGates.some((g) => g.id === gid && (g.journey ?? []).includes(j.id))) bad.push(`${j.id}: lists gate ${gid}, which does not use it`);
  return bad;
}

/** Problems of one record against the current definitions (empty = valid). stage: 'M2A' | 'M2B'. */
export function checkRecord(rec, defs, stage = 'M2A') {
  // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — a report of `journey-run --local` (a pack of a working tree, not a published release) is never evidence, whatever its steps say
  if (rec?.local) return [`local pre-check report (journey-run --local, commit ${String(rec.local.commit ?? '-').slice(0, 12)}): never evidence`];
  const out = [];
  if (rec?.schema !== SCHEMA) return [`schema ${rec?.schema}: need ${SCHEMA}`];
  const j = defs.journeys.find((x) => x.id === rec.journey);
  if (!j) return [`journey ${rec.journey} is not defined`];
  if (rec.stepsHash !== stepsHash(j)) out.push('stale: the journey steps changed since this record');
  const a = rec.artifact ?? {};
  if (a.source !== 'github-release') out.push('artifact is not a published GitHub Release');
  if (a.repo !== defs.target.repo || a.tag !== defs.target.tag) out.push(`artifact ${a.repo}@${a.tag} is not the target ${defs.target.repo}@${defs.target.tag}`);
  if (!a.publishedAt) out.push('release publishedAt missing');
  if (!a.assets?.length) out.push('no release asset pinned');
  for (const x of a.assets ?? []) if (!HEX64.test(x.sha256 ?? '') || x.sha256 !== x.releaseDigest) out.push(`asset ${x.name}: sha256 does not equal the release digest`);
  if (rec.source?.dirty !== false || !/^[0-9a-f]{40}$/.test(rec.source?.commit ?? '')) out.push('not produced from a clean, named commit');
  const c = rec.consumer ?? {};
  if (!(defs.consumers[stage] ?? []).includes(c.mode)) out.push(`consumer ${c.mode} does not count for ${stage}`);
  if (c.outsideRepo !== true || c.coreCheckout !== false) out.push('consumer must run outside every repository without a core checkout');
  for (const k of ['os', 'node', 'postgres']) if (!rec.machine?.[k]) out.push(`machine.${k} missing`);
  const steps = rec.steps ?? [];
  if (JSON.stringify(steps.map((s) => s.id)) !== JSON.stringify(j.steps.map((s) => s.id))) out.push(`steps ${steps.map((s) => s.id).join(',')} are not the journey's ${j.steps.map((s) => s.id).join(',')}`);
  for (const s of steps) if (s.status !== 'pass') out.push(`step ${s.id}: ${s.status ?? 'no status'}`);
  const neg = j.steps.filter((s) => s.negative).map((s) => s.id);
  // [2026-12-30 06:16 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — a negative step that failed or was blocked already fails as a step; only a "pass" must show the refusal (so an honest FAIL record stays FAIL, not NOT_RUN)
  for (const id of neg) { const s = steps.find((x) => x.id === id); if (s && s.status === 'pass' && !s.refused) out.push(`negative step ${id}: not shown as refused`); }
  return out;
}

/** Status of each journey: PASS (a valid record), FAIL (a record that ran and failed a step), NOT_RUN (none, stale or invalid) + why. */
export function journeyStatus(defs, records, stage = 'M2A') {
  return Object.fromEntries(defs.journeys.map((j) => {
    const mine = records.filter((r) => r.journey === j.id);
    if (!mine.length) return [j.id, { status: 'NOT_RUN', why: 'no record' }];
    const judged = mine.map((r) => ({ r, bad: checkRecord(r, defs, stage) }));
    const good = judged.find((x) => !x.bad.length);
    if (good) return [j.id, { status: 'PASS', why: `record ${good.r.id ?? ''}`.trim() }];
    const failed = judged.find((x) => x.bad.every((b) => b.startsWith('step ')) && x.r.stepsHash === stepsHash(j));
    if (failed) return [j.id, { status: 'FAIL', why: failed.bad.join('; ') }];
    return [j.id, { status: 'NOT_RUN', why: judged[0].bad.join('; ') }];
  }));
}

/** An FR gate from its journeys and its mapsTo gates (leanStatus: id ⇒ PASS | FAIL | NOT_RUN; ids it does not know have no status source). */
export function frGateStatus(gate, journeys, leanStatus) {
  const parts = [...(gate.journey ?? []).map((id) => ({ id, ...(journeys[id] ?? { status: 'NOT_RUN', why: 'journey not defined' }) })),
    ...(gate.mapsTo ?? []).map((id) => (leanStatus[id] ? { id, status: leanStatus[id], why: '' } : { id, status: 'NOT_RUN', why: 'no status source in this repository' }))];
  if (!(gate.journey ?? []).length) parts.push({ id: 'journey', status: 'NOT_RUN', why: 'the gate lists no journey' });
  if (parts.some((p) => p.status === 'FAIL')) return { status: 'FAIL', why: parts.filter((p) => p.status === 'FAIL').map((p) => p.id).join(', ') + ' FAIL' };
  if (parts.every((p) => p.status === 'PASS')) return { status: 'PASS', why: 'every journey record valid and every mapped gate PASS' };
  const open = parts.filter((p) => p.status !== 'PASS');
  return { status: 'NOT_RUN', why: open.map((p) => `${p.id}: ${p.why || p.status}`).join('; ') };
}

// [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — the files that are local pre-check reports; --check fails while any sits in docs/receipts
export const localReports = (records) => records.filter((r) => r.local).map((r) => r.id);

/** Records in docs/receipts/journeys (a file that does not parse is reported, not skipped). */
export function loadRecords(root = ROOT) {
  const dir = path.join(root, FILES.records);
  if (!existsSync(dir)) return { records: [], unreadable: [] };
  const records = [], unreadable = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    try { records.push({ id: f, ...JSON.parse(readFileSync(path.join(dir, f), 'utf8')) }); } catch (e) { unreadable.push(`${f}: ${e.message}`); }
  }
  return { records, unreadable };
}

/** JOURNEYS.md, generated. */
export function renderDoc(defs) {
  const L = ['<!-- GENERATED by tools/journey-evidence.mjs --write from journeys.json — do not edit -->', '# Release journeys J01–J08', ''];
  if (defs.status === 'draft') L.push(`> **DRAFT by ${defs.draftedBy}, awaiting the owner's review.** Built from FR01–FR10 and the evidence already recorded; §5 of OPEN-BACKEND-LEAN-FAST-RELEASE was not supplied. Until the owner reviews it, a record proves only this draft.`, '');
  L.push(`Target artifact: the published GitHub Release **${defs.target.repo}@${defs.target.tag}** — ${defs.target.note}`, '');
  L.push(`Consumer: M2A accepts ${defs.consumers.M2A.join(' / ')}; M2B accepts ${defs.consumers.M2B.join(' / ')}. Always outside every repository and without a core checkout.`, '');
  L.push('Decisions:', '', ...defs.decisions.map((d) => `- ${d.by} · ${d.at} · ${d.source}: ${d.text}`), '');
  if (defs.notes?.length) L.push('Notes (not decisions):', '', ...defs.notes.map((n) => `- ${n.by} · ${n.at} · ${n.source}: ${n.text}`), ''); // [2027-01-01 07:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-426
  L.push(`A record is \`${SCHEMA}\` in \`${FILES.records}/\`, checked by \`tools/journey-evidence.mjs\`: every asset's sha256 equals the release digest, clean named commit, the journey's step list in order with its hash, every step passing, every negative step shown refused. An FR gate passes only when every journey it lists has a valid record and every gate in its mapsTo passes; A G01–G24 id takes its status from the source in [G-GATES.md](G-GATES.md) (OB-L1 draft, approved by the owner on 2026-12-30); a G gate with no source, or not drafted, stays NOT_RUN.`, '');
  for (const j of defs.journeys) {
    L.push(`## ${j.id} — ${j.title}`, '', `Gates: ${j.gates.length ? j.gates.join(', ') : '— (' + (j.note ?? 'none') + ')'} · step-list hash \`${stepsHash(j).slice(0, 12)}\``, '');
    L.push('| Step | What | Expected | Negative |', '|---|---|---|---|');
    for (const s of j.steps) L.push(`| ${s.id} | ${s.what} | ${s.expect} | ${s.negative ? 'yes' : ''} |`);
    L.push('');
  }
  return L.join('\n');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const defs = JSON.parse(readFileSync(path.join(ROOT, FILES.defs), 'utf8'));
  const rubric = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/rubric.json'), 'utf8'));
  const bad = validateDefs(defs, rubric.releaseGates?.gates ?? []);
  const md = renderDoc(defs);
  const { records, unreadable } = loadRecords();
  const js = journeyStatus(defs, records);
  if (process.argv.includes('--write')) { writeFileSync(path.join(ROOT, FILES.md), md); console.log(`wrote ${FILES.md}`); }
  for (const [id, s] of Object.entries(js)) console.log(`${id} ${s.status} — ${s.why}`);
  for (const u of unreadable) console.log(`✗ unreadable record ${u}`);
  if (process.argv.includes('--check')) {
    const same = existsSync(path.join(ROOT, FILES.md)) && readFileSync(path.join(ROOT, FILES.md), 'utf8').replace(/\r\n/g, '\n') === md;
    for (const x of bad) console.log(`✗ ${x}`);
    if (!same) console.log(`✗ ${FILES.md} out of date — run node tools/journey-evidence.mjs --write`);
    const locals = localReports(records); // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
    for (const f of locals) console.log(`✗ ${f} is a local pre-check report (journey-run --local): it never belongs in ${FILES.records}`);
    const ok = !bad.length && same && !unreadable.length && !locals.length;
    console.log(`RESULT: ${ok ? 'PASS' : 'FAIL'}`); process.exit(ok ? 0 : 1);
  }
}
