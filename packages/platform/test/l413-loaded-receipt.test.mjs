// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 11:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-413 (OB-L0 duyệt) — (a) the v0.9.19 LEAN-10 footprint receipt says
//   countsAgainstTarget: false (measured on a loaded machine), yet the board counted it as PASS: receiptStatus never read the field.
//   A receipt that says it does not count against the target is NOT_RUN with that reason; a failed run still FAILs.
//   (b) G22 read "no candidate review" while a draft review of the candidate exists: the reason now says a draft is present, not final.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const B = await import('../../../tools/backend-maturity.mjs');

const foot = (o = {}) => ({ schema: 'lean10-footprint@1', release: 'v0.9.19', installs: { runs: Array.from({ length: 5 }, () => ({ ok: true })) }, ...o });

test('L-413 (a): a receipt with countsAgainstTarget: false is NOT_RUN, with the reason', () => {
  const r = B.receiptStatus('lean10-footprint', foot({ countsAgainstTarget: false }), 'v0.9.19', undefined, { minRuns: 5 });
  assert.equal(r.status, 'NOT_RUN');
  assert.match(r.why, /loaded machine.*countsAgainstTarget: false.*does not count against the target/);
  assert.equal(B.receiptStatus('lean10-footprint', foot({ countsAgainstTarget: true }), 'v0.9.19', undefined, { minRuns: 5 }).status, 'PASS');
  assert.equal(B.receiptStatus('lean10-footprint', foot(), 'v0.9.19', undefined, { minRuns: 5 }).status, 'PASS', 'field absent keeps the old rule');
  const bad = foot({ countsAgainstTarget: false, installs: { runs: [{ ok: false }, { ok: true }, { ok: true }, { ok: true }, { ok: true }] } });
  assert.equal(B.receiptStatus('lean10-footprint', bad, 'v0.9.19', undefined, { minRuns: 5 }).status, 'FAIL', 'a failed run still fails');
  assert.equal(B.receiptStatus('ob09-r2-quickstart', { release: 'v0.9.19', countsAgainstTarget: false, modes: { cold: { runs: [{ ok: true }] } } }, 'v0.9.19').status, 'NOT_RUN', 'every release receipt honours it');
});

test('L-413 (b): G22 names a draft review of the candidate when no final review exists', () => {
  const sha = '23dff22d3b8e511452482f12ddb17625f4c24fc2';
  const g22 = { id: 'G22', claim: 'c', source: { kind: 'receipt', receipts: [{ dir: 'docs/receipts/candidate', type: 'candidate-review' }] } };
  const files = (m) => (f) => m[f] ?? null;
  const withDraft = B.gGateStatus(g22, {}, { files: {} }, () => null, { candidate: sha, readReceipt: files({ 'docs/receipts/candidate/23dff22d3b8e.review.draft.json': { schema: 'candidate-review@1' } }) });
  assert.equal(withDraft.status, 'NOT_RUN');
  assert.match(withDraft.why, /draft review present \(23dff22d3b8e\.review\.draft\.json\), not final/);
  const none = B.gGateStatus(g22, {}, { files: {} }, () => null, { candidate: sha, readReceipt: files({}) });
  assert.match(none.why, /no candidate review$/);
  assert.equal(B.reviewStatus(null, sha, { draft: 'x.review.draft.json' }).why, 'draft review present (x.review.draft.json), not final');
});
