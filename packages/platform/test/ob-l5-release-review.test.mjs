// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 10:48 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5b — the last local step before `gh release create` refuses a candidate without a passing
//   final candidate review of the release commit (trust · uar · t09 · silk). From the first version after v0.9.19 (v0.9.19 itself is published and not re-checked).
//   Before signing (--chua-ky) a missing review is a note with the command; a review that is there but wrong (other commit, FAIL, not a review) is an error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewProblem } from '../../../tools/kiem-ban-phat-hanh.mjs';

const C = 'a'.repeat(40);
const pass = { trust: { result: 'pass' }, uar: { result: 'pass' }, t09: { result: 'pass' }, silk: { result: 'pass' } };
const rec = (o = {}) => ({ schema: 'candidate-review@1', commit: C, reviewer: 'lane R', at: '2027-01-02', areas: pass, appsChecked: [], ...o });
const base = { version: '0.9.20', commit: C, rec: rec(), draft: false, beforeSigning: false };

test('KBP-R0: v0.9.19 and older are not gated (published before the gate) — the note says so, not a pass', () => {
  for (const version of ['0.9.19', '0.9.18', '0.9.19-rc.1']) {
    const r = reviewProblem({ ...base, version, rec: null });
    assert.equal(r.error, null, version);
    assert.match(r.note, /not gated/);
  }
});

test('KBP-R1: no review of the release commit ⇒ refused, with the command to write one', () => {
  const r = reviewProblem({ ...base, rec: null });
  assert.match(r.error, /no candidate review/);
  assert.match(r.error, /candidate-review\.mjs --commit a{40} --since v0\.9\.19/);
  assert.equal(reviewProblem({ ...base, version: '0.9.20-rc.1', rec: null }).error === null, false, 'a prerelease after 0.9.19 is gated too');
  // [2027-01-01 10:56 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5b — the rule is a version comparison against LAST_UNREVIEWED, not a tag string
  for (const v of ['0.9.20', '0.10.0', '1.0.0', 'v0.9.20']) assert.notEqual(reviewProblem({ ...base, version: v.replace(/^v/, ''), rec: null }).error, null, v);
  for (const v of ['0.9.9', '0.8.30']) assert.equal(reviewProblem({ ...base, version: v, rec: null }).error, null, v);
});

test('KBP-R2: a review of another commit ⇒ refused, also before signing', () => {
  for (const beforeSigning of [false, true]) {
    const r = reviewProblem({ ...base, beforeSigning, rec: rec({ commit: 'b'.repeat(40) }) });
    assert.match(r.error ?? '', /stale/, String(beforeSigning));
  }
});

test('KBP-R3: only a draft ⇒ refused (a draft is not a review)', () => {
  assert.match(reviewProblem({ ...base, rec: null, draft: true }).error, /draft/);
});

test('KBP-R4: an area fails (silk included) or the silk area is missing ⇒ refused, also before signing', () => {
  for (const beforeSigning of [false, true]) {
    const f = reviewProblem({ ...base, beforeSigning, rec: rec({ areas: { ...pass, silk: { result: 'fail' } } }) });
    assert.match(f.error ?? '', /FAIL.*silk/, String(beforeSigning));
    const { silk, ...noSilk } = pass; void silk;
    assert.match(reviewProblem({ ...base, beforeSigning, rec: rec({ areas: noSilk }) }).error ?? '', /silk/);
  }
});

test('KBP-R5: a final review that passes ⇒ no error', () => {
  const r = reviewProblem(base);
  assert.equal(r.error, null);
  assert.match(r.note, /PASS/);
});

test('KBP-R6: before signing, a missing review is a note with the command (not an error, not a pass)', () => {
  const r = reviewProblem({ ...base, rec: null, beforeSigning: true });
  assert.equal(r.error, null);
  assert.match(r.note, /CHƯA CÓ/);
  assert.match(r.note, /candidate-review\.mjs/);
});
