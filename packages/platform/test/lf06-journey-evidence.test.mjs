// [2026-12-30 05:39 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 — journey-evidence@1 and the M2A gates (owner decision 2026-12-30):
//   a record counts only for the published release of the target tag (every asset sha256 = release digest), a clean named commit, a consumer outside
//   every repository (separate process for M2A; container / other machine for M2B), the journey's current step list in order, every step passing,
//   every negative step refused. An FR gate is PASS only when its journeys have valid records AND its mapsTo gates PASS; a G id has no status source here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const J = await import('../../../tools/journey-evidence.mjs');
const B = await import('../../../tools/backend-maturity.mjs');
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const defs = JSON.parse(readFileSync(path.join(ROOT, J.FILES.defs), 'utf8'));
const rubric = JSON.parse(readFileSync(path.join(ROOT, B.FILES.rubric), 'utf8'));
const j07 = defs.journeys.find((x) => x.id === 'J07');
const D = 'a'.repeat(64);

const record = (over = {}) => ({
  schema: J.SCHEMA, journey: 'J07', stepsHash: J.stepsHash(j07),
  artifact: { source: 'github-release', repo: defs.target.repo, tag: defs.target.tag, publishedAt: '2026-12-30T01:36:58Z', assets: [{ name: 'bizcity-cli.tgz', sha256: D, releaseDigest: D }] },
  source: { commit: 'b'.repeat(40), dirty: false },
  consumer: { mode: 'separate-process', outsideRepo: true, coreCheckout: false },
  machine: { os: 'x', node: 'v24', postgres: '16' },
  steps: j07.steps.map((s) => ({ id: s.id, status: 'pass', ...(s.negative ? { refused: true } : {}) })),
  ...over,
});

