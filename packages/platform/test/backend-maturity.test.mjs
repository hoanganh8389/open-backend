// [2026-12-27 11:08 PM Johnny Chu - Chu Hoàng Anh] OB-L0-01 — rules of tools/backend-maturity.mjs (Open Backend Lean board):
//   C2 only when every check PASS on current evidence AND every M2/M3 Lean requirement is present; skip, stale, missing evidence stay C1;
//   never above C2 (no external evidence kind yet); weights sum to 100; the committed rubric is valid and the board is reproducible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const B = await import('../../../tools/backend-maturity.mjs');
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const pillar = (o = {}) => ({ id: 'OBX', name: 'x', weight: 100, lane: 'OB-L1', owner: null, estimatePct: 50, sources: ['a.ts'], requirements: [{ id: 'R1', stage: 'M2', what: 'w', status: 'present', ref: 'a.ts' }], checks: ['t.test.mjs'], ...o });
const ev = (tests, sha = 'h1', exit = 0) => ({ commit: 'c', at: '2026-12-27T00:00:00Z', files: { 't.test.mjs': { sha, exit, tests } } });
const same = () => 'h1';

test('C2 needs every check PASS and every M2/M3 requirement present', () => {
  assert.equal(B.pillarLevel(pillar(), ev([{ name: 'a', status: 'pass' }]), same).level, 2);
  const miss = pillar({ requirements: [{ id: 'R1', stage: 'M3', what: 'w', status: 'missing', ref: 'x' }] });
  assert.equal(B.pillarLevel(miss, ev([{ name: 'a', status: 'pass' }]), same).level, 1, 'missing M3 requirement caps at C1');
  const m4 = pillar({ requirements: [{ id: 'R1', stage: 'M2', what: 'w', status: 'present', ref: 'x' }, { id: 'R2', stage: 'M4', what: 'w', status: 'missing', ref: 'x' }] });
  assert.equal(B.pillarLevel(m4, ev([{ name: 'a', status: 'pass' }]), same).level, 2, 'M4 requirement does not gate C2');
});

test('skip, fail, stale or missing evidence never reach C2', () => {
  const p = pillar();
  assert.equal(B.pillarLevel(p, ev([{ name: 'a', status: 'pass' }, { name: 'b', status: 'skip' }]), same).level, 1);
  assert.equal(B.pillarLevel(p, ev([{ name: 'a', status: 'fail' }]), same).level, 1);
  assert.equal(B.pillarLevel(p, ev([{ name: 'a', status: 'pass' }], 'old'), same).level, 1, 'test file changed after the run');
  assert.equal(B.pillarLevel(p, null, same).level, 1, 'never run');
  assert.equal(B.pillarLevel(pillar({ checks: [] }), ev([]), same).level, 1, 'no check declared');
  assert.equal(B.pillarLevel(pillar({ sources: [] }), ev([{ name: 'a', status: 'pass' }]), same).level, 0, 'not mapped');
});

test('score = sum(weight × level / 5); stage stays M0 while an owner is unassigned', () => {
  const r = { version: 'v', profile: 'P', pillars: [pillar({ weight: 60 }), pillar({ id: 'OBY', weight: 40, checks: [] })] };
  const b = B.board(r, ev([{ name: 'a', status: 'pass' }]), same);
  assert.equal(b.score, 60 * 2 / 5 + 40 * 1 / 5);
  assert.equal(b.stage, 'M0');
  const owned = { ...r, pillars: r.pillars.map((p) => ({ ...p, owner: 'someone' })) };
  assert.equal(B.board(owned, ev([{ name: 'a', status: 'pass' }]), same).stage, 'M1');
});

test('rubric validation: weights 100, known lanes and stages, paths exist', () => {
  const ok = { pillars: [pillar()], gates: [{ id: 'G', stage: 'M2', lane: 'OB-L0' }] };
  assert.deepEqual(B.validateRubric(ok, () => true), []);
  assert.match(B.validateRubric({ ...ok, pillars: [pillar({ weight: 90 })] }, () => true).join(), /sum to 90/);
  assert.match(B.validateRubric({ ...ok, pillars: [pillar({ lane: 'R' })] }, () => true).join(), /unknown lane/);
  assert.match(B.validateRubric(ok, () => false).join(), /path not found/);
});

