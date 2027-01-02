// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 10:54 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-412 (OB-L0 giao, (a) + (b) duyệt) — the board showed FR07 PASS on v0.9.19 while its
//   measurements (LEAN-10 footprint, OB09-R2 quick start) were receipts of v0.9.18: a Lean gate was PASS when its check tests passed, and those
//   tests only validate the committed receipt, never its release against journeys.json › target.tag. And the OB-L0 decision "G15 on v0.9.19 is
//   FAIL (L-394)" was text only: G15 / FR02 still computed NOT_RUN.
//   (a) A Lean gate may list `receipts` (file, type, minRuns), judged with the same receiptStatus as G15; the gate is the worst of its checks and
//       its receipts. LEAN-10's footprint receipt needs ≥ 5 runs on the target release (FR07: ≥ 5 fresh installs).
//   (b) A decision may carry { gate, release, status, ref }: on that release it makes that gate stricter (FAIL > NOT_RUN > PASS), never PASS;
//       the gate's why and the board name the decision. A decision with status PASS makes the rubric invalid (the tool's existing exit 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const B = await import('../../../tools/backend-maturity.mjs');
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const pillar = { id: 'OBX', name: 'x', weight: 100, lane: 'OB-L1', owner: 'o', estimatePct: 50, sources: ['a.ts'], requirements: [{ id: 'R1', stage: 'M2', what: 'w', status: 'present', ref: 'a.ts' }], checks: ['t.test.mjs'] };
const ev = { commit: 'c', at: '2027-01-01T00:00:00Z', files: { 't.test.mjs': { sha: 'h1', exit: 0, tests: [{ name: 'a', status: 'pass' }] } } };
const same = () => 'h1';
const foot = (release, n, ok = true) => ({ schema: 'lean10-footprint@1', release, version: release.replace(/^v/, ''), installs: { runs: Array.from({ length: n }, (_, i) => ({ ok: i === 0 ? ok : true })) } });
const quick = (release) => ({ release, modes: { cold: { runs: [{ ok: true }] } } });

test('L-412 (a): footprint receipt — only the target release counts, ≥ minRuns runs, a failed run fails', () => {
  assert.equal(B.receiptStatus('lean10-footprint', foot('v0.9.18', 5), 'v0.9.19', undefined, { minRuns: 5 }).status, 'NOT_RUN');
  assert.match(B.receiptStatus('lean10-footprint', foot('v0.9.18', 5), 'v0.9.19', undefined, { minRuns: 5 }).why, /measured on v0\.9\.18, target v0\.9\.19/);
  assert.equal(B.receiptStatus('lean10-footprint', foot('v0.9.19', 4), 'v0.9.19', undefined, { minRuns: 5 }).status, 'NOT_RUN', '4 installs < 5');
  assert.match(B.receiptStatus('lean10-footprint', foot('v0.9.19', 4), 'v0.9.19', undefined, { minRuns: 5 }).why, /4 run\(s\) on v0\.9\.19, need ≥ 5/);
  assert.equal(B.receiptStatus('lean10-footprint', foot('v0.9.19', 5, false), 'v0.9.19', undefined, { minRuns: 5 }).status, 'FAIL');
  assert.equal(B.receiptStatus('lean10-footprint', foot('v0.9.19', 5), 'v0.9.19', undefined, { minRuns: 5 }).status, 'PASS');
});

test('L-412 (a): a Lean gate with receipts is the worst of its checks and its receipts; passing tests on an old receipt are not PASS', () => {
  const lean = { id: 'LEAN-10', stage: 'M4', lane: 'OB-L2', what: 'w', checks: ['t.test.mjs'], receipts: [{ file: 'f.json', type: 'lean10-footprint', minRuns: 5 }, { file: 'q.json', type: 'ob09-r2-quickstart' }] };
  const r = { version: 'v', profile: 'P', pillars: [pillar], gates: [lean] };
  const at = (f, q, tag = 'v0.9.19') => B.board(r, ev, same, { tag, readReceipt: (x) => ({ 'f.json': f, 'q.json': q })[x] ?? null }).gates[0];
  const old = at(foot('v0.9.18', 5), quick('v0.9.18'));
  assert.equal(old.status, 'NOT_RUN', 'checks pass, receipts are v0.9.18');
  assert.match(old.why, /f\.json: measured on v0\.9\.18, target v0\.9\.19/);
  assert.equal(at(foot('v0.9.19', 5), quick('v0.9.19')).status, 'PASS');
  assert.equal(at(foot('v0.9.19', 5, false), quick('v0.9.19')).status, 'FAIL');
  assert.equal(B.board(r, ev, same).gates[0].status, 'NOT_RUN', 'no target release ⇒ not PASS');
  const failing = { ...ev, files: { 't.test.mjs': { sha: 'h1', exit: 1, tests: [{ name: 'a', status: 'fail' }] } } };
  assert.equal(B.board(r, failing, same, { tag: 'v0.9.19', readReceipt: (x) => ({ 'f.json': foot('v0.9.19', 5), 'q.json': quick('v0.9.19') })[x] }).gates[0].status, 'FAIL', 'a failing check still fails');
  assert.match(B.validateRubric({ pillars: [pillar], gates: [{ ...lean, receipts: [{ file: 'f.json', type: 'guess' }] }] }, () => true).join(), /unknown receipt type/);
});