test('journeys.json: valid, consistent with the FR gates, drafted by OB-L2 and labelled as awaiting the owner, pinned to a published tag', () => {
  assert.deepEqual(J.validateDefs(defs, rubric.releaseGates.gates), []);
  assert.equal(defs.status, 'draft'); assert.equal(defs.draftedBy, 'OB-L2'); assert.equal(defs.reviewedBy, null);
  assert.deepEqual(defs.journeys.map((x) => x.id), ['J01', 'J02', 'J03', 'J04', 'J05', 'J06', 'J07', 'J08']);
  // [2027-01-01 07:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-426 — decisions hold owner decisions only; a coordination entry goes to notes (by / at / source / text kept)
  assert.ok(Array.isArray(defs.notes) && defs.notes.some((n) => n.by === 'OB-L0' && n.source === 'coordination' && /J03 create/.test(n.text)), 'the OB-L0 J03 note lives in notes');
  assert.match(J.validateDefs({ ...defs, decisions: [...defs.decisions, { by: 'OB-L0', at: '2026-12-31', source: 'coordination', text: 'x' }] }, rubric.releaseGates.gates).join(), /decisions hold owner decisions only/);
  assert.match(J.validateDefs({ ...defs, notes: [{ by: 'OB-L0', text: 'x' }] }, rubric.releaseGates.gates).join(), /note 0 needs by, at, source and text/);
  assert.ok(defs.decisions.every((d) => d.by === 'owner' && d.at === '2026-12-30' && d.source === 'decision'));
  const doc = readFileSync(path.join(ROOT, J.FILES.md), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(doc, J.renderDoc(defs), 'JOURNEYS.md is generated — run node tools/journey-evidence.mjs --write');
  assert.match(doc, /DRAFT by OB-L2, awaiting the owner's review/);
  // a broken definition is refused
  assert.match(J.validateDefs({ ...defs, journeys: defs.journeys.filter((x) => x.id !== 'J06') }, rubric.releaseGates.gates).join(), /FR06: journey J06 is not defined/);
  assert.match(J.validateDefs({ ...defs, journeys: [{ ...j07, steps: j07.steps.map((s) => ({ ...s, negative: false })) }] }, []).join(), /no negative step/);
  assert.match(J.validateDefs({ ...defs, target: { ...defs.target, tag: 'v0.9.19-rc.1' } }, []).join(), /released vX\.Y\.Z/);
});

test('a valid record passes; each broken part makes it not count', () => {
  assert.deepEqual(J.checkRecord(record(), defs), []);
  const bad = (over, re, stage) => assert.match(J.checkRecord(record(over), defs, stage).join(' | '), re);
  bad({ artifact: { ...record().artifact, source: 'packed-from-tree' } }, /not a published GitHub Release/);
  bad({ artifact: { ...record().artifact, tag: 'v0.9.17' } }, /is not the target/);
  bad({ artifact: { ...record().artifact, assets: [{ name: 'x.tgz', sha256: D, releaseDigest: 'c'.repeat(64) }] } }, /does not equal the release digest/);
  bad({ artifact: { ...record().artifact, assets: [] } }, /no release asset pinned/);
  bad({ source: { commit: 'b'.repeat(40), dirty: true } }, /clean, named commit/);
  bad({ consumer: { mode: 'separate-process', outsideRepo: false, coreCheckout: false } }, /outside every repository/);
  bad({ consumer: { mode: 'separate-process', outsideRepo: true, coreCheckout: true } }, /without a core checkout/);
  bad({}, /does not count for M2B/, 'M2B');
  assert.deepEqual(J.checkRecord(record({ consumer: { mode: 'container', outsideRepo: true, coreCheckout: false } }), defs, 'M2B'), []);
  bad({ steps: record().steps.slice(1) }, /are not the journey's/);
  bad({ steps: [...record().steps].reverse() }, /are not the journey's/);
  bad({ steps: record().steps.map((s, i) => (i === 0 ? { ...s, status: 'skip' } : s)) }, /step retrieve: skip/);
  bad({ steps: record().steps.map((s) => ({ ...s, refused: false })) }, /wrong-digest-refused: not shown as refused/);
  bad({ stepsHash: 'f'.repeat(64) }, /stale/);
  bad({ machine: { os: 'x', node: 'v24' } }, /machine\.postgres missing/);
  assert.match(J.checkRecord({ ...record(), schema: 'other@1' }, defs).join(), /need journey-evidence@1/);
});

test('journey status: none ⇒ NOT_RUN; valid ⇒ PASS; ran and failed a step ⇒ FAIL; stale or wrong artifact ⇒ NOT_RUN', () => {
  assert.equal(J.journeyStatus(defs, []).J07.status, 'NOT_RUN');
  assert.equal(J.journeyStatus(defs, [record()]).J07.status, 'PASS');
  assert.equal(J.journeyStatus(defs, [record({ steps: record().steps.map((s, i) => (i === 2 ? { ...s, status: 'fail' } : s)) })]).J07.status, 'FAIL');
  assert.equal(J.journeyStatus(defs, [record({ stepsHash: 'f'.repeat(64) })]).J07.status, 'NOT_RUN');
  assert.equal(J.journeyStatus(defs, [record({ artifact: { ...record().artifact, tag: 'v0.9.17' } })]).J07.status, 'NOT_RUN');
});

test('FR gate: PASS needs its journeys AND its mapsTo gates; a G id has no status source; any FAIL is FAIL', () => {
  const fr09 = rubric.releaseGates.gates.find((g) => g.id === 'FR09'); // J07 + LEAN-08
  const pass = { J07: { status: 'PASS', why: '' } };
  assert.equal(J.frGateStatus(fr09, pass, { 'LEAN-08': 'PASS' }).status, 'PASS');
  assert.equal(J.frGateStatus(fr09, pass, { 'LEAN-08': 'NOT_RUN' }).status, 'NOT_RUN');
  assert.equal(J.frGateStatus(fr09, {}, { 'LEAN-08': 'PASS' }).status, 'NOT_RUN');
  assert.equal(J.frGateStatus(fr09, { J07: { status: 'FAIL', why: 'x' } }, { 'LEAN-08': 'PASS' }).status, 'FAIL');
  assert.equal(J.frGateStatus(fr09, pass, { 'LEAN-08': 'FAIL' }).status, 'FAIL');
  const fr01 = rubric.releaseGates.gates.find((g) => g.id === 'FR01'); // J01 + G01 + LEAN-01
  const s = J.frGateStatus(fr01, { J01: { status: 'PASS', why: '' } }, { 'LEAN-01': 'PASS' });
  assert.equal(s.status, 'NOT_RUN'); assert.match(s.why, /G01: no status source/);
  assert.equal(J.frGateStatus(rubric.releaseGates.gates.find((g) => g.id === 'FR10'), {}, {}).status, 'NOT_RUN');
  // the board reads the same rule
  const r = { releaseGates: { gates: [fr09] } };
  assert.equal(B.m2aReadiness(r, { journeys: pass, lean: { 'LEAN-08': 'PASS' } }).readiness, 100);
  assert.equal(B.m2aReadiness(r).readiness, 0);
});

// [2026-12-30 06:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — records now exist (J01, J04, J07): the board must equal what the records + LEAN gates say
test('committed board: every FR gate status equals its journeys (from the committed records) and its mapsTo gates; each says why', () => {
  const { records, unreadable } = J.loadRecords(ROOT);
  assert.deepEqual(unreadable, []);
  const sb = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/SCOREBOARD.json'), 'utf8'));
  const journeys = J.journeyStatus(defs, records);
  // [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — G gates (rubric.gGates) carry a status too, read like the LEAN gates
  const lean = Object.fromEntries([...sb.gates, ...(sb.gGates ?? [])].map((g) => [g.id, g.status]));
  for (const g of rubric.releaseGates.gates) {
    const on = sb.m2a.gates.find((x) => x.id === g.id);
    // [2026-12-30 08:31 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES draft credit — a PASS resting on unapproved G gates is shown as PASS_DRAFT
    const want = J.frGateStatus(g, journeys, lean).status;
    assert.equal(on.status, want === 'PASS' && !rubric.gGates?.approved && g.mapsTo.some((m) => /^G\d/.test(m)) ? 'PASS_DRAFT' : want, g.id);
    assert.ok(on.why, `${g.id} says why`);
  }
  if (!records.length) assert.ok(sb.m2a.gates.every((g) => g.status === 'NOT_RUN'), 'no FR gate passes without a journey record');
});