// [2026-12-28 09:01 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 — M2A gates never PASS without journey evidence; bad mapping / status / dependency rejected
test('M2A gates stay NOT_RUN without journey evidence; readiness is PASS / required', () => {
  const r = { releaseGates: { gates: [{ id: 'FR01', lane: 'OB-L1', what: 'w', mapsTo: ['G01'], journey: ['J01'] }, { id: 'FR02', lane: 'OB-L1', what: 'w', mapsTo: ['LEAN-02'], journey: [] }] } };
  const m = B.m2aReadiness(r);
  assert.deepEqual([m.pass, m.required, m.readiness], [0, 2, 0]);
  assert.ok(m.gates.every((g) => g.status === 'NOT_RUN'));
});

test('rubric validation: release gate mapping, LF status vocabulary and dependencies', () => {
  const base = { pillars: [pillar()], gates: [{ id: 'LEAN-02', stage: 'M2', lane: 'OB-L0' }] };
  const ok = { ...base, releaseGates: { gates: [{ id: 'FR01', lane: 'OB-L1', mapsTo: ['G01', 'LEAN-02'] }] }, workPackages: { items: [{ id: 'LF-00', lane: 'OB-L0', status: 'planned', dependsOn: [] }] } };
  assert.deepEqual(B.validateRubric(ok, () => true), []);
  assert.match(B.validateRubric({ ...ok, releaseGates: { gates: [{ id: 'FR01', lane: 'OB-L1', mapsTo: ['G99'] }] } }, () => true).join(), /unknown gate G99/);
  assert.match(B.validateRubric({ ...ok, workPackages: { items: [{ id: 'LF-00', lane: 'OB-L0', status: 'done', dependsOn: [] }] } }, () => true).join(), /unknown status done/);
  assert.match(B.validateRubric({ ...ok, workPackages: { items: [{ id: 'LF-01', lane: 'OB-L0', status: 'planned', dependsOn: ['LF-99'] }] } }, () => true).join(), /depends on unknown LF-99/);
});

test('committed rubric is valid and the board renders the same twice', () => {
  const r = JSON.parse(readFileSync(path.join(ROOT, B.FILES.rubric), 'utf8'));
  assert.deepEqual(B.validateRubric(r), []);
  const b1 = B.board(r, null, same);
  assert.equal(B.render(r, b1), B.render(r, B.board(r, null, same)));
  assert.ok(b1.pillars.every((p) => p.level <= 2), 'no level above C2 without external evidence');
});

// [2026-12-29 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2-GATE — Lean gates get a status from their own check files, the same evidence rule as criteria:
//   PASS only when every listed check is PASS on current evidence; no check, skip, stale or never-run = NOT_RUN; any FAIL = FAIL. Gates never change the score.
test('Lean gate status: PASS only when every listed check passes on current evidence', () => {
  const pass = ev([{ name: 'a', status: 'pass' }]);
  const g = (checks) => ({ id: 'LEAN-X', stage: 'M2', lane: 'OB-L2', what: 'w', ...(checks ? { checks } : {}) });
  assert.equal(B.gateStatus(g(['t.test.mjs']), pass, same).status, 'PASS');
  assert.equal(B.gateStatus(g(), pass, same).status, 'NOT_RUN', 'no check listed');
  assert.equal(B.gateStatus(g([]), pass, same).status, 'NOT_RUN', 'empty check list');
  assert.equal(B.gateStatus(g(['t.test.mjs']), ev([{ name: 'a', status: 'pass' }, { name: 'b', status: 'skip' }]), same).status, 'NOT_RUN', 'skip');
  assert.equal(B.gateStatus(g(['t.test.mjs']), ev([{ name: 'a', status: 'pass' }], 'old'), same).status, 'NOT_RUN', 'stale');
  assert.equal(B.gateStatus(g(['t.test.mjs']), null, same).status, 'NOT_RUN', 'never run');
  assert.equal(B.gateStatus(g(['t.test.mjs']), ev([{ name: 'a', status: 'fail' }], 'h1', 1), same).status, 'FAIL');
  assert.equal(B.gateStatus(g(['t.test.mjs', 'u.test.mjs']), pass, same).status, 'NOT_RUN', 'one of two checks never ran');
});

