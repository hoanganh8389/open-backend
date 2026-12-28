# APR100 · Fail-before tests (define the gates; none run in this audit)

<!-- [2026-12-28 06:22 PM Johnny Chu - Chu Hoàng Anh] CER-A2 -->
> **Core status (2026-12-28, CER-A2):** the plan-time half of **F3**, **F4** and **F5** is now in the core — `planModules(mods, host)` / `installModules(mods, { host })` refuse missing capabilities / ports / required or mis-pinned libraries / declared read views, or mark the module degraded when its manifest declares `degradation`; declarations are read from the module's own manifest (`registerModules`). Proof: `packages/platform/test/cer-a2-plan-checks.test.mjs` (Postgres, red without a host = the old behaviour, green with one). Still open: hosts must pass a `host` (the CLI `bizcity module install` and the Runner do not yet), the capability catalogue a host declares has no core owner yet, and F3 / F4 / F5 against real nhan-su on H2 / H3 wait for A3–A5 and B1–B3.

Each test below is expected to **FAIL today** for the stated reason. They are written so the same test turns green only when the gate is really implemented. Pins: open-ketoan `f41037403`, open-backend `5bce0227`, open-kiot `220ebbaf`. Status of every test: NOT_RUN (static prediction from the cited lines).

## F1 — pack nhan-su once, install into a clean host without the open-ketoan workspace (PM-04, PM-02)

Steps: build an artifact from `modules/nhan-su` only; install it into an empty host on core 0.9.17 (H2), no `apps/*`, no `packages/*` of open-ketoan; load the module.

Fails today because:
1. No core command makes or verifies a module artifact; core inspects a **directory** whose entry is `module.mjs` (`open-backend packages/module-sdk/src/discover.ts:17,36`). nhan-su has no `module.mjs`; its build emits `dist/api/index.js` (`modules/nhan-su/package.json` scripts.build), which only the open-ketoan loader knows (`apps/api/src/core/sdk-modules.ts:57-60`).
2. `@ketoan/ledger-port` is imported by 9 production files (e.g. `modules/nhan-su/api/duyet-luong.ts:16`, `api/chi-luong.ts:17`) but is **not** in `modules/nhan-su/package.json` dependencies (only `@ketoan/ui-kit`, line 12) → `ERR_MODULE_NOT_FOUND` outside the workspace.
3. `@ketoan/ui-kit` and `@ketoan/ledger-port` are `private: true` (`packages/ui-kit/package.json`, `packages/ledger-port/package.json`) → not installable from any registry.
4. The manifest has no artifact digest field (keys contract…ui in `modules/nhan-su/bizcity.module.json`) → nothing to compare H1/H2 digests with.

Green when: `pack` produces a tgz + SHA256 recorded in the manifest/receipt; the tgz resolves every import from declared deps that are installable; the same digest installs on H1 and H2.

## F2 — data ownership check: every table the module touches is declared (PM-02, CER-02A)

Steps: static check comparing `INSERT/UPDATE/DELETE/FROM/JOIN mod_nhan_su.<t>` against `data.tables`.

Fails today: 5 tables are written but not declared — `mod_nhan_su.insurance_notices` (`modules/nhan-su/api/store-c12.ts:28,34,41`), `payroll_cost_splits` (`api/store-chia.ts:39,52`), `pit_certificates` (`api/store-ct.ts:50`), `insurance_benefits`, `pit_declaration_openings` — while the module's own check report says `result: pass` with SC-DATA-1/3/4/5 pass (`modules/nhan-su/.bizcity/check-report.json`, sourceHash `sha256:38306ef7…`). Same class in pos (9 undeclared `mod_pos.*` tables, see import-graph.md). For legacy purchase the same check finds 18 host tables written by `apps/api/src/phan-he/mua-hang` (e.g. `dimensions`, `stock_levels`, `document_versions`).

Green when: the conformance check fails on any undeclared own table and on any foreign write, and nhan-su declares all 33 tables.

## F3 — missing ledger provider must deny at plan time, not fake success and not only at call time (PM-03, PM-07, PM-08)

Steps: install nhan-su into a host with **no** `providePort(LEDGER)` (H2, or open-kiot which has none); run plan/enable; then call `nhan-su.bang-luong.ghi-so` and `nhan-su.nhan-vien.list`.

