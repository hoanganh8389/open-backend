# L-391 — node.exe crashes with 0xC0000409 under the gate: A/B results and the gate's Node

<!-- [2027-01-02 12:36 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — A/B 2 (OB-L0 2027-01-01) and the rule that the gate runs on Node v24.24.0 (OB-L0 2027-01-02) -->

**Symptom.** In `kiem-web-shell-test` (the pre-merge gate), a `packages/web-shell/test/*.test.mjs` file kills its own node process with exitCode **3221226505 = 0xC0000409**. No test case fails first and stderr is empty. The file that dies differs on every crash, and the same file passes when run alone. Log row: [LOI-DA-GAP L-391](../LOI-DA-GAP.md).

## A/B 2 (OB-L4, 2027-01-01 → 02, machine held for this job alone)

- **Tree:** main `bf37ea1c`, one clean build (7 dists).
- **Command:** the same as `tools/kiem-web-shell-test.mjs`: `<node> --test --test-reporter=tap packages/web-shell/test/*.test.mjs`, run from the repo root with `TEST_DATABASE_URL` pointing at the shared test Postgres. There are 673 tests.
- **Nodes, alternated A / B:**
  - A = the machine's v24.15.0 (`C:\Program Files\nodejs`);
  - B = portable v24.24.0 from nodejs.org, SHA256 matching `SHASUMS256.txt`, called by full path.
- **Load:** the CPU column is the median of 15 s samples taken during each run. No other heavy job was running, yet the test itself keeps CPU near 100 %.

| Run | Node | s | Status | pass / fail | Crashed file (exitCode) | CPU % |
|---|---|---|---|---|---|---|
| 1 | v24.15.0 | 49.7 | 1 | 670 / 1 | viec-cua-toi (3221226505) | 99 |
| 2 | v24.24.0 | 48.7 | 0 | 673 / 0 | — | 100 |
| 3 | v24.15.0 | 51.0 | 1 | 669 / 1 | ui-trang-thai (3221226505) | 100 |
| 4 | v24.24.0 | 52.2 | 0 | 673 / 0 | — | 99 |
| 5 | v24.15.0 | 53.0 | 0 | 673 / 0 | — | 97 |
| 6 | v24.24.0 | 50.6 | 0 | 673 / 0 | — | 97 |
| 7 | v24.15.0 | 54.1 | 0 | 673 / 0 | — | 97 |
| 8 | v24.24.0 | 68.7 | 0 | 673 / 0 | — | 100 |
| 9 | v24.15.0 | 62.8 | 1 | 667 / 1 | app-mau (3221226505) | 100 |
| 10 | v24.24.0 | 49.0 | 0 | 673 / 0 | — | 85 |
| 11 | v24.15.0 | 53.3 | 0 | 673 / 0 | — | 100 |
| 12 | v24.24.0 | 48.4 | 0 | 673 / 0 | — | 100 |
| 13 | v24.15.0 | 52.7 | 0 | 673 / 0 | — | 97 |
| 14 | v24.24.0 | 48.3 | 0 | 673 / 0 | — | 100 |
| 15 | v24.15.0 | 53.0 | 1 | 656 / 3 | ban-soi-bom-loi, cai-dat, lenh-tim (all 3221226505) | no sample |
| 16 | v24.24.0 | 47.5 | 0 | 673 / 0 | — | 97 |
| 17 | v24.15.0 | 49.5 | 1 | 663 / 2 | authority-http, lenh-tim (both 3221226505) | 100 |
| 18 | v24.24.0 | 45.1 | 0 | 673 / 0 | — | 97 |
| 19 | v24.15.0 | 49.7 | 0 | 673 / 0 | — | 76 |
| 20 | v24.24.0 | 48.9 | 0 | 673 / 0 | — | 100 |

- **v24.15.0: 5 / 10 runs crashed** (9 crashed files, all 0xC0000409).
- **v24.24.0: 0 / 10.**
- In a crashed run, pass + fail is below 673 because the cases of a crashed file are not counted.
- The optional part (v24.15.0 with `--test-concurrency=1` × 10) was stopped before any run finished, because the evidence was already enough (OB-L0). No data from it.
- The pre-agreed rule (in a single measurement round, v24.24.0 = 0 and v24.15.0 ≥ 4) is met for the first time in this round.
- Raw data (outside the repo): `results.jsonl`, the TAP of every run, and `load.log`.

**All rounds combined** (the 2027-01-01 rounds in L-391, plus this round):

| Node | Runs | Crashed runs |
|---|---|---|
| v24.15.0 | 80 | 15 |
| v24.24.0 | 50 | 0 |
| v22.24.0 | 20 | 0 |

## Conclusion (OB-L0, 2027-01-02)

This is a runtime bug of **Node v24.15.0 on this Windows machine**, not a test bug and not a memory shortage (earlier rounds: 8.4 GB free, no memory spike at a crash). Capping parallelism is not the fix: an idle machine still crashes, and no timeout or threshold was changed.

## Rule: the gate runs on Node v24.24.0

- Every gate (`kiem:truoc-merge`, and the G19 / G22 runs when a lane runs them) uses the portable Node `D:\tools\node-v24.24.0-win-x64`. Put it first on PATH **for the gate process only**:
  ```sh
  PATH="/d/tools/node-v24.24.0-win-x64:$PATH" pnpm run kiem:truoc-merge
  ```
  That binary has the same SHA256 as the one measured above.
- Write down `node --version` (`v24.24.0`) in the gate note, the merge report, or the receipt.
- **Unchanged:** the machine's default Node (v24.15.0), the Node pin in the repo (`engines` / `.node-version` / images), and every gate, timeout and threshold. Changing the repo pin is the owner's decision.
- A gate whose node is not v24.24.0 is not valid for a merge from now on; run it again on v24.24.0.