test('Lean gates: check paths validated, rendered with status, score unchanged', () => {
  const p = pillar({ owner: 'o' });
  const r = { version: 'v', profile: 'P', pillars: [p], deferred: [], blockers: [], gates: [{ id: 'LEAN-X', stage: 'M2', lane: 'OB-L2', what: 'w', checks: ['t.test.mjs'] }] };
  assert.deepEqual(B.validateRubric({ ...r, gates: [{ ...r.gates[0], checks: ['gone.test.mjs'] }] }, (f) => f !== 'gone.test.mjs'), ['LEAN-X: path not found gone.test.mjs']);
  const e = ev([{ name: 'a', status: 'pass' }]);
  const b = B.board(r, e, same);
  assert.equal(b.score, B.board({ ...r, gates: [] }, e, same).score, 'gates do not change the score');
  assert.deepEqual(b.gates.map(({ id, status }) => ({ id, status })), [{ id: 'LEAN-X', status: 'PASS' }]);
  assert.match(B.render(r, b), /\| LEAN-X \| M2 \| OB-L2 \| w \| PASS \|/);
});

// [2026-12-30 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES — a G gate takes its status only from its source; 'none' never PASS; FR scorable = every mapped gate has a source
test('G gate status: lean ⇒ that LEAN status, checks ⇒ evidence rule, none ⇒ NOT_RUN even when everything else passes', () => {
  const pass = ev([{ name: 'a', status: 'pass' }]);
  assert.equal(B.gGateStatus({ id: 'G01', source: { kind: 'lean', ref: 'LEAN-01' } }, { 'LEAN-01': 'PASS' }, pass, same).status, 'PASS');
  assert.equal(B.gGateStatus({ id: 'G01', source: { kind: 'lean', ref: 'LEAN-01' } }, {}, pass, same).status, 'NOT_RUN');
  assert.equal(B.gGateStatus({ id: 'G02', source: { kind: 'checks', checks: ['t.test.mjs'] } }, {}, pass, same).status, 'PASS');
  assert.equal(B.gGateStatus({ id: 'G02', source: { kind: 'checks', checks: ['t.test.mjs'] } }, {}, ev([{ name: 'a', status: 'skip' }]), same).status, 'NOT_RUN', 'skip is not PASS');
  assert.equal(B.gGateStatus({ id: 'G02', source: { kind: 'checks', checks: ['t.test.mjs'] } }, {}, ev([{ name: 'a', status: 'fail' }], 'h1', 1), same).status, 'FAIL');
  const none = B.gGateStatus({ id: 'G23', source: { kind: 'none' } }, { G23: 'PASS' }, pass, same);
  assert.deepEqual([none.status, none.why], ['NOT_RUN', 'no source yet']);
});