test('L-412 (a): the committed rubric binds LEAN-06 and LEAN-10 to release receipts; LEAN-10 needs ≥ 5 installs', () => {
  const r = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/rubric.json'), 'utf8'));
  const g = (id) => r.gates.find((x) => x.id === id);
  assert.deepEqual(g('LEAN-06').receipts?.map((x) => [x.file, x.type]), [['docs/receipts/OB09-R2-quickstart.json', 'ob09-r2-quickstart']]);
  assert.deepEqual(g('LEAN-10').receipts?.map((x) => [x.file, x.type, x.minRuns]), [['docs/receipts/LEAN-10-footprint.json', 'lean10-footprint', 5]]);
});

test('L-412 (b): a decision makes one gate on one release stricter, names itself, never lowers or raises to PASS', () => {
  const g15 = { id: 'G15', claim: 'c', source: { kind: 'checks', checks: ['t.test.mjs'] } };
  const dec = (o) => ({ by: 'OB-L0', at: '2027-01-01', source: 'decision', text: 't', gate: 'G15', release: 'v0.9.19', status: 'FAIL', ref: 'L-394', ...o });
  const r = (d) => ({ version: 'v', profile: 'P', pillars: [pillar], gates: [], blockers: [], deferred: [], gGates: { label: 'l', note: 'n', gates: [g15], decisions: d } });
  const at = (d, tag = 'v0.9.19') => B.board(r(d), ev, same, { tag });
  const b = at([dec()]);
  assert.equal(b.gGates[0].status, 'FAIL', 'computed PASS, decision FAIL');
  assert.match(b.gGates[0].why, /^FAIL by decision \(OB-L0 2027-01-01, L-394\)/);
  assert.deepEqual(b.decisionsApplied, [{ gate: 'G15', release: 'v0.9.19', status: 'FAIL', by: 'OB-L0', at: '2027-01-01', ref: 'L-394', computed: 'PASS' }]);
  assert.equal(at([dec()], 'v0.9.20').gGates[0].status, 'PASS', 'another release: not applied');
  assert.deepEqual(at([dec()], 'v0.9.20').decisionsApplied, []);
  assert.equal(at([dec({ status: 'NOT_RUN' })]).gGates[0].status, 'NOT_RUN');
  const failing = { ...ev, files: { 't.test.mjs': { sha: 'h1', exit: 1, tests: [{ name: 'a', status: 'fail' }] } } };
  assert.equal(B.board(r([dec({ status: 'NOT_RUN' })]), failing, same, { tag: 'v0.9.19' }).gGates[0].status, 'FAIL', 'a decision never lowers FAIL');
  assert.equal(at([{ by: 'OB-L0', at: '2027-01-01', source: 'decision', text: 'text only' }]).gGates[0].status, 'PASS', 'a text decision sets no status');
  const md = B.render(r([dec()]), b, {});
  assert.match(md, /Decisions applied: G15 FAIL on v0\.9\.19 \(OB-L0 2027-01-01, L-394; computed PASS\)/);
});

test('L-412 (b): a decision that sets PASS, or lacks gate / release / status / ref, makes the rubric invalid', () => {
  const base = { pillars: [pillar], gates: [], gGates: { label: 'l', note: 'n', gates: [{ id: 'G15', claim: 'c', source: { kind: 'checks', checks: ['t.test.mjs'] } }] } };
  const v = (d) => B.validateRubric({ ...base, gGates: { ...base.gGates, decisions: [{ by: 'OB-L0', at: '2027-01-01', source: 'decision', text: 't', ...d }] } }, () => true).join(' | ');
  assert.match(v({ gate: 'G15', release: 'v0.9.19', status: 'PASS', ref: 'x' }), /a decision can only make a gate stricter \(FAIL or NOT_RUN\), never PASS/);
  assert.match(v({ gate: 'G15', release: 'v0.9.19', status: 'FAIL' }), /needs gate, release, status and ref/);
  assert.match(v({ gate: 'G99', release: 'v0.9.19', status: 'FAIL', ref: 'x' }), /decision names unknown gate G99/);
  assert.match(v({ gate: 'G15', release: '0.9.19', status: 'FAIL', ref: 'x' }), /decision release must be vX\.Y\.Z/);
  assert.equal(v({ gate: 'G15', release: 'v0.9.19', status: 'FAIL', ref: 'L-394' }), '');
  assert.equal(v({}), '', 'a text-only decision stays valid');
});

test('L-412 (b): the committed G15 decision on v0.9.19 carries gate, release, status FAIL and ref L-394', () => {
  const r = JSON.parse(readFileSync(path.join(ROOT, 'docs/backend-maturity/rubric.json'), 'utf8'));
  const d = r.gGates.decisions.find((x) => x.gate === 'G15' && x.release === 'v0.9.19');
  assert.deepEqual(d && [d.status, d.ref], ['FAIL', 'L-394']);
  assert.deepEqual(B.validateRubric(r), []);
});