Expected gate: plan reports the module needs `ledger.submit|cancel|query` and either refuses or enables only the HR-S profile with an explicit degradation entry; HR-A calls return a structured deny; HR-S calls work.

Fails today:
- Plan/inspect does not check `requires.capabilities` at all: `open-backend packages/module-sdk/src/discover.ts:20,109` ("requires.capabilities: open-silk chưa có bảng năng lực") → module is accepted.
- The deny only happens at call time: `ctx.port(LEDGER)` → `resolvePort` → `throw Errors.capabilityMissing('port:…')` (`packages/platform/src/core/ports.ts:115-118`, 501). This is a correct deny (no fake success), so the *call-time* half would pass; the *plan-time* half fails.
- No manifest field to express "ledger optional / degradation" (`ledger.*` are in `requires.capabilities`, `modules/nhan-su/bizcity.module.json`), so an HR-S-only install cannot be declared.
- doi-soat-qr imports `@ketoan/ledger-port` (`modules/doi-soat-qr/api/actions/batch-save.ts:3`, `batch-cancel.ts:3`) but declares no `ledger.*` capability → even a capability check would miss it.

## F4 — required library absent or not pinned (PM-04, PM-06)

Steps: install nhan-su on a host without `libraries/vn.tham-so-phap-ly/` (open-kiot has no `libraries/` folder); plan; call `nhan-su.hop-dong.save`.

Expected gate: plan refuses because `libraries[] { id: vn.tham-so-phap-ly, required: true }` is unresolved; the module pins library id@version+contentHash.

Fails today:
- Library is loaded only from the host repo root `libraries/*/library.json` (`open-backend packages/platform/src/core/libraries/index.ts:31,39-41`); nothing at install checks `required: true` → accepted; the first call fails with NOT_FOUND (`packages/platform/src/core/libraries/context.ts:126`).
- The manifest pins no version/hash (`"libraries": [{ "id": "vn.tham-so-phap-ly", "at": "docDate", "required": true }]`); the file in open-ketoan is v1.0.0, `sha256:bebd1894…`.
- Library declarations are read from `modulesDir()/<key>/bizcity.module.json` (`context.ts:65-73`) → a module installed from an artifact outside the host `modules/` folder silently gets no declarations, so the `at: docDate` policy (`context.ts:132-133`) is not enforced.

## F5 — read views the module declares must exist on the target host (PM-03, PM-10, H3 open-kiot)

Steps: install nhan-su on open-kiot (core 0.9.17); run migrations; call `nhan-su.nhan-vien.list`.

Expected gate: plan fails listing the missing views `bizcity_read.branches|dimensions|partners|ledger_entries|ledger_lines`, or a host adapter provides them.

Fails today:
- open-kiot origin/main defines no `VIEW bizcity_read.*` (grep over the repo: 0); in open-ketoan they come from host DB migrations (e.g. `db/migrations/0044_doc_danh_muc.sql`).
- Core grants read views only `if (hasRead)` (`open-backend packages/platform/src/db/module-db.ts:133-135`) → install proceeds silently; the first list call fails in SQL at `modules/nhan-su/api/store.ts:70` (`FROM bizcity_read.branches`).
- open-kiot loads modules from a hard-coded list (`apps/api/src/modules.ts`, single `kiot` defineModule) — no path to add an installed artifact without editing host code (CER baseline §4).

## F6 — employee master (DM04) without the host REST route (PM-03, HR-P0)

Steps: on H2 / open-kiot, open the nhan-su web screen and create an employee (`nhan-su.nhan-vien.save`).

Expected gate: the module reads/writes employee master through a declared public contract (core dimension port or module-owned master), never through a host-only REST route.

Fails today: save requires the code to exist in DM04 (`modules/nhan-su/api/service.ts:195-197`, `NS_NV_DM04_MISSING`, read at `api/store.ts:74-76` from `bizcity_read.dimensions`); the only way to add it is the web calling `PUT /api/v1/dimensions/employee/:code` (`modules/nhan-su/web/dm04.ts` header; `api/service.ts:4-7`), a route that exists in open-ketoan's host (`apps/api/src/modules/access/route-guards.ts:399`), not in open-backend core and not in open-kiot. The web half also depends on `@ketoan/ui-kit` (55 imports, injected by the open-ketoan web shell).
