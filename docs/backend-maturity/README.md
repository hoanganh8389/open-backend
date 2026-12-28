<!-- [2026-12-27 11:08 PM Johnny Chu - Chu Hoàng Anh] OB-L0-01 -->
# Open Backend — Lean maturity

How far the core is from a lean, self-hosted backend that a developer can use directly (Lean Mode first, owner direction 2026-12-27). The board is generated; nothing in it is typed by hand.

| File | What |
|---|---|
| [rubric.json](rubric.json) | 16 pillars OB01–OB16 (draft weights, sum 100), Lean requirements per pillar, gates LEAN-01…10, M2A release gates FR01–10, work packages LF-00…12, blockers, deferred list |
| [evidence.json](evidence.json) | real test runs: commit, Node version, per test file its hash, exit code and TAP results |
| [SCOREBOARD.md](SCOREBOARD.md) · [SCOREBOARD.json](SCOREBOARD.json) | generated board |

```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node tools/backend-maturity.mjs --run   # run the checks, write evidence + board
node tools/backend-maturity.mjs --write                                        # regenerate the board from stored evidence
node tools/backend-maturity.mjs --check                                        # rubric valid, board up to date
```

## Rules

- **Levels C0–C5 are product levels**, not the Silk maturity levels M1–M5. Stages M0–M5 are product stages.
- **C1** mapped (sources, lane, Lean requirements). **C2** every declared check passes on current evidence and every M2/M3 Lean requirement has code. A pillar whose tests pass but whose Lean feature is missing stays C1. **C3–C5** need evidence from an app outside the core, an operated release, or reuse receipts; the tool cannot grant them yet.
- Skipped, not run or stale evidence (test file changed after the run) never counts as PASS. The evidence rule is `checkResult` of `tools/trust-scoreboard.mjs`, not a second copy.
- Score = sum of weight × level / 5. The functional estimate column is an analyst estimate from reading code; it is shown apart and never enters the score.
- Stage M1 closes only when every pillar is mapped and has an owner. Owner assigned a lane per pillar on 2026-12-28 (OB01–OB07 and OB10–OB14 T, OB08–OB09 I, OB15–OB16 R; OB10–OB14 moved to T the same day <!-- [2026-12-28 10:01 AM Johnny Chu - Chu Hoàng Anh] CER-W0 -->) <!-- [2026-12-28 09:25 AM Johnny Chu - Chu Hoàng Anh] CER-W0 -->.
- Deferred items (managed cloud, HA, marketplace…) are outside the Lean roadmap, not counted as pass or N/A.
- M2A gates pass only on journey evidence (pinned artifact, real PostgreSQL, external consumer); until then they are NOT_RUN and readiness is 0. <!-- [2026-12-28 09:03 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 -->
- LF routing lanes are proposals; the owner assigns DRIs and work is claimed in `docs/phases/CLAIMS.md` before code.
- Evidence is local while open-silk CI is down (blocker OB-B2).
