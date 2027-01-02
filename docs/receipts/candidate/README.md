<!-- [2027-01-01 11:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 P0 v0.9.19 — candidate receipts of the published v0.9.19 (commit 23dff22d), first runs recorded as they came out -->
# Candidate receipts — v0.9.19 (`23dff22d3b8e`)

| File | Gate | Run | Status |
|---|---|---|---|
| `23dff22d3b8e.json` | G19 candidate-suite@1 | run 1 (first run) | **FAIL**: 3354 tests, 9 fail, 48 skip; local gate FAIL chặn 1 (which check blocked is not kept, L-416). CPU load median 84 %. |
| `23dff22d3b8e.review.draft-run1.json` | G22 candidate-review@1 | run 1 | **DRAFT, setup missing**: trust and t09 not measured (OPENSILK_CAKE_DIR, OPENSILK_KETOAN_DIR, TEST_PG_CONTAINER not set). Its uar pass did not read the apps and does not count. |
| `23dff22d3b8e.review.draft.json` | G22 candidate-review@1 | run 2 (first measured) | **DRAFT, no reviewer**: trust fail (blocker T01.public-api), uar fail (be-mat, L-417), t09 pass, app open-ketoan pass. CPU load median 100 %. |

Drafts never count for G22: lane R or the owner attests with `--reviewer`. FR07 (LEAN-10 footprint) receipts are `../LEAN-10-footprint.json` (attempt 4, 5 / 5 installs) and `../LEAN-10-footprint-0.9.19-attempt3.json` (first measured run, 4 / 5, L-418).