test('G gates: validation, FR scorable, board feeds FR gates, G-GATES.md lists the draft label and undrafted ids', () => {
  const base = { version: 'v', profile: 'P', pillars: [pillar({ owner: 'o' })], deferred: [], blockers: [], gates: [{ id: 'LEAN-01', stage: 'M2', lane: 'OB-L0', checks: ['t.test.mjs'] }],
    releaseGates: { gates: [{ id: 'FR01', lane: 'OB-L1', what: 'w', mapsTo: ['G01', 'LEAN-01'], journey: [] }, { id: 'FR10', lane: 'OB-L0', what: 'w', mapsTo: ['G23'], journey: [] }] },
    gGates: { label: 'OB-L1 draft awaiting owner review', note: 'n', gates: [{ id: 'G01', claim: 'c', source: { kind: 'checks', checks: ['t.test.mjs'] } }, { id: 'G23', claim: 'c', source: { kind: 'none' } }] } };
  assert.deepEqual(B.validateRubric(base, () => true), []);
  const v = (g) => B.validateRubric({ ...base, gGates: { ...base.gGates, gates: [g] } }, (f) => f !== 'gone.test.mjs').join();
  assert.match(v({ id: 'G25', claim: 'c', source: { kind: 'none' } }), /outside G01–G24/);
  assert.match(v({ id: 'G01', source: { kind: 'none' } }), /no claim/);
  assert.match(v({ id: 'G01', claim: 'c', source: { kind: 'guess' } }), /unknown source kind/);
  assert.match(v({ id: 'G01', claim: 'c', source: { kind: 'lean', ref: 'LEAN-99' } }), /LEAN-99 unknown/);
  assert.match(v({ id: 'G01', claim: 'c', source: { kind: 'checks', checks: ['gone.test.mjs'] } }), /path not found gone/);
  assert.match(v({ id: 'G01', claim: 'c', source: { kind: 'none', checks: ['t.test.mjs'] } }), /only a 'checks' or 'journey' source/);
  assert.deepEqual(B.frScorable(base.releaseGates.gates[0], base), { scorable: true, missing: [] });
  assert.deepEqual(B.frScorable(base.releaseGates.gates[1], base), { scorable: false, missing: ['G23'] });
  assert.deepEqual(B.frScorable({ mapsTo: ['G05'] }, base), { scorable: false, missing: ['G05'] }, 'an undrafted G id has no source');
  const b = B.board(base, ev([{ name: 'a', status: 'pass' }]), same);
  assert.deepEqual(b.gGates.map(({ id, status }) => [id, status]), [['G01', 'PASS'], ['G23', 'NOT_RUN']]);
  assert.equal(b.score, B.board({ ...base, gGates: undefined }, ev([{ name: 'a', status: 'pass' }]), same).score, 'G gates do not change the score');
  const m = B.m2aReadiness(base, { lean: B.statusMap(b) });
  assert.match(m.gates[0].why, /journey/, 'FR01 still waits for a journey record, not for G01');
  assert.doesNotMatch(m.gates[0].why, /G01/);
  assert.match(m.gates[1].why, /G23/);
  const doc = B.renderGGates(base, b);
  assert.match(doc, /OB-L1 draft awaiting owner review/);
  assert.match(doc, /\| G23 \| c \| FR10 \| none \| no source yet \| NOT_RUN \|/);
  assert.match(doc, /Not drafted \(no FR01–FR10 gate needs them\): G02, G03/);
  assert.match(doc, /\| FR10 \| G23 \| no \| G23 \|/);
});

test('committed G gates: every G id an FR maps to is drafted, and no gate without a source can be PASS', () => {
  const r = JSON.parse(readFileSync(path.join(ROOT, B.FILES.rubric), 'utf8'));
  const drafted = new Set(r.gGates.gates.map((g) => g.id));
  for (const fr of r.releaseGates.gates) for (const m of fr.mapsTo) if (/^G\d/.test(m)) assert.ok(drafted.has(m), `${fr.id} maps to undrafted ${m}`);
  assert.deepEqual(r.gGates.approved, { by: 'owner', at: '2026-12-30', source: 'decision' });
  const b = B.board(r, { commit: 'c', at: 'x', files: {} }, () => 'h');
  for (const g of b.gGates) assert.notEqual(g.status, 'PASS', `${g.id} PASS with no evidence`);
});

