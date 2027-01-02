# PHASE-009 · 64 — One Silk & Failure Ledger release gate: audit and baseline (OB-L5)

<!-- [2027-01-01 05:58 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — audit + baseline before any code (owner brief 2027-01-01 "One Silk & Failure Ledger · close the accumulation gap across sub-agents · release-blocking gate", §2) -->

Status: **audit only, no code changed.** Every number below has its command, ref and denominator. UNKNOWN means the data to decide was not there; it never means PASS.
Origin of this lane's own work so far: **bootstrap / retrospective** (the lane ran before the mechanism it will build exists; none of it is counted as native).

## 0. Release state (checked 2027-01-01 17:10 +07, `gh release view`, `git rev-parse`)

| Item | Value |
|---|---|
| Tag `v0.9.19` | annotated `41e64172`, points at `23dff22d3b8e511452482f12ddb17625f4c24fc2`, committed 2027-01-01 04:59 +07 |
| GitHub Release v0.9.19 | pre-release, not draft, published 2027-01-01 10:03 UTC, 13 assets incl. `release-manifest.json.sig`; `release-manifest.json` sha256 `c69551247734e520…` |
| Latest | v0.9.18 (2026-12-30) |
| Platform pin in 0.9.19 (and in 0.9.18) | `hoanganh8389/bizcity-platform@70f8f376` (2026-12-20) |
| `main` after the tag | `a6fb3544` (10 PRs after the tag) |
| Candidate review (`tools/candidate-review.mjs`, G22) for 23dff22d | none in the tree (`docs/receipts/candidate/` absent at the tag and on main) |

Consequence (brief §1.3): v0.9.19 is public as a pre-release. Nothing here moves the tag, replaces an asset or promotes it. A corrective candidate needs a new number chosen with OB-R and approved by the owner (L-188: no `-rc`).

## 1. Baseline (same method for every repo)

Method: Silk = `docs/silk/*.silk.md` at the SHA; Trust = front matter `kind: trust`, else Business (platform `silk.mjs` KINDS). `check` / `index --check` = platform `tools/silk.mjs` at the **pin** `70f8f376` and at platform `main` `0a8e909`. Intake = files in `docs/silk/intake/` by schema. Gate = `shadow()` of platform `tools/lib/silk-gate.mjs` at the pin over PRs exported with `gh pr list --json number,title,body,author,headRefName,baseRefName,baseRefOid,headRefOid,mergeCommit` (no network inside the tool). Raw outputs: `$L5/` = the lane's scratch folder, listed in §6.

| Repo | SHA | Business / Trust Silk | `silk check` pin / main | index | Native intake receipts (start@1) | Gate sample (PRs) | Gate outcome | Core pin |
|---|---|---|---|---|---|---|---|---|
| open-backend | `a6fb3544b8` | 3 / 30 | 0 / 0 findings | fresh | 0 (2 scaffold) | 285 = the 0.9.19 window | see §1.1 | self |
| open-ketoan | `d07c537ef8` | 27 / 1 | **5 / 5 findings (INVALID)** | **stale** | 5 files | 68 merged since 12-30 | see §1.1 | 0.9.18 |
| open-kiot | `edeb45c68d` | 50 / 0 | **1 / 0 findings** (verdict depends on tool version) | **stale** | 222 (+46 scaffold, 21 evolve) | 80 merged since 12-28 | see §1.1 | 0.9.18 |
| open-cake | `9bdd6d3686` | 0 / 1 | 0 / 0 | fresh | 0 | 8 merged since 12-20 | MISSING 1 (#75) · COVERED 1 · NOT_BUSINESS 6 | 0.9.18 |

open-backend across the 0.9.19 window (`v0.9.18..v0.9.19`, first parent): **285 PRs** (235 merge commits + 50 squash), Silk **31 → 33** (+2 Business `cer.*`, Trust 30 → 30, no Trust Silk created or evolved), Failure Ledger rows **244 → 332** (+88; of the 90 rows added or touched: 79 đã sửa · 7 mở · 3 luật · 1 đường vòng; 1 of 90 names a `trust.*` Silk; no Silk file cites an `L-3xx` row). Ledger now: 334 rows, `kiem-loi-da-gap --check` ĐẠT, 11 "đã sửa" without a test (debt 11), maturity M3.

PR bodies with a `Silk:` line in the window: **31 / 285** (30 NO-OP, 1 REUSE); in **all 31** the line exists only in the PR body, never in the merge / squash commit.

### 1.1 Gate shadow per repo

Tool: platform `shadow()` at the pin `70f8f376`, unchanged. "Business" = the gate saw a business signal under the repo's profile.

| Repo | PRs (promotion skipped) | Business | COVERED by NO-OP only | COVERED by CREATE/EVOLVE/REUSE | MISSING | INVALID / UNKNOWN | Merged anyway |
|---|---|---|---|---|---|---|---|
| open-cake (since 12-20) | 8 (0) | 1 | 0 | 0 | 1 (#75) | 0 | 1 / 1 |
| open-ketoan (since 12-30) | 62 (6) | 17 | 11 | 2 (EVOLVE) | 4 (#3027, #3019 "người lập / người sửa cuối không tự duyệt chứng từ", #3006, #2965 NT-BH-150) | 0 | 4 / 4 |
| open-kiot #337, #340 | 2 | 1 | **2 (both COVERED)** | 0 | 0 | 0 | — |
| open-kiot (80 since 12-28) | 80 (0) | 64 | 4 | 33 | 6 (5 flagged "only touches a file a Silk cites", 1 non-business title) | 19 INVALID (top codes over all 80 PRs: INDEX_STALE 12, DECLARED_NOT_IN_DIFF 4) · 2 UNKNOWN (REUSE_UNRESOLVED) | 27 / 27 |
| open-backend (285, 0.9.19 window) | 285 (0) | 99 | 9 | 0 | 90 — the tool flags 67 as "only touches a file a Silk cites" and 19 as non-business titles (docs/chore…), 4 unflagged; none reviewed by a human, so all 90 stay MISSING here | 1 INVALID (DECISION_WITHOUT_ID, not business) | 90 / 90 |

Reading: a real owner decision recorded as `NO-OP` passes (kiot #337/#340 ⇒ COVERED); 11 of 17 ketoan business PRs pass only by NO-OP; every MISSING PR was merged (no blocking path, F3).

## 2. Failure modes — replay

| # | Failure mode (brief §2) | Verdict | Evidence |
|---|---|---|---|
| F1 | Managed instructions missing / overridden | **PROVEN** | `agents-block.mjs --repo <r>` at the pin: DRIFT (exit 1) in all 4 repos; at platform main: match (exit 0) in all 4 ⇒ every AGENTS block was written with unpinned tooling (template changed in `5eb604c` after the pin). The app starter in `bizcity-cli-0.9.19.tgz` ships no AGENTS.md, no PR template, no `docs/silk` (25 template files). |
| F2 | Stale tooling | **PROVEN** | pin `70f8f376` is 66 commits behind platform main, incl. G9/G10 (library reuse, intake always searches the library), `NOOP_TOUCHES_RULES`, `open-backend` repo alias (OBM-G4), `silk loop` / `failures` lookup (FL-07, FL-SILK). Same tree, different verdict: open-kiot `silk check` 1 finding at the pin, 0 at main. |
| F3 | Fail-open advisory hook | **PROVEN (by design at the time)** | open-ketoan `scripts/moi-truong-dev.mjs` `tomTatSilk`, open-cake `tools/hook-truoc-day.mjs` `silkSummary`: MISSING/INVALID/UNKNOWN ⇒ warn, tool missing ⇒ skip; never block (owner Q-SCG-2, 18/12). open-kiot: no hook. GitHub CI billing-locked ⇒ no mandatory path exists anywhere; open-cake #75 merged with gate MISSING, open-ketoan main carries 5 INVALID Silks. |
| F4 | Profile does not cover domain paths | **PROVEN** | open-cake #75: 250 files, 65 commits, +9124 (standalone sales, returns, quotes, customer matching, tax rounding) ⇒ only 9 business signals (default paths; no `docs/silk/gate.json`); #72 `fix(orders)` ⇒ NOT_BUSINESS. open-kiot #337/#340 (owner tax / voucher decisions in ADR-0013) ⇒ see §1.1. |
| F5 | Wrong cherry-pick / squash / nested merge | **PROVEN (squash, rolling)** / UNKNOWN (cherry-pick) | 50 of 285 window PRs are squash commits: `silk kpi` (`intake()`) counts only `Merge pull request` merges, so squash PRs fall to "outside PR" and their PR body is never read. Rolling / nested PRs on main (`#1387 → #1389 → #1388`, commits `f7d6ae4e`, `1f967ded`) put one PR's diff inside another; the gate's first-parent log keeps the signals but not the nested branch's own commit lines. |
| F6 | Gate only looks at the PR body | **PROVEN (inverse)** | the decision that the gate reads lives only in the mutable PR body (31/31 above); Git, the only durable record the tooling reads offline, has none ⇒ `silk kpi` and any later replay without `gh` see no decision. |
| F7 | Wrong NO-OP | **PROVEN (sample)** | open-kiot #337 / #340: two owner-approved business rules (tax 10 % from 2027-01-01, pre-tax base price; store voucher = discount, point voucher = payment) recorded in ADR-0013 with `Silk: NO-OP — retail.line-money cập nhật khi có mã`. By the rule at the time (Q-SCG-3) a technical NO-OP is a reminder, not INVALID; the decision is not lost (ADR) but not in any Silk and not linked for reuse. |
| F8 | Evidence without commit / hash | **PROVEN (sample)** | open-cake #75 "PASS vitest 357/357 … SKIP kiem-lint"; open-kiot #337 "selfcheck 70/70"; no receipt, commit or hash in either body. The Evidence Ledger exists (`ghi-bang-chung`) but no gate requires a receipt per PR. |
| F9 | Missing artifact per sub-agent | **PROVEN (schema)** | `bizcity_native_intake_start@1` keys: `task_id, ref, target_branch, base_sha, discovery, initial_decision, asset_decisions`. No parent / child / ancestry / owner / module field, no close report, no aggregation ⇒ a parent cannot be shown to miss a child. 289 kiot receipts: 0 with a parent. |
| F10 | Agent change / lost context | **PROVEN (sample)** | open-kiot #337 hands "KT-MOI-E-1, E-2" to open-ketoan as free text ("Chưa mở"); nothing machine-readable records the open child, so no later agent or gate can find it. |
| F11 | Failure not linked to a test | **PROVEN** | `kiem-loi-da-gap`: 11 / 261 "đã sửa" rows without a test (known debt). FL → Trust Silk: 1 / 90 new rows name a Trust Silk; 0 Trust Silk created or evolved in the window. |
| F12 | PR completion does not re-read existing Silk | **PROVEN (OB, cake)** / UNKNOWN (kiot, ketoan) | open-backend: 0 intake.start receipts for 285 PRs; open-cake: 0. open-kiot has 222 start receipts (discovery recorded) but no `intake report`, so "before code" is not verified ⇒ UNKNOWN, not native. |
| F13 | Release does not run the gate | **PROVEN** | `.github/workflows/release.yml`: test, trust-scoreboard `--gate`, pack, app migration, `gh release create` — no Silk / intake / FL step. `kiem:truoc-merge` (43 checks): none. `candidate-review@1` areas: trust, t09, uar, apps — no Silk area. No candidate review exists for `23dff22d`. Also (OB-L0, 2027-01-01): v0.9.19 shipped with README quick-start URLs still on v0.9.18 (L-394, fix #1398 by OB-L1) because `ob09-r2-quickstart-readme.test.mjs` is not in the merge gate (§2.1). |

### 2.1 Tests outside the merge gate (OB-L0 request 2027-01-01; report only, OB-L1 owns #1398 / L-394)

`pnpm run kiem:truoc-merge` (43 checks) runs test files only through two checkers: `kiem-web-shell-test` (`packages/web-shell/test/*.test.mjs`, 104 files) and `kiem-console-csdl` (2 files: `ob08-console`, `lf09-console-migrations`). Every other test file runs only in `pnpm test` (`test:chuoi`), which is not the merge gate and not run by CI (billing-locked):

| Folder | `*.test.mjs` files | In `kiem:truoc-merge` | In `pnpm test` |
|---|---|---|---|
| `packages/platform/test` | 356 | 0 (checkers only) | yes |
| `packages/server/test` | 87 | 2 | yes |
| `packages/cli/test` | 53 (incl. `ob09-r2-quickstart-readme.test.mjs`, red on main) | 0 | yes |
| `packages/testing/test` | 27 | 0 | yes |
| `packages/catalog/test` | 8 | 0 | yes |
| `examples/personal-assets/test`, `templates/*/test` | 18 | 0 | yes |
| `packages/web-shell/test/trinh-duyet/` | 6 (browser: dialog-host, document-kit, luoi-dong, so-anh, split-pane, vfer-tuong-tac) | **0** | **0** (not matched by any glob; no runner references the folder) |
| `docs/receipts/external/**`, `tools/fixtures/uif-ung-dung/**` | 27 | fixtures, not expected to run | — |

So 549 of 655 gate-eligible test files are outside the merge gate, and 6 run nowhere. A release gate that trusts "gate green" inherits this gap (F13).


<!-- [2027-01-01 10:00 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — OB-L0 2027-01-01 -->
**Lean scope (OB-L0 report, 2027-01-01).** `kiem-lean-code` scans only `packages/*/src`. All 73 `tools/*.mjs` files (the merge gate itself, the journey runner, the release check) pass lean with nothing scanned, and the report said "0 tệp đổi" instead of "not in scope". OB-L2 is fixing the wording (NOT_IN_SCOPE); widening the scope to `tools/` is an owner decision (BACKLOG SW-7). Not a PASS: release tooling is unmeasured by the lean gate.

**Old-name scope (#1407 gate, 2027-01-01).** <!-- [2027-01-01 10:11 PM Johnny Chu - Chu Hoàng Anh] ONE-SILK-AUDIT — phạm vi kiem-ten-cu --> `kiem-ten-cu` scans `packages/*/src`, package READMEs, `packages/cli/templates`, `templates/` and `examples/`, not the root `AGENTS.md` or `.github/`. The platform-managed block `bizcity:loi-truoc@1` has said "lõi **open-silk**", `open-silk/tools/…` and "OpenSilk Lint" in the root `AGENTS.md` since the rename, and nothing flagged it; it surfaced only when #1407 copied the same block into `templates/tarball-app/`. Fix at the source: bizcity-platform renames the display names and repo paths in `templates/loi-truoc/` (stable identifiers kept), then #1407 repins. Not a PASS for the root file: it stays unmeasured by `kiem-ten-cu` until the scope is widened (owner / OB-L0 decision).

**Parallel packing race (L-406).** Running `packages/cli/test/*` in parallel with a database made `qs-exported-owner` fail inside `tools/dong-goi.mjs` (`@bizcity/contracts còn "workspace:*"`, 6 errors) and left four package.json files modified; alone it passes 4 / 4. Recorded, not retried into a pass. Excerpt of the failing run:

```text
✖ quick start as written, with the owner DATABASE_URL already exported in the shell: READY READY, health/ready 200 (89237.1384ms)
  Error: Command failed: node tools/dong-goi.mjs 0.9.19 <tmp>/rel --goc file:<tmp>/rel/
  Bộ phát hành KHÔNG ĐẠT kiểm (6 lỗi):
    ✗ bizcity-catalog-0.9.19.tgz: @bizcity/contracts còn "workspace:*"
    ✗ bizcity-catalog-0.9.19.tgz: @bizcity/module-sdk còn "workspace:*"
    ✗ bizcity-catalog-0.9.19.tgz: @bizcity/platform còn "workspace:*"
```
## 3. What already works (reuse, don't rebuild)

- `silk gate` states NOT_BUSINESS / COVERED / MISSING / INVALID / UNKNOWN, per-decision checks, shadow, kpi (platform `silk-gate.mjs`).
- `intake start` proves "before code" by Git ancestry (`intake report`, `PRE_CODE_MISSING`).
- `bizcity tool run` fails closed: on a fresh install from the 0.9.19 artifact without a Platform clone, `silk.check`, `silk.gate`, `agents-block.preview` all return `UIU_TOOL_UNAVAILABLE`, exit 1 (SG01 baseline, raw `$L5/sg01-*.json`). This is correct fail-closed behaviour; the gap is that the artifact cannot run its own tooling.
- `candidate-review.mjs` only turns into a review with `--reviewer` (draft otherwise).
- Failure Ledger has a checker, classes and P-levels; `kiem-loi-da-gap --check` runs in `pnpm test`.

## 4. Numbers not yet measured

Token cost: UNKNOWN (no benchmark). Native intake coverage per repo: UNKNOWN until `intake report` runs per task. PHASE-009 UIU-05b cohort: BLOCKED (0/3 contributors, doc 55) — unchanged, not touched by this lane.

## 4b. After the audit snapshot

- #1399 (OSFL-E, merged after the snapshot, main `a7c10c79`): four Trust Silks evolve rule R02 from the ledger (`trust.evidence-integrity`, `connection-lifecycle`, `sync-recovery`, `app-compatibility`), and `kiem-loi-da-gap --check` now fails a closed row whose test does not exist. The window numbers above (0 Trust Silk changed in `v0.9.18..v0.9.19`) stay true for 0.9.19; main moves on.
- The ledger section G (candidates) already holds ƯV-2 (open-kiot #337 / #340 NO-OP, = F7 here) and ƯV-7 (squash and evidence commits, related to F5). This lane does not duplicate them: F7 has no L row of its own, and L-403 names ƯV-7.

## 4c. Ledger rows written by this audit (origin: bootstrap)

L-400 (F1, F2) · L-401 (F9, F10) · L-402 (F13) · L-403 (F5, F6) · L-405 (F3, F4). All **mở**, P0, lane OB-L5.

## 5. Free ledger numbers

L-400 … L-409 are unused in `docs/LOI-DA-GAP.md`; **L-404 is used as a fictional orphan id** in `packages/platform/test/kiem-loi-da-gap.test.mjs` (FL7-07) ⇒ this lane skips L-404. Rows of other lanes (references only, no new rows here): L-394 OB-L1 · L-395 OB-R · L-396…L-398 and L-425…L-429 OB-L3 · L-410…L-414 OB-L2 · L-415…L-419 OB-L4 · L-420…L-424 OB-L1.

## 6. Raw evidence

Scratch folder of the lane (`$L5`): `C:/Users/Admin/AppData/Local/Temp/claude/s/311745035481/scratchpad/l5/` — `shadow-pin-{ob,ketoan,kiot,cake}.json`, `ob-win.json` (285 PR exports), `sg01-*.json`, `fl-new.txt`, `run-shadow.mjs` (calls platform `shadow()` unchanged). Clones: `D:/projects/oc-l5-*` (fresh, full), platform pin worktree `D:/projects/oc-l5-plat-pin`.

## 7. Progress and plan (lane OB-L5)

<!-- [2027-01-01 10:01 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — tiến độ bước 2–4, kế hoạch bước 5–6 -->

Merged so far (each with a red test first; numbers are first runs, local, CI billing-locked):

| Step | PR | What | Tests |
|---|---|---|---|
| 2 | bizcity-platform #333 (`ef88a06a`) | parent / child intake (`intake start --parent`), `intake close` receipt, `silk lanes` report, gate reads the task tree | lanes 28, npm test exit 0 |
| 3a | bizcity-platform #335 (`08dff722`) | kpi counts squash PRs; `DECISION_NOT_IN_GIT` warning | silk 317, npm test exit 0 |
| 4a | open-backend #1403 (`0948e3f6`) | pin 08dff722; `intake.close`, `silk.lanes` in `bizcity tool run` | gate 44 PASS · SKIP 0 |
| 4b-p | bizcity-platform #336 (`78ae1f41`) | managed AGENTS block teaches sub-agent lanes (only when a task is split) | lanes 29, npm test exit 0 |
| 4b | open-backend #1407 (`fb2a3c74`) | pin 43b3b3fb (after bizcity-platform #337, display names `open-backend`); starter ships AGENTS.md / PR template / docs/silk; doctor `agents-block`, `tooling` | gate 43 PASS · SKIP 0 |
| 5a | open-backend #1417 (`fbe9c193`) | `candidate-review@1` gets the `silk` area (window from the last published tag; the list must reach past it; a ledger row opened in the window with status mở blocks; P in the ledger is the prevention level and an open row is always P0, so every newly open row blocks — see [56 §8.2a](56-SILK-COMPLETION-GATE.md)) | CR-S0…S9; gate 43 PASS (Node v24.24.0, L-391) |
| 5b | open-backend #1419 (`c57a6b1d`) | `kiem-ban-phat-hanh` refuses a version after 0.9.19 without a final all-pass review of the manifest commit | KBP-R0…R6 + version cases; gate 43 PASS |
| — | open-backend #1430 (`6f4bde84`, replaces #1420) | `bizcity tool run` header shows NO_TASKS as itself | ob-l5-tool-state; gate 43 PASS |
| — | open-backend #1400 (`425905d3`) | this audit, ledger rows L-400…403, L-405, L-406 | gate 43 PASS |
| — | open-backend #1429 (`b71106b9`) | L-407: `kiem-uif` prints the failing sub-check's own reason and time | l407-uif-fail-reason; gate 44 PASS |
| 5c | open-backend (this PR) | release rule and runbook in [56 §8](56-SILK-COMPLETION-GATE.md); SG16–SG18 map in §7.1 | docs only |
| — | open-cake #78 (open, owner review) | `docs/silk/gate.json › business_paths` | shadow: #75 9 → 42 signals |

Origin of this lane's own work: **bootstrap / retrospective**, not native (the mechanism did not exist when the work started). From 4b on, the lane's next tasks open intake receipts with `--parent`.

### 7.1 SG16–SG18 after step 5 (2027-01-02, local tests; CI billing-locked)

<!-- [2027-01-02 07:23 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5c — SG16–SG18 map, evaluated on main b71106b9 -->

| Case | Status | Where it is tested | Gap |
|---|---|---|---|
| SG16 · a scoped task without evidence or a stale receipt ⇒ the release check fails | **covered (maintainer path)** | KBP-R1 (no review), KBP-R2 (review of another commit = stale), KBP-R3 (draft only), KBP-R4 (an area fails, or silk missing); CR-S3 (lane tree FAIL / UNKNOWN), CR-S4 (a part not measured ⇒ not_run), CR-S7 (PR list short of the window) | the user-facing `opensilk release check` does not read reviews (by design: maintainer path only) |
| SG17 · all scoped gates PASS, receipt on the right SHA ⇒ eligible, waits for the owner | **covered** | KBP-R5 (final all-pass ⇒ no error), CR-S1 (clean ⇒ pass); owner sign-off stays G23 `approvalStatus` (owner only) | the reviewer's attestation is human; no agent writes a final review |
| SG18 · tooling / instructions overridden or old on a consumer ⇒ reported; the gate is not PASS when required | **partial** | doctor `agents-block` (other block ⇒ warn), doctor `tooling` (pinned tool missing ⇒ warn, never pass); CR-S6 (no tool header ⇒ UNKNOWN ⇒ not_run at release) | on consumers the doctor only warns; making it block is the ecosystem rollout of brief §4.4, a proposal for the owner |

### Step 5 plan — release refuses a candidate without a passing review (code after agreement with OB-R and OB-L4)

The real publish path of 0.9.19 was local: `tools/dong-goi.mjs` → `tools/migration-app-tren-ung-vien.mjs` → `tools/kiem-ban-phat-hanh.mjs` (`--chua-ky`, then signed) → `gh release create --verify-tag --prerelease`. `release.yml` never runs. So the gate lives in `kiem-ban-phat-hanh`:

1. **`candidate-review@1` gets a `silk` area** (tool of OB-L4, change agreed with them): on the candidate checkout, through the pinned tool — `silk.check` clean; `silk.lanes --base <previous release tag> --require-close` is PASS or NO_TASKS; the gate over the release window has 0 MISSING / INVALID / UNKNOWN among business PRs, or each one is listed with the reviewer's reason; `kiem-loi-da-gap --check` ĐẠT. Any part not measurable ⇒ area `not_run` ⇒ draft only (as today).
2. **`kiem-ban-phat-hanh` requires `docs/receipts/candidate/<sha12>.review.json`** for the manifest's commit: final (reviewer = owner or lane R), every area `pass`. Missing, draft, other commit or a fail ⇒ refusal with the exact command to run. `--chua-review` exists only for dry runs (like `--chua-ky`) and is printed as "NOT a release check".
3. Tests (red first): a release folder with no review ⇒ exit 1; review of another commit ⇒ exit 1; draft ⇒ exit 1; silk area fail ⇒ exit 1; final all-pass ⇒ exit 0. 0.9.19 is not re-checked or changed; the next candidate is the first one gated.
4. Open: reviewer attestation stays human (this lane never writes a final review); the version of the next candidate is chosen by OB-R with the owner.

### Step 6 plan — one real replay: Failure Ledger → test → Trust Silk → reuse

Candidate: **L-394** (v0.9.19 shipped quick starts pinned to v0.9.18; fixed by OB-L1 in #1398 with `l394-quickstart-pins` and a check in `kiem-ban-phat-hanh`). Replay, as a task split into two children with the lanes mechanism:

- parent `OB-L5-S6`: `intake.start --lane OB-L5`;
- child `OB-L5-S6.silk`: EVOLVE `trust.artifact-integrity` with a rule "the released quick start pins the released version", sourced to `tools/ghim-quickstart.mjs#quickstartPinProblems`, bound to the test; `intake.close --failure hoanganh8389/open-backend:L-394=verified --test …`;
- child `OB-L5-S6.reuse`: show the rule is read where it is reused (release check of the next candidate, `silk.find "quick start pin"` from an app repo);
- parent close, `silk.lanes` PASS, then the PR. Coordination: the OSFL lane (section G, #1399) owns Trust Silk edits of the last day — agree before editing.
