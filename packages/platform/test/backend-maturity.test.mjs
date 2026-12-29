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
