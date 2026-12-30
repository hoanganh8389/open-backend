<!-- [2026-12-27 11:08 PM Johnny Chu - Chu Hoàng Anh] OB-L0-01 -->
# Open Backend — Lean maturity

How far the core is from a lean, self-hosted backend that a developer can use directly (Lean Mode first, owner direction 2026-12-27). The board is generated; nothing in it is typed by hand.

| File | What |
|---|---|
| [rubric.json](rubric.json) | 16 pillars OB01–OB16 (draft weights, sum 100), Lean requirements per pillar, gates LEAN-01…10, M2A release gates FR01–10, work packages LF-00…12, blockers, deferred list |
| [LEAN-04-MIGRATION-SAFETY.md](LEAN-04-MIGRATION-SAFETY.md) | gate LEAN-04: draft → review → run, checksum gate, destructive-DDL guard and the 12 open-ketoan files exempt by exact checksum (owner decision 2026-12-29) <!-- [2026-12-29 11:39 AM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 --> |
| [LF-10-M3-INTEGRATION.md](LF-10-M3-INTEGRATION.md) | work package LF-10: files, SSE, jobs and notifications in one Lean journey under oc_app; what createServer does not mount yet <!-- [2026-12-29 03:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 --> |
| [evidence.json](evidence.json) | real test runs: commit, Node version, per test file its hash, exit code and TAP results |
| [SCOREBOARD.md](SCOREBOARD.md) · [SCOREBOARD.json](SCOREBOARD.json) | generated board |

```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node tools/backend-maturity.mjs --run   # run the checks, write evidence + board
node tools/backend-maturity.mjs --write                                        # regenerate the board from stored evidence
node tools/backend-maturity.mjs --check                                        # rubric valid, board up to date
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node tools/backend-maturity.mjs --rerun-stale   # rerun only check files changed since their evidence
```

## Rules

- **Levels C0–C5 are product levels**, not the Silk maturity levels M1–M5. Stages M0–M5 are product stages.
- **C1** mapped (sources, lane, Lean requirements). **C2** every declared check passes on current evidence and every M2/M3 Lean requirement has code. A pillar whose tests pass but whose Lean feature is missing stays C1. **C3–C5** need evidence from an app outside the core, an operated release, or reuse receipts; the tool cannot grant them yet.
- Skipped, not run or stale evidence (test file changed after the run) never counts as PASS. The evidence rule is `checkResult` of `tools/trust-scoreboard.mjs`, not a second copy.
- Score = sum of weight × level / 5. The functional estimate column is an analyst estimate from reading code; it is shown apart and never enters the score.
- Stage M1 closes only when every pillar is mapped and has an owner. Lanes per pillar: see §Lanes (four parallel lanes, owner 2026-12-28; replaces the T / I / R split of the same day <!-- [2026-12-28 10:01 AM Johnny Chu - Chu Hoàng Anh] CER-W0 -->) <!-- [2026-12-28 09:25 AM Johnny Chu - Chu Hoàng Anh] CER-W0 -->.
- Deferred items (managed cloud, HA, marketplace…) are outside the Lean roadmap, not counted as pass or N/A.
- M2A gates pass only on journey evidence (pinned artifact, real PostgreSQL, external consumer); until then they are NOT_RUN and readiness is 0. <!-- [2026-12-28 09:03 AM Johnny Chu - Chu Hoàng Anh] OB-L0-02 -->
- LF lanes follow §Lanes; work is claimed in `docs/phases/CLAIMS.md` before code.
- Evidence is local while Open Backend CI (repo `open-backend`) is down (blocker OB-B2). <!-- [2026-12-28 05:21 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 -->

## Gate definitions

<!-- [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN02 -->
- **LEAN-02 — agreed runtime** = Node.js >= 22.12 + PostgreSQL >= 15, no other long-running service. Who: owner · when: 2026-12-29 · source: decision (relayed by OB-L0). A default instance (`templates/tarball-app`, its `compose.yaml` and `Dockerfile`) runs only the app on Node.js and PostgreSQL; one-shot setup steps are not long-running services. Enforced by `bizcity doctor` (Node below the core `engines` ⇒ fail, PostgreSQL below 15 ⇒ fail) and the `engines` field of every published `@bizcity/*` package.

<!-- [2026-12-29 10:47 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN08 -->
- **LEAN-08 — independent agent uses a canonical Silk.** Who: owner · when: 2026-12-29 · source: decision (Q-LEAN08 = C / A / A, relayed by OB-L0). *Independent* = an AI agent with no context, **not a different person**: a new temporary folder outside every repository, given only the public README, the Silk catalog and a one-paragraph task, not steered while it runs; whatever its environment still contained is listed. Reuse by an outside party is recorded later as level C5. *Canonical* = any Silk in `docs/silk/index.json` at the core version the app pins, its digest checked by `tools/silk-ref.mjs`. *Evidence* = the pinned receipt (SOURCE.json with sha256), the prompt, the transcript, the "given / not given / still had" statement, and a refused negative case. First record: `docs/receipts/external/lean08-stock-labels@88451e23/`.

## Lanes — bốn lane song song

<!-- [2026-12-28 10:46 AM Johnny Chu - Chu Hoàng Anh] OB-LANES — chủ 2026-12-28: "phân bổ lại các lane cho đều để triển khai song song 4 lane cùng lúc"; thay phân công T / I / R theo trụ cùng ngày -->

Mỗi lane = một phiên, một worktree `D:/projects/oc-<lane>`, một nhóm tệp. Phiên nhận lane bằng một dòng CLAIMS trước khi code. Cả bốn lane theo luật lane T (worktree riêng, không bump phiên bản); **lane R vẫn là người phát hành duy nhất** và giữ OB-L0. Sửa tệp của lane khác ⇒ ghi yêu cầu ở LANES §6, không tự sửa.

| Lane | Chủ đề | Trụ (trọng số) | Tổng | Gói việc | Tệp chính (chính xác hoá khi claim) |
|---|---|---|---|---|---|
| OB-L1 | Dữ liệu & bảo mật | OB03 Authz / RLS 10 · OB04 Data API 8 · OB05 Migrations 7 | 25 | OB-B1 (P0, đã nhận), LF-09 | `packages/platform/db/migrations/**` (migration mới), `core/{policies,authz/**,security/**,list*,schema-inspector,field-mask}.ts` |
| OB-L2 | Danh tính & bề mặt API | OB02 Auth 9 · OB06 REST / OpenAPI 8 · OB07 Client SDK 6 · OB13 Notifications 3 | 26 | LF-03, LF-05 | `core/{auth*,step-up,api-key-actions,http,client-errors,notify*,mailer}.ts`, gói SDK client mới, tài liệu quick start |
| OB-L3 | Dịch vụ chạy & agent | OB10 Realtime 5 · OB11 Files 5 · OB12 Jobs 5 · OB14 MCP 4 · OB16 Silk 4 | 23 | LF-07, LF-10, LF-12 | `core/{events*,jobs*,file-links,presence,mcp}.ts`, `docs/silk/**` |
| OB-L4 | Cài đặt & vận hành | OB01 Project / instance 8 · OB08 Admin console 6 · OB09 CLI / install 6 · OB15 Ops / trust 6 | 26 | LF-01, LF-02, LF-04, LF-11 | `packages/cli/src/{doctor,template,backup}.mjs`, `templates/**`, `packages/server/src/**`, `core/{instance,first-owner,setup-receipt}.ts`, màn quản trị web-shell (báo lane I) |
| OB-L0 | Điều phối (lane R) | — | — | LF-00, LF-06, LF-08 | bảng này, cổng M2A, phát hành |

Tệp dùng chung (`packages/cli/src/cli.mjs`, `packages/platform/src/index.ts`, `CHANGELOG.md`): mỗi lane chỉ thêm dòng của mình, rebase trước khi merge. CER-L1 / L2 (module-sdk, `release-*`, `module-*` của CLI) là chương trình riêng, không thuộc bốn lane này.

Thứ tự P0 để không chờ nhau: L1 OB-B1 · L2 LF-03 · L4 LF-01 → LF-02 · L3 kiểm kê LF-10 (audit, chưa tích hợp). LF-04 (L4) chờ LF-03 (L2); LF-05 (L2) chờ LF-01 / LF-02 (L4).
