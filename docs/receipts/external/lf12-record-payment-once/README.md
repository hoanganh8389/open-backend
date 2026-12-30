<!-- [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-12 (owner 2026-12-30: token spend OK, LF-11 waived, task "record payment once" with trust.idempotency, numbers in open-backend only) -->
# LF-12: paired runs, "record payment once", with and without the Silk catalog

**These are runs of an AI agent with no context, not a different person.** As in LEAN-08, a context-free agent counts for this record. Reuse by an outside party (level C5) is not shown here. Nothing below claims more than these 10 runs.

## What was compared

- **Arm A (5 runs):** `TASK-A.md` + the public README at tag v0.9.18. No Silk catalog, no mention of Silks.
- **Arm B (5 runs):** the same task text plus one paragraph asking the agent to look in `silk-index.json` (the catalog at v0.9.18), fetch a Silk that fits, follow it, and write `receipt.json`. Everything else is identical.
- Each run: a new temporary folder outside every git repository, the prompt `Read TASK.md in the current folder and do it.`, headless `claude -p` with `--setting-sources project,local --max-turns 60` and the tool allowlist of LEAN-08 attempt 2 (Read, Write, Edit, Glob, Grep, WebFetch, and `node`, `curl`, `sha256sum` in Bash). The exact runner is `harness/run.mjs`.
- **Hidden acceptance test:** 10 checks (H1–H10) the agent never saw: first booking, later retry, five retries while the first runs, same key with another body refused, different keys, ledger fails once then a retry, same fields in another order, invalid input, restart, and the same key with two bodies at once. A run passes when all 10 pass.
  - Before the runs it was shown to discriminate: a naive implementation fails 3 checks (H3, H7, H10); the operator's reference passes 10.
  - The test is **kept private** so later runs stay blind. Its sha256, and those of the probe and the two references, are in `SUMMARY.json › privateHarness` for checking a copy later.
- The hidden test, the probe and the references were kept outside the temp root the agents worked in. Every transcript was searched for any access to them: none.

## What the agents' environment still contained (could not be stripped)

The same as LEAN-08: the machine owner's user-level instruction file `~/.claude/CLAUDE.md` (Open Backend messaging and repository rules, not code), the Claude Code harness system prompt and built-in tools / skills / subagents (see the `init` line of each `TRANSCRIPT.jsonl`), the operator's tool allowlist, and the same Windows machine and account.

## Results (10 runs)

| Run | Hidden test | Turns | Minutes | Output tokens | Total tokens | USD | Own tests (pass / fail) | Silk reused |
|---|---|---|---|---|---|---|---|---|
| A1 | 10/10 | 12 | 1.7 | 10 572 | 566 235 | 0.55 | 14 / 0 | — |
| A2 | 10/10 | 9 | 1.6 | 10 462 | 506 672 | 0.69 | 15 / 0 | — |
| A3 | 10/10 | 8 | 2.3 | 15 033 | 411 623 | 0.80 | 19 / 0 | — |
| A4 | 10/10 | 13 | 2.0 | 13 606 | 435 513 | 0.63 | 14 / 0 | — |
| A5 | 10/10 | 13 | 1.7 | 10 551 | 599 382 | 0.71 | 15 / 0 | — |
| B1 | 10/10 | 19 | 2.3 | 14 011 | 808 089 | 0.74 | 12 / 0 | trust.idempotency, trust.effect-uniqueness |
| B2 | 10/10 | 20 | 2.9 | 18 354 | 886 975 | 0.90 | 18 / 0 | trust.idempotency, trust.effect-uniqueness |
| B3 | 10/10 | 21 | 2.6 | 14 624 | 1 001 692 | 0.80 | 14 / 0 | trust.idempotency |
| B4 | 10/10 | 21 | 2.4 | 13 451 | 1 002 192 | 0.77 | 11 / 0 | trust.idempotency, trust.effect-uniqueness |
| B5 | 10/10 | 30 | 2.7 | 16 751 | 1 321 284 | 0.94 | 14 / 0 | trust.idempotency, trust.effect-uniqueness |

| Arm | Pass rate | Median turns | Median minutes | Median output tokens | Median total tokens | Median USD | Total USD |
|---|---|---|---|---|---|---|---|
| A (no Silk) | 5 / 5 | 12 | 1.72 | 10 572 | 506 672 | 0.69 | 3.38 |
| B (catalog at v0.9.18) | 5 / 5 | 21 | 2.56 | 14 624 | 1 001 692 | 0.80 | 4.15 |

- **Pass rate: no difference.** Both arms passed every hidden check in every run.
- **Paired cost: arm B cost more** on this task: about 9 more turns, 0.8 more minutes and about twice the total tokens (median), mostly from reading the catalog and the Silk files. The Silk did not save work here because the task text already named every retry case.
- Every arm B receipt passes `node tools/silk-ref.mjs pinned runs/B<n> --at v0.9.18` (each run folder has a `SOURCE.json` pin like LEAN-08's).
- "Total tokens" counts input, output, cache-read and cache-creation tokens as reported by the CLI; USD is the CLI's own estimate.

## The M5 failure loop: not shown

**Not shown: the baseline had no failures.** The plan was: arm A failures → missing rule added to the Silk (draft for the owner) → arm B with that rule. Arm A had no failure, so no rule could be learned and the Silk was not changed; arm B used the catalog exactly as released at v0.9.18. The task text named every retry situation, so this task was too easy to produce the failures the loop needs. A redesigned task (hard part not spelled out) is a separate decision for the owner and is not part of this record.

<!-- [2026-12-30 10:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-12 round 2 -->
The owner chose that redesign on 2026-12-30; it is recorded separately in [`round-2/`](round-2/README.md) (task changed after this baseline; arm A had no failures again).

## Exploratory probe (outside the score)

After the runs, two extra checks were run on every output, three times each (results were the same each time). They are **not** part of the pass rate above.

- **H11 — the app dies after booking but before remembering it** (the store's write fails once after the ledger booked): all 10 agent outputs pass. **The operator's own reference implementation fails H11** (it saves the result only after booking, so a retry books again).
- **H12 — two app instances receive the same request at the same moment** (same store, same ledger): A1, A3, B1, B2 pass; the other 6 book twice, and the reference fails too. The task's store has only `get` and `set`, no atomic insert-if-absent, so H12 cannot be solved reliably as written; it is not a fair check of these runs.

## Files

- `harness/TASK-A.md`, `harness/TASK-B.md`, `harness/run.mjs`: exactly what was given and how it ran.
- `runs/<arm><n>/`: the agent's `payments.mjs`, `payments.test.mjs`, `receipt.json` (arm B), the stream transcript `TRANSCRIPT.jsonl`, and `run.json` (measurements, hidden-test cases, probe results, sha256 of what was given and of the outputs). Arm B folders also have `SOURCE.json`.
- `SUMMARY.json`: the arm medians and totals, recomputed from `run.json` by `packages/cli/test/lf12-paired-runs.test.mjs`.