// [2026-12-30 08:31 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G-GATES draft credit (OB-L0) — unapproved draft G gates give 0 readiness credit; approved ones give credit
test('readiness: a PASS that rests on unapproved draft G gates is PASS_DRAFT with no credit; gGates.approved gives credit', () => {
  const r = { gates: [{ id: 'LEAN-01', stage: 'M2', lane: 'OB-L0' }], releaseGates: { gates: [{ id: 'FR01', lane: 'OB-L1', what: 'w', mapsTo: ['G01', 'LEAN-01'], journey: ['J01'] }, { id: 'FR09', lane: 'OB-L4', what: 'w', mapsTo: ['LEAN-01'], journey: ['J01'] }] },
    gGates: { label: 'l', note: 'n', gates: [{ id: 'G01', claim: 'c', source: { kind: 'checks', checks: ['t.test.mjs'] } }] } };
  const io = { journeys: { J01: { status: 'PASS', why: 'r' } }, lean: { 'LEAN-01': 'PASS', G01: 'PASS' } };
  const draft = B.m2aReadiness(r, io);
  assert.deepEqual(draft.gates.map((g) => g.status), ['PASS_DRAFT', 'PASS'], 'only the FR resting on a G gate is held back');
  assert.match(draft.gates[0].why, /PASS on draft gates \(awaiting owner review\): G01/);
  assert.deepEqual([draft.pass, draft.readiness], [1, 50], 'the draft PASS gives no credit');
  const ok = B.m2aReadiness({ ...r, gGates: { ...r.gGates, approved: { by: 'owner', at: '2026-12-31', source: 'decision' } } }, io);
  assert.deepEqual([ok.gates[0].status, ok.pass, ok.readiness], ['PASS', 2, 100], 'approval gives credit');
  assert.match(B.render({ version: 'v', profile: 'P', pillars: [], deferred: [], blockers: [], ...r }, { ...B.board({ version: 'v', profile: 'P', pillars: [], deferred: [], blockers: [], gates: [] }, null, same), gates: [{ id: 'LEAN-01', status: 'PASS' }], gGates: [{ id: 'G01', status: 'PASS' }] }, io.journeys), /\| PASS on draft gates \(awaiting owner review\) \|/);
  assert.match(B.validateRubric({ ...r, pillars: [pillar()], gGates: { ...r.gGates, approved: { by: 'owner' } } }, () => true).join(), /gGates.approved needs/);
  assert.equal(B.m2aReadiness(r, { ...io, lean: { 'LEAN-01': 'PASS', G01: 'NOT_RUN' } }).gates[0].status, 'NOT_RUN', 'a draft gate that does not pass is not dressed up');
});

// [2026-12-30 08:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G15 receipt source (owner 2026-12-30) — G15 is decided only on the pinned release:
//   a receipt from source-tree checks or a `notMeasurable` record for the target never gives a PASS
test('G15 receipt source: source-tree receipt NOT_RUN, notMeasurable FAIL, only a release run passes', () => {
  const run = (ok) => ({ modes: { cold: { runs: [{ ok }] } } });
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { version: '0.9.18', ...run(true) }, 'v0.9.18').status, 'NOT_RUN', 'source tree / packed tarball, all runs ok');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.17', ...run(true) }, 'v0.9.18').status, 'NOT_RUN', 'another release');
  assert.equal(B.receiptStatus('lf05-run', { version: '0.9.17', ...run(true), notMeasurable: { version: '0.9.18', reason: 'setup missing' } }, 'v0.9.18').status, 'FAIL');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.18', ...run(false) }, 'v0.9.18').status, 'FAIL');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.18', modes: {} }, 'v0.9.18').status, 'NOT_RUN', 'no run');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', null, 'v0.9.18').status, 'NOT_RUN');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.18', ...run(true) }, undefined).status, 'NOT_RUN', 'no target');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.18', ...run(true) }, 'v0.9.18').status, 'PASS');
  const g = { id: 'G15', claim: 'c', source: { kind: 'receipt', receipts: [{ file: 'a.json', type: 'ob09-r2-quickstart' }, { file: 'b.json', type: 'lf05-run' }] } };
  const files = (a, b) => ({ tag: 'v0.9.18', readReceipt: (f) => ({ 'a.json': a, 'b.json': b })[f] });
  const pass = ev([{ name: 'a', status: 'pass' }]);
  assert.equal(B.gGateStatus(g, {}, pass, same, files({ version: '0.9.18', ...run(true) }, { version: '0.9.18', ...run(true) })).status, 'NOT_RUN', 'source-tree receipts only');
  assert.equal(B.gGateStatus(g, {}, pass, same, files({ release: 'v0.9.18', ...run(true) }, { notMeasurable: { version: '0.9.18' } })).status, 'FAIL', 'notMeasurable blocks');
  assert.equal(B.gGateStatus(g, {}, pass, same, files({ release: 'v0.9.18', ...run(true) }, { release: 'v0.9.18', ...run(true) })).status, 'PASS');
  assert.equal(B.gGateStatus(g, { G15: 'PASS' }, pass, same).status, 'NOT_RUN', 'no receipts read ⇒ not PASS');
  const base = { pillars: [pillar()], gates: [], gGates: { label: 'l', note: 'n', gates: [g] } };
  assert.deepEqual(B.validateRubric(base, () => true), []);
  assert.match(B.validateRubric({ ...base, gGates: { ...base.gGates, gates: [{ ...g, source: { kind: 'receipt', receipts: [{ file: 'a.json', type: 'guess' }] } }] } }, () => true).join(), /unknown receipt type/);
  assert.match(B.validateRubric({ ...base, gGates: { ...base.gGates, gates: [{ ...g, source: { kind: 'receipt', receipts: [] } }] } }, () => true).join(), /lists no receipt/);
});

