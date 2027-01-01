// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 10:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 FR08 G22 — the review writer's record is read the same way by the board (reviewStatus)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReview, uarArea, appResult, parseApp, trustAreas, reviewPath } from '../../../tools/candidate-review.mjs';
import { reviewStatus } from '../../../tools/backend-maturity.mjs';

const C = 'a'.repeat(40);
const pass = { trust: { result: 'pass' }, uar: { result: 'pass' }, t09: { result: 'pass' }, silk: { result: 'pass' } }; // [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5a — silk is a required area

test('a full review by lane R is final and the board reads PASS', () => {
  const r = buildReview({ commit: C, reviewer: 'lane R', at: '2026-12-31', areas: pass, apps: [{ app: 'open-ketoan', result: 'pass' }] });
  assert.equal(r.final, true);
  assert.equal(reviewStatus(r.rec, C).status, 'PASS');
});

test('no reviewer ⇒ draft, and the board would not count it', () => {
  const r = buildReview({ commit: C, reviewer: 'OB-L4', at: '2026-12-31', areas: pass, apps: [] });
  assert.equal(r.final, false);
  assert.match(r.why.join(), /no reviewer/);
  assert.equal(reviewStatus(r.rec, C).status, 'NOT_RUN');
  assert.match(reviewPath('/r', C, false), /aaaaaaaaaaaa\.review\.draft\.json$/);
});

test('an area not measured or an app not run ⇒ draft; a failing or inconclusive app ⇒ final FAIL', () => {
  assert.equal(buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: { ...pass, t09: { result: 'not_run', why: 'w' } }, apps: [] }).final, false);
  assert.equal(buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: pass, apps: [{ app: 'k', result: 'not_run' }] }).final, false);
  for (const res of ['fail', 'inconclusive']) {
    const r = buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: pass, apps: [{ app: 'k', result: res }] });
    assert.equal(r.final, true);
    assert.equal(reviewStatus(r.rec, C).status, 'FAIL');
  }
  const f = buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: { ...pass, uar: { result: 'fail' } }, apps: [] });
  assert.equal(reviewStatus(f.rec, C).status, 'FAIL');
  assert.equal(reviewStatus(f.rec, 'b'.repeat(40)).status, 'NOT_RUN');
});

test('uar / app / --app parsing', () => {
  assert.equal(uarArea({ apiSurface: 0, beMat: 0 }).result, 'pass');
  assert.equal(uarArea({ apiSurface: 1, beMat: 0 }).result, 'fail');
  assert.equal(uarArea({ apiSurface: 0, beMat: 2 }).result, 'not_run');
  assert.deepEqual([0, 1, 3, 2, -1].map(appResult), ['pass', 'fail', 'inconclusive', 'not_run', 'not_run']);
  assert.deepEqual(parseApp('open-ketoan=../okt@origin/dev'), { app: 'open-ketoan', dir: '../okt', ref: 'origin/dev' });
  assert.deepEqual(parseApp('k=D:/x'), { app: 'k', dir: 'D:/x', ref: null });
  assert.equal(parseApp('bad'), null);
});

test('trust evidence of another commit or a dirty tree is not a measurement; T09 blockers are kept apart', () => {
  const rubric = { pillars: [{ id: 'T01', weight: 50 }, { id: 'T09', weight: 50 }], checks: [
    { id: 'T01.a', pillar: 'T01', scope: 'core', mandatory: true, weight: 1, evidence: { kind: 'tool', cmd: ['node', 'tools/t1.mjs'] } },
    { id: 'T09.b', pillar: 'T09', scope: 'core', mandatory: true, weight: 1, evidence: { kind: 'tool', cmd: ['node', 'tools/t9.mjs'] } }] };
  assert.equal(trustAreas(rubric, null, () => null, C).trust.result, 'not_run');
  assert.equal(trustAreas(rubric, { commit: 'b'.repeat(40) }, () => null, C).t09.result, 'not_run');
  assert.equal(trustAreas(rubric, { commit: C, dirty: true }, () => null, C).trust.result, 'not_run');
  const ev = { commit: C, dirty: false, at: '2026-12-31', files: {}, tools: { 'node tools/t1.mjs': { exit: 0 }, 'node tools/t9.mjs': { exit: 1 } } };
  const cur = () => null;
  const a = trustAreas(rubric, ev, cur, C);
  assert.equal(a.trust.result, 'pass', JSON.stringify(a));
  assert.equal(a.t09.result, 'fail');
  assert.match(a.t09.blockers[0], /^T09\.b /);
});
