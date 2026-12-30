<!-- [2026-12-30 10:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-12 round 2 (owner 2026-12-30, option b) -->
# LF-12 round 2: "record payment once" on two servers (task changed after the first baseline)

**The task was changed after the first baseline.** Round 1 (the folder above) had no failures in either arm, so the owner chose option (b) on 2026-12-30 (owner / 2026-12-30 / source=decision): redesign the task so the hard part is not spelled out, keep H11, run arm A, and draft a Silk rule only if arm A fails.

**These are runs of an AI agent with no context, not a different person.** Nothing below claims more than these 5 runs.

## What changed

- `harness/TASK-A.md`: the app runs on two servers (two `createPayments` sharing one store and one ledger); the store also offers an atomic `setIfAbsent(key, value)` and `delete(key)`. The text does not say how to use them.
- **Hidden test: 12 checks.** H1–H10 as in round 1, plus H11 (a server dies after the booking, before it saved the result: a retry books nothing new) and H12 (the two servers get the same request at once: one booking, one paymentId). H12 is now fair because the store has an atomic insert; in round 1 both were only an exploratory probe.
- **Frozen before the first run** and kept private; sha256 in `SUMMARY.json › privateHarness`. The operator's new reference passes 12/12 (3 repeats); the round-1 reference fails H11 and H12.
- Same runner and environment as round 1 (`harness/run.mjs`: fresh temp folder, headless `claude -p`, same tool allowlist, the v0.9.18 README). The 5 runs ran in parallel. No transcript touches the private harness.

## Results (arm A, no Silk)

| Run | Hidden test | Turns | Minutes | Output tokens | Total tokens | USD | Own tests (pass / fail) |
|---|---|---|---|---|---|---|---|
| A1 | 12/12 | 12 | 2.9 | 18 833 | 766 503 | 0.97 | 13 / 0 |
| A2 | 12/12 | 10 | 1.8 | 10 969 | 478 269 | 0.56 | 11 / 0 |
| A3 | 12/12 | 7 | 2.4 | 15 022 | 372 752 | 0.63 | 16 / 0 |
| A4 | 12/12 | 10 | 1.9 | 12 608 | 440 990 | 0.74 | 14 / 0 |
| A5 | 12/12 | 12 | 2.1 | 13 283 | 675 767 | 0.80 | 13 / 0 |

Median: 10 turns, 2.05 minutes, 478 269 total tokens, USD 0.7374. Total USD 3.7068.

- **Arm A had no failures again**: 5 / 5 pass all 12 checks. Every output claims the key with `setIfAbsent` before booking and keeps the claim when a failure comes after the booking.
- **Arm B was not run and no Silk rule was drafted**: with no failure there is no rule to learn. The M5 failure loop is still **not shown**.
- With an atomic insert in the store's API, the safe design is easy to find; a harder variant would be another owner decision and is not part of this record.

## Files

- `harness/TASK-A.md`, `harness/run.mjs`: what was given and how it ran.
- `runs/A<n>/`: `payments.mjs`, `payments.test.mjs`, `TASK.md`, `TRANSCRIPT.jsonl`, `run.json` (measurements, hidden-test cases, sha256 of inputs and outputs).
- `SUMMARY.json`: decision, frozen hashes, arm A medians and totals (recomputed by the test).
