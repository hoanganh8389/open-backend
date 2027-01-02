// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-02 10:59 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-414 (OB-L0 giao) — the j4 RTO rerun on the old seed (2027-01-02) wrote its "before" / "after" markers
//   through the probe's `check` op, but the notes list answered 500 and the marker write never landed; the probe still answered ok: true, so the run
//   recorded beforeKept: false / afterLost: true ("afterLost" only because nothing was written). A strict check (`strict: true`, used by ob15-measure)
//   must fail, naming the step, when the marker write, the list or readiness does not succeed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const C = await import('./fixtures/check-strict.mjs');

test('L-414: a strict check names every step that did not succeed', () => {
  const good = { ownerLogin: 200, write: 201, list: 200, ready: true };
  assert.deepEqual(C.strictCheckProblems(good, { op: 'check', write: 'x' }), []);
  assert.deepEqual(C.strictCheckProblems({ ...good, write: undefined }, { op: 'check' }), [], 'no marker asked ⇒ no write needed');
  const j4 = { ownerLogin: 200, list: 500, listCode: 'INTERNAL_ERROR', ready: false };
  const p = C.strictCheckProblems(j4, { op: 'check', write: 'ob15-1-0 before' });
  assert.ok(p.some((x) => /marker write.*not done/.test(x)), p.join('; '));
  assert.ok(p.some((x) => /list.*500.*INTERNAL_ERROR/.test(x)), p.join('; '));
  assert.ok(p.some((x) => /not ready/.test(x)), p.join('; '));
  assert.ok(C.strictCheckProblems({ ...good, write: 409 }, { op: 'check', write: 'x' }).some((x) => /marker write.*409/.test(x)));
  assert.ok(C.strictCheckProblems({ ...good, ownerLogin: 401 }, { op: 'check' }).some((x) => /owner login.*401/.test(x)));
});

test('L-414: the probe fails a strict check, and ob15-measure asks for strict checks', () => {
  const probe = readFileSync(new URL('./fixtures/lean05-probe.mjs', import.meta.url), 'utf8');
  assert.match(probe, /strictCheckProblems\(/, 'the probe applies the strict check');
  const m = readFileSync(new URL('./ob15-measure.mjs', import.meta.url), 'utf8');
  for (const w of ['`${tag} before`', '`${tag} after`']) assert.ok(m.includes(`{ op: 'check', write: ${w}, strict: true }`), `marker ${w} is a strict check`);
  assert.ok(m.includes("step(tgt, { op: 'check', strict: true }, ROLE)"), 'the restored check is strict');
});