test('committed G15 on v0.9.18: never PASS (the README path needs the setup script that came after the tag)', () => {
  const r = JSON.parse(readFileSync(path.join(ROOT, B.FILES.rubric), 'utf8'));
  const sb = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/SCOREBOARD.json'), 'utf8'));
  assert.equal(r.gGates.gates.find((g) => g.id === 'G15').source.kind, 'receipt');
  const tag = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/journeys.json'), 'utf8')).target.tag;
  if (tag === 'v0.9.18') assert.notEqual(sb.gGates.find((g) => g.id === 'G15').status, 'PASS');
});

// [2026-12-30 10:29 PM Johnny Chu - Chu Hoàng Anh] OB-L1 G01 journey source (OB-L0) — G01 is decided by the J01 record on the published release;
//   source-tree checks are supporting only: they can make it FAIL, never PASS on their own
test('G01 journey source: source-tree checks alone NOT_RUN; a supporting FAIL fails; the release record passes', () => {
  const g = { id: 'G01', claim: 'c', source: { kind: 'journey', journey: 'J01', checks: ['t.test.mjs'] } };
  const pass = ev([{ name: 'a', status: 'pass' }]), fail = ev([{ name: 'a', status: 'fail' }], 'h1', 1);
  assert.equal(B.gGateStatus(g, {}, pass, same, { journeys: { J01: { status: 'NOT_RUN', why: 'no record' } } }).status, 'NOT_RUN', 'source-tree checks pass, no release record');
  assert.equal(B.gGateStatus(g, {}, pass, same).status, 'NOT_RUN', 'journeys not read');
  assert.equal(B.gGateStatus(g, { G01: 'PASS' }, pass, same, {}).status, 'NOT_RUN', 'a lean map entry is not a source');
  assert.equal(B.gGateStatus(g, {}, fail, same, { journeys: { J01: { status: 'PASS', why: 'r' } } }).status, 'FAIL', 'supporting FAIL');
  assert.equal(B.gGateStatus(g, {}, pass, same, { journeys: { J01: { status: 'FAIL', why: 'step' } } }).status, 'FAIL');
  assert.equal(B.gGateStatus(g, {}, pass, same, { journeys: { J01: { status: 'PASS', why: 'r' } } }).status, 'PASS');
  assert.equal(B.gGateStatus({ ...g, source: { kind: 'journey', journey: 'J01' } }, {}, null, same, { journeys: { J01: { status: 'PASS', why: 'r' } } }).status, 'PASS', 'no supporting checks needed');
  const base = { pillars: [pillar()], gates: [], gGates: { label: 'l', note: 'n', gates: [g] } };
  assert.deepEqual(B.validateRubric(base, () => true), []);
  assert.match(B.validateRubric({ ...base, gGates: { ...base.gGates, gates: [{ ...g, source: { kind: 'journey', checks: [] } }] } }, () => true).join(), /needs a journey id/);
  const r = JSON.parse(readFileSync(path.join(ROOT, B.FILES.rubric), 'utf8'));
  assert.deepEqual(r.gGates.gates.find((x) => x.id === 'G01').source.kind, 'journey');
});
