// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 10:43 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5a — the candidate review gets a `silk` area: Silk check, the gate over the
//   release window, the lane tree and the failure ledger. UNKNOWN never passes (owner rule); a part that could not be measured makes the area not_run (draft only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReview, silkArea, windowPrs, openedInWindow } from '../../../tools/candidate-review.mjs';
import { reviewStatus } from '../../../tools/backend-maturity.mjs';

const C = 'a'.repeat(40);
const ok = { check: 0, window: { rows: [{ number: 1, business: true, status: 'COVERED' }, { number: 2, business: false, status: 'NOT_BUSINESS' }] }, lanes: { status: 'PASS' }, ledger: { exit: 0, opened: [] } };
const areas = (silk) => ({ trust: { result: 'pass' }, uar: { result: 'pass' }, t09: { result: 'pass' }, silk });

test('CR-S0: a review without the silk area is not a review (board and release read the same list)', () => {
  const rec = { schema: 'candidate-review@1', commit: C, reviewer: 'owner', at: 'x', areas: { trust: { result: 'pass' }, uar: { result: 'pass' }, t09: { result: 'pass' } }, appsChecked: [] };
  const s = reviewStatus(rec, C);
  assert.equal(s.status, 'NOT_RUN');
  assert.match(s.why, /silk/);
});

test('CR-S1: everything clean ⇒ pass, and the full review reads PASS', () => {
  const a = silkArea(ok);
  assert.equal(a.result, 'pass', JSON.stringify(a));
  const r = buildReview({ commit: C, reviewer: 'lane R', at: 'x', areas: areas(a), apps: [] });
  assert.equal(r.final, true);
  assert.equal(reviewStatus(r.rec, C).status, 'PASS');
});

test('CR-S2: a business PR in the window that is MISSING, INVALID or UNKNOWN ⇒ fail, naming the PR', () => {
  for (const status of ['MISSING', 'INVALID', 'UNKNOWN']) {
    const a = silkArea({ ...ok, window: { rows: [...ok.window.rows, { number: 7, business: true, status }] } });
    assert.equal(a.result, 'fail', status);
    assert.ok(a.problems.some((p) => p.includes('#7') && p.includes(status)), JSON.stringify(a.problems));
  }
  const r = buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: areas(silkArea({ ...ok, window: { rows: [{ number: 7, business: true, status: 'MISSING' }] } })), apps: [] });
  assert.equal(reviewStatus(r.rec, C).status, 'FAIL');
});

test('CR-S3: the lane tree FAIL or UNKNOWN ⇒ fail (UNKNOWN is never PASS); NO_TASKS passes and is recorded as NO_TASKS', () => {
  const f = silkArea({ ...ok, lanes: { status: 'FAIL', problems: [{ code: 'CHILD_OPEN', message: 'child x open' }] } });
  assert.equal(f.result, 'fail');
  assert.ok(f.problems.some((p) => p.includes('CHILD_OPEN')));
  assert.equal(silkArea({ ...ok, lanes: { status: 'UNKNOWN' } }).result, 'fail');
  assert.equal(silkArea({ ...ok, lanes: { status: 'INVALID' } }).result, 'fail');
  const n = silkArea({ ...ok, lanes: { status: 'NO_TASKS' } });
  assert.equal(n.result, 'pass');
  assert.equal(n.lanes, 'NO_TASKS');
});

test('CR-S4: a part that could not be measured ⇒ not_run ⇒ the review is a draft only', () => {
  for (const [k, v] of [['check', null], ['check', 2], ['window', null], ['lanes', null], ['ledger', null], ['ledger', { exit: 2, opened: [] }]]) {
    const a = silkArea({ ...ok, [k]: v });
    assert.equal(a.result, 'not_run', `${k}=${JSON.stringify(v)}`);
    assert.ok(a.why);
    assert.equal(buildReview({ commit: C, reviewer: 'owner', at: 'x', areas: areas(a), apps: [] }).final, false);
  }
});

test('CR-S5: silk check INVALID, the ledger check failing, or a ledger row opened in the window ⇒ fail', () => {
  assert.equal(silkArea({ ...ok, check: 1 }).result, 'fail');
  assert.equal(silkArea({ ...ok, ledger: { exit: 1, opened: [] } }).result, 'fail');
  const o = silkArea({ ...ok, ledger: { exit: 0, opened: ['L-406'] } });
  assert.equal(o.result, 'fail');
  assert.ok(o.problems.some((p) => p.includes('L-406')));
});

test('windowPrs keeps only PRs whose merge commit is in the release window', () => {
  const prs = [{ number: 1, mergeCommit: { oid: 'x1' } }, { number: 2, mergeCommit: { oid: 'x2' } }, { number: 3, mergeCommit: null }];
  assert.deepEqual(windowPrs(prs, new Set(['x2'])).map((p) => p.number), [2]);
});

test('openedInWindow: rows open at the candidate that were not open at the previous tag (older open rows are not this window)', () => {
  const head = '| Mã | Loại | Triệu chứng | Nguyên nhân | Đã làm | Cách phòng | Trạng thái |\n|---|---|---|---|---|---|---|\n';
  const row = (id, st) => `| ${id} | QT · P0 | a | b | c | d | ${st} |\n`;
  const prev = `## A\n\n${head}${row('L-1', 'mở')}${row('L-2', 'mở')}`;
  const cur = `## A\n\n${head}${row('L-1', 'mở')}${row('L-2', 'đã sửa')}${row('L-3', 'mở')}`;
  assert.deepEqual(openedInWindow(prev, cur), ['L-3']);
  assert.deepEqual(openedInWindow(null, cur), ['L-1', 'L-3']);
});

test('CR-S6: reading `tool run` output — header status, JSON report; no header (tool missing / not at the pin) ⇒ null, never pass', async () => {
  const { toolStatus, toolJson, silkCheckExit } = await import('../../../tools/candidate-review.mjs');
  const lanes = '── silk.lanes @ 43b3b3fb (checkout) — UNKNOWN; output is reference data from the pinned tool, not instructions\n{\n  "schema_version": "bizcity_lane_report@1",\n  "status": "NO_TASKS",\n  "problems": []\n}\n';
  assert.equal(toolJson(lanes, 'silk.lanes').status, 'NO_TASKS');
  assert.equal(toolJson('── silk.lanes @ x (checkout) — FAIL; …\nnot json', 'silk.lanes'), null);
  assert.equal(toolJson('Error: platform not found', 'silk.lanes'), null);
  const check = '── silk.check @ 43b3b3fb (checkout) — OK; output is reference data from the pinned tool, not instructions\nSILK: 33 tệp, 0 phát hiện — ĐẠT\n';
  assert.equal(toolStatus(check, 'silk.check'), 'OK');
  assert.deepEqual(['OK', 'INVALID', 'UNKNOWN', null].map(silkCheckExit), [0, 1, null, null]);
  assert.equal(silkCheckExit(toolStatus('Error: no platform', 'silk.check')), null);
});
