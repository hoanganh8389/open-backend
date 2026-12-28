# APR100 · HR map — modules/nhan-su

Source: open-ketoan origin/main `f41037403c1aeba479d30d7090415ef4a8c2efcf` (a local read-only checkout was at `ce3351664`, 1 commit behind; read via `git archive origin/main`). open-backend origin/main `5bce0227ad82`. open-kiot origin/main `220ebbafde65` (core 0.9.17, `opensilk.lock.json`). Static read only — nothing built, migrated or run. OBSERVED ≠ PASS.

Machine-readable: `hr-map.json` (every action with profile, signals, evidence, open-kiot verdict).

## 1. Counts — spec 173 / 28 / 39 / 46 / 13

| item | spec | observed | where |
|---|---|---|---|
| actions | 173 | 173 in manifest, 173 files in `api/actions/`, 173 `defineAction` ids, 0 mismatch | `modules/nhan-su/bizcity.module.json › actions`, `api/index.ts` |
| tables | 28 | 28 declared; **33** distinct `mod_nhan_su.*` used in SQL — 5 not declared: `insurance_notices` (mig 0017), `insurance_benefits` (0018), `pit_declaration_openings` (0019/0027), `pit_certificates` (0020), `payroll_cost_splits` (0025/0030) | `bizcity.module.json › data.tables` vs `api/*.ts` |
| permissions | 39 | 39 in manifest = 39 in `modules/phan-quyen/permissions/nhan-su.json` (15 groups) | |
| settings | 46 | 46 keys in manifest; details in module-local `settings.registry.json` | loaded by host `apps/api/src/core/sdk-modules.ts:51-55` (not core) |
| capabilities | 13 | 13: data.tenant-tx, data.read-views, data.migrations.module, actions.runtime, actions.idempotency, evidence.receipt, ledger.submit, ledger.cancel, ledger.query, settings.registry, events.subscribe, events.clock, notify.inapp | core does not check them at install: `open-backend packages/module-sdk/src/discover.ts:20,109` ("open-silk chưa có bảng năng lực") |
| read views | — | 5: bizcity_read.branches, dimensions, partners, ledger_entries, ledger_lines | views are created by the **host** (`open-ketoan db/migrations/0044_doc_danh_muc.sql` etc.), not by core |
| migrations | — | 32 (`0001_mod_nhan_su.sql` … `0032_nghi_viec_khoa_tai_khoan.sql`) | `modules/nhan-su/migrations/` |
| ledger submits | — | docType `payroll`, `manual_journal` (bizcity_ledger_intake@1) | posting rule for `payroll` lives in `packages/kernel/src/modules/posting/rules/payroll.rule.ts` (open-ketoan kernel) |

## 2. Profile split

**HR-S 139 · HR-A 34 · UNKNOWN 0** (of 173). Method: import-resolved, function-level call graph over `modules/nhan-su/api` (`apr100-tools/hr.mjs`); HR-A = the call closure reaches `ctx.port(LEDGER).submit|cancel|query|get` or `bizcity_read.ledger_*`. 31 of the 34 HR-A write to the ledger (submit/cancel); 3 only read it (`bao-cao.chi-phi-nhan-su`, `to-khai-tncn.doi-chieu`, `tra-thay.doi-chieu`). Heuristic limits are stated in the table header below — this split is OBSERVED, to be confirmed by running HR-S on a host with no LEDGER provider (fail-before F3).

HR-A actions: bang-luong.{ghi-so, bo-ghi-so}, bao-cao.chi-phi-nhan-su, c12.{chap-nhan, luu, xem}, chi-ctv.{ghi-so, bo-ghi-so}, chi-luong.{con-phai-chi, doi-chieu, huy, nop, tam-ung, tam-ung-nhieu}, lenh-chi.{da-chuyen, goi-y, lap, sua, tra-ve}, luong-treo.list, nghi-viec.{quyet-toan-ghi-so, quyet-toan-bo-ghi-so}, nop-bh.{huy, nop, phai-nop}, quyet-toan.{ghi-so, bo-ghi-so}, thuong.{ghi-so, bo-ghi-so}, to-khai-tncn.doi-chieu, tra-thay.{doi-chieu, huy, luu}, trich-truoc.{huy, lap}, viec-can-lam.list.

Note: payroll *calculation* (bang-luong.lap/tinh/duyet, thuong.lap/tinh, quyet-toan.lap/tinh) is HR-S; only posting / payment / ledger reconciliation is HR-A.

## 3. HR-P0 thin slice — 27 actions, all HR-S

- Hồ sơ (6): nhan-vien.list, nhan-vien.get, nhan-vien.save, nhan-vien.ngung, nhap.nhan-vien, danh-muc.get
- Hợp đồng (5): hop-dong.list, hop-dong.save, hop-dong.duyet, hop-dong.huy, nhap.hop-dong
- Chấm công (16): bang-cong.{lap, list, get, ngay, sua, chot, mo-lai, huy}, ca.{list, save}, don-tu.{lap, list, duyet, tu-choi, huy}, nhap.ngay-cong

Deliberately left out of P0: nhan-vien.tai-khoan / khoa-tai-khoan / quyen (write back results of core user/role provisioning done by the web with `users:write`), chuc-vu.* (positions), phep-nam.* / phieu-phep.* (natural P0+), nhap.nguoi-phu-thuoc.

P0 host needs (observed): own tables employees, dependents, contracts, shifts, timesheets, timesheet_days, leave_requests, positions?, wage_zones (contract save resolves wage zone: `api/vung-luong.ts`); `bizcity_read.branches` (store.ts:68-70), `bizcity_read.dimensions` kind=employee (store.ts:74-76, DM04 check on save); library `vn.tham-so-phap-ly` (service.ts:77 for contracts, `param()`); settings via `ctx.settings.get` (cai-dat.ts:60-71).

## 4. DM04 employee master

- DM04 = core-style dimension `employee` in the **host** table behind view `bizcity_read.dimensions` (view defined in open-ketoan `db/migrations/0044_doc_danh_muc.sql`, not in open-backend).
- nhan-su **reads** it only: `api/store.ts:74-76` (`SELECT code, name, is_active FROM bizcity_read.dimensions WHERE kind = 'employee'`), and blocks save with `NS_NV_DM04_MISSING` / `NS_NV_DM04_INACTIVE` (`api/service.ts:195-197`).
- nhan-su **writes** it indirectly: the module web calls the host REST `PUT /api/v1/dimensions/employee/:code` with the user's session (`web/dm04.ts`, header comment; `api/service.ts:4-7`). That route is guarded in `apps/api/src/modules/access/route-guards.ts:399` — an open-ketoan host route, not core. ⇒ on any other host the module cannot create employees until DM04 exists there. Classification: **ELEVATE** (employee master needs a core-owned dimension contract or a module-owned master with a published read view).

## 5. Legal library vn.tham-so-phap-ly

- Declared `libraries: [{ id: "vn.tham-so-phap-ly", at: "docDate", required: true }]` — no version / hash pin in the manifest.
- Library file: open-ketoan `libraries/vn.tham-so-phap-ly/library.json` (bizcity_library@1, version 1.0.0, released 2026-11-07, 120 items, contentHash `sha256:bebd1894…6d2e`).
- Core loads libraries from the **host repo root** `libraries/*/library.json` (`open-backend packages/platform/src/core/libraries/index.ts:31,39-41`), dropping hash-mismatched ones (fail closed). The module does not carry the library ⇒ pack of nhan-su alone is incomplete; open-kiot has no `libraries/` folder. Classification: **ADAPT** (pin id@version+hash in the manifest; ship as a separate library artifact the installer must resolve).
- Used by: `api/service.ts:77` (contract params), `api/bang-luong.ts:69` (payroll period) — 20 actions carry the LIB signal.

## 6. @ketoan/ui-kit and @ketoan/ledger-port

- `@ketoan/ui-kit` (0.1.0, private, GPL-2.0-or-later): 55 production imports in `modules/nhan-su/web/**`; declared in module package.json. The implementation is injected by the open-ketoan web shell (`provideUiKit`, per ui-kit package description). open-kiot does not depend on `@ketoan/ui-kit`. Classification: **ELEVATE** (UI facade must become a core/web-shell contract, e.g. `@bizcity/web-shell`) or **ADAPT** (open-kiot provides a ui-kit implementation).
- `@ketoan/ledger-port` (0.1.0, private): 9 production imports in `api/*.ts` (bao-cao.ts:10, bao-hiem.ts:15, c12.ts:11, chi-luong.ts:17, duyet-luong.ts:16, lenh-chi.ts:15, thue-tncn.ts:15, thuong.ts:17, to-khai.ts:16) — **not declared** in `modules/nhan-su/package.json` (only `@ketoan/ui-kit`). Resolves today only through workspace hoisting. Provider: `apps/api/src/app.ts:184` `provideLedgerPort({ read, submit, … })`. Classification: **REUSE** of the port pattern (`ctx.port` is core: `open-backend packages/platform/src/core/ports.ts:115-118`) + **ADAPT** (declare the dependency, move the LEDGER key/types to a public contract package).

## 7. Host-side pieces that are not in the module

| piece | path | portable? |
|---|---|---|
| screens + menu + button→permission | `apps/web/src/screens/nhan-su.ts` (imported by `screens/index.ts:21`) | no — host file (ELEVATE: screens belong in the module manifest/web) |
| permission registry + workflows | `modules/phan-quyen/permissions/nhan-su.json` — 15 groups, 8 with `workflow` (bank-account, termination, timesheet, leave-request, payroll, bonus, payment-order, contractor-payroll) | no — lives in another module (ADAPT: ship with module) |
| authz manifest | `bizcity.authz.json` (root, generated; nhan-su keys from line ~2684) | host-generated |
| module loader | `apps/api/src/core/sdk-modules.ts` (scans `modules/*`, imports `dist/api/index.js` or `api/index.ts`, reads `settings.registry.json`) | host-specific (REUSE target: core installer) |
| ledger provider + payroll posting rule | `apps/api/src/app.ts:184`, `packages/kernel/src/modules/posting/rules/payroll.rule.ts` | open-ketoan only (DOMAIN for HR-A) |
| ERP map link | `apps/web/src/features/so-do-erp/luong-erp.ts:131` | cosmetic |

## 8. Tests

- Module-local: 31 files in `modules/nhan-su/test/` (pure domain tests; 1 file references kysely/pg).
- Host integration: **28** files `apps/api/test/nhan-su-*.test.ts` (b1, b2, b4-b5, b6–b11, chuc-vu, g03-g07, g04-g05, g08–g10, g12, g14–g22, g24, nhap-bhxh, nhap-excel). All 28 import the host `buildApp` / `src/db/client` and run against Postgres (`apps/api/test/helpers.ts:41` `env.DATABASE_URL`); e.g. `nhan-su-b1.test.ts:13-20` runs `runModuleMigrations` + `syncBundled` on `../../../modules/nhan-su/`. They prove nhan-su **inside open-ketoan**, not portability. NOT_RUN here.
- Plus `apps/api/test/payroll-kernel.test.ts` (kernel payroll rule).

## 9. Gap classification

| gap | class | evidence |
|---|---|---|
| no pack/verify/install of a module artifact (tgz + digest) | ELEVATE (core) | prior CER audit; core has only directory inspection `module-sdk/src/discover.ts` (`module.mjs` entry, line 36) |
| manifest has no artifact digest / owns.paths / ports / degradation | ELEVATE (contract) | `bizcity.module.json` keys: contract…ui (no such fields) |
| capabilities not checked at install | ELEVATE (core) | `discover.ts:20,109` |
| 5 tables used but not in `data.tables` | ADAPT (module) | §1 |
| `@ketoan/ledger-port` undeclared | ADAPT (module) | §6 |
| read views provided by host DB migrations | ELEVATE (core read-view contract) or ADAPT (H3 creates views) | open-ketoan `db/migrations/0044_doc_danh_muc.sql`; none in open-kiot |
| DM04 written through host REST | ELEVATE | §4 |
| library not shipped / not pinned | ADAPT | §5 |
| ui-kit facade is @ketoan, not core | ELEVATE | §6 |
| screens/permissions/workflows in host files | ADAPT | §7 |
| settings registry loaded by host loader | REUSE (core has `platform/src/core/settings.ts`) + ADAPT (installer registers it) | `sdk-modules.ts:51-55` |
| payroll posting rule, accounts 334/338x/3335 | DOMAIN (stays in accounting; HR-A only where a ledger provider exists) | `payroll.rule.ts` |

## 10. HR on open-kiot (H3, core 0.9.17) — owner 2026-12-28: H3 = open-kiot; Open HRM only an example

Observed in open-kiot origin/main: no `VIEW bizcity_read.*` anywhere (grep), no `libraries/` folder, no `@ketoan/ui-kit`, no local `provideLedgerPort` (accounting goes to Open Kế toán over HTTP, `apps/api/src/actions/ke-toan.ts:30`), `opensilk.lock.json` version 0.9.17. Consequences (static):

- HR-A (34): cannot run on open-kiot as-is; with no LEDGER provider `ctx.port(LEDGER)` throws `CAPABILITY_MISSING` 501 (`ports.ts:117`) — correct deny, but only at call time.
- HR-S needing branches / DM04 / partners / library: cannot run as-is (view or library missing; core module-db grants `bizcity_read` only if the schema exists — `platform/src/db/module-db.ts:133-135`).
- **96 HR-S actions** reach none of those host dependencies (own schema + core runtime only) → candidates for open-kiot, unverified. Of the 27 P0 actions, **12** are in that set: bang-cong.{chot, get, huy, mo-lai, sua}, ca.{list, save}, don-tu.{duyet, huy, tu-choi}, hop-dong.huy, nhan-vien.ngung. The other 15 P0 actions need `bizcity_read.branches` (list/lap/ngay), DM04 (nhan-vien.save, nhap.nhan-vien) or the library (hop-dong.save/duyet, nhap.hop-dong). So the P0 slice on open-kiot needs: a branches view (map from kiot `cua-hang`/`quay`), an employee master (DM04 or module-owned), and the `vn.tham-so-phap-ly` library artifact. Branch scope (`ctx.branchScope`, `branchOf`) on kiot's authz model is UNKNOWN.


## 11. Every action (173)

| action | effect | profile | P0 | signals | evidence (first hit) | on open-kiot |
|---|---|---|---|---|---|---|
| bang-cong.chot | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-cong.get | read | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-cong.huy | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-cong.lap | write | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| bang-cong.list | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| bang-cong.mo-lai | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-cong.ngay | write | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| bang-cong.sua | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-luong.bo-ghi-so | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/duyet-luong.ts:293 boGhiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| bang-luong.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-luong.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-luong.ghi-so | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/actions/bang-luong-ghi-so.ts; LEDGER_QUERY: api/duyet-luong.ts:175 ghiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| bang-luong.gui-duyet | write | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:64 approvalLevels | CANDIDATE (own schema + core runtime only; unverified) |
| bang-luong.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bang-luong.lap | write | HR-S |  | BRANCHES LIB SETTINGS | BRANCHES: api/store.ts:68 branches; LIB: api/bang-luong.ts:65 payParams | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| bang-luong.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| bang-luong.tinh | write | HR-S |  | BRANCHES LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| bang-luong.tra-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bao-cao.bang-ke-20 | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bao-cao.bien-dong-luong | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bao-cao.chi-phi-nhan-su | read | HR-A |  | LEDGER_QUERY SETTINGS | LEDGER_QUERY: api/bao-cao.ts:66 chiPhiNhanSu | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| bao-cao.nguoi-phu-thuoc | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bao-cao.quy-luong | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| bao-cao.trich-bh | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| c12.chap-nhan | write | HR-A |  | BRANCHES LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post; LEDGER_QUERY: api/c12.ts:60 xemC12 | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| c12.luu | write | HR-A |  | BRANCHES LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_QUERY: api/c12.ts:60 xemC12; LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| c12.xem | read | HR-A |  | BRANCHES LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_QUERY: api/c12.ts:60 xemC12; LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| ca.list | read | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| ca.save | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| cai-dat.get | read | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:114 allSettings | CANDIDATE (own schema + core runtime only; unverified) |
| chi-ctv.bo-ghi-so | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/duyet-luong.ts:293 boGhiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-ctv.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chi-ctv.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chi-ctv.ghi-so | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/duyet-luong.ts:175 ghiSo; LEDGER_QUERY: api/duyet-luong.ts:175 ghiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-ctv.gui-duyet | write | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:64 approvalLevels | CANDIDATE (own schema + core runtime only; unverified) |
| chi-ctv.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chi-ctv.lap | write | HR-S |  | BRANCHES LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| chi-ctv.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| chi-ctv.tinh | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| chi-ctv.tra-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chi-luong.con-phai-chi | read | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-luong.doi-chieu | read | HR-A |  | LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_QUERY: api/chi-luong.ts:361 doiChieu334; LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-luong.huy | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:331 huyPhieuChi; LEDGER_QUERY: api/chi-luong.ts:331 huyPhieuChi | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-luong.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chi-luong.nop | write | HR-A |  | LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-luong.tam-ung-nhieu | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chi-luong.tam-ung | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| chuc-vu.dong-bo | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chuc-vu.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chuc-vu.save | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chung-tu-kt.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| chung-tu-kt.lap | write | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:60 settingText | CANDIDATE (own schema + core runtime only; unverified) |
| chung-tu-kt.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| danh-muc.get | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| don-tu.duyet | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| don-tu.huy | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| don-tu.lap | write | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| don-tu.list | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| don-tu.tu-choi | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| don-vi-bhxh.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| don-vi-bhxh.save | write | HR-S |  | BRANCHES PARTNERS | BRANCHES: api/store.ts:68 branches; PARTNERS: api/store-chi.ts:104 partnerExists | NO as-is (needs BRANCHES+PARTNERS which open-kiot does not provide) |
| dot-tra-luong.list | read | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:76 settingNumber | CANDIDATE (own schema + core runtime only; unverified) |
| dot-tra-luong.save | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| hop-dong.duyet | write | HR-S | P0 | LIB | LIB: api/service.ts:76 param | NO as-is (needs LIB which open-kiot does not provide) |
| hop-dong.huy | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| hop-dong.list | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| hop-dong.save | write | HR-S | P0 | LIB | LIB: api/service.ts:76 param | NO as-is (needs LIB which open-kiot does not provide) |
| lenh-chi.da-chuyen | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| lenh-chi.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| lenh-chi.goi-y | read | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| lenh-chi.gui-duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| lenh-chi.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| lenh-chi.lap | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| lenh-chi.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| lenh-chi.sua | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| lenh-chi.tra-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| lenh-chi.tra-ve | write | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/lenh-chi.ts:278 traVeLenhChi | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| lenh-chi.xem | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| luong-treo.list | read | HR-A |  | LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nang-suat.bo-duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nang-suat.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nang-suat.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nang-suat.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nang-suat.lap | write | HR-S |  | BRANCHES LIB SETTINGS | BRANCHES: api/store.ts:68 branches; LIB: api/bang-luong.ts:65 payParams | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| nang-suat.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nang-suat.sua | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| nghi-viec.ban-giao | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.dong | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.lap | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.quyet-toan-bo-ghi-so | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/duyet-luong.ts:293 boGhiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nghi-viec.quyet-toan-duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.quyet-toan-ghi-so | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/duyet-luong.ts:175 ghiSo; LEDGER_QUERY: api/duyet-luong.ts:175 ghiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nghi-viec.quyet-toan-gui-duyet | write | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:64 approvalLevels | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.quyet-toan-huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.quyet-toan-lap | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| nghi-viec.quyet-toan-tinh | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| nghi-viec.quyet-toan-tra-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nghi-viec.sua | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nhan-vien.get | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nhan-vien.khoa-tai-khoan | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nhan-vien.list | read | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nhan-vien.ngung | write | HR-S | P0 |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nhan-vien.quyen | write | HR-S |  | BRANCHES | BRANCHES: api/store-cv.ts:89 unitCodes | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nhan-vien.save | write | HR-S | P0 | BRANCHES DM04 LIB | LIB: api/service.ts:76 param; BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES+DM04+LIB which open-kiot does not provide) |
| nhan-vien.tai-khoan | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nhap.c12 | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nhap.hop-dong | write | HR-S | P0 | BRANCHES LIB | LIB: api/service.ts:76 param; BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| nhap.ngay-cong | write | HR-S | P0 | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nhap.nguoi-phu-thuoc | write | HR-S |  | BRANCHES DM04 LIB | BRANCHES: api/store.ts:68 branches; DM04: api/store.ts:74 dm04 | NO as-is (needs BRANCHES+DM04+LIB which open-kiot does not provide) |
| nhap.nhan-vien | write | HR-S | P0 | BRANCHES DM04 LIB | LIB: api/service.ts:76 param; BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES+DM04+LIB which open-kiot does not provide) |
| nhap.tra-thay | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| nop-bh.d02 | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nop-bh.huy | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/bao-hiem.ts:250 huyNopBh | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nop-bh.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| nop-bh.nop | write | HR-A |  | BRANCHES LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nop-bh.phai-nop | read | HR-A |  | BRANCHES LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| nop-bh.xem | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phep-nam.chot | write | HR-S |  | SETTINGS | SETTINGS: api/phep-nam.ts:269 chotNamPhep | CANDIDATE (own schema + core runtime only; unverified) |
| phep-nam.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phep-nam.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phep-nam.mo-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phieu-phep.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phieu-phep.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phieu-phep.lap | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| phieu-phep.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| quyet-toan.bo-ghi-so | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/thue-tncn.ts:257 boGhiSoQuyetToan | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| quyet-toan.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| quyet-toan.ghi-so | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE LIB SETTINGS | LEDGER_WRITE: api/thue-tncn.ts:207 ghiSoQuyetToan; LEDGER_QUERY: api/thue-tncn.ts:207 ghiSoQuyetToan | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| quyet-toan.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| quyet-toan.lap | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| quyet-toan.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| quyet-toan.tinh | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| so-tai-khoan.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| so-tai-khoan.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| so-tai-khoan.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| so-tai-khoan.tu-choi | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thue-nam.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thue-nam.save | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thue-tncn.bang-ke | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thuong.bo-ghi-so | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/duyet-luong.ts:293 boGhiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| thuong.duyet | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thuong.get | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thuong.ghi-so | write | HR-A |  | LEDGER_QUERY LEDGER_WRITE PARTNERS SETTINGS | LEDGER_WRITE: api/duyet-luong.ts:175 ghiSo; LEDGER_QUERY: api/duyet-luong.ts:175 ghiSo | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| thuong.gui-duyet | write | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:64 approvalLevels | CANDIDATE (own schema + core runtime only; unverified) |
| thuong.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| thuong.lap | write | HR-S |  | BRANCHES LIB SETTINGS | BRANCHES: api/store.ts:68 branches; LIB: api/bang-luong.ts:65 payParams | NO as-is (needs BRANCHES+LIB which open-kiot does not provide) |
| thuong.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| thuong.tinh | write | HR-S |  | LIB SETTINGS | LIB: api/bang-luong.ts:65 payParams; SETTINGS: api/cai-dat.ts:70 otExemptMode | NO as-is (needs LIB which open-kiot does not provide) |
| thuong.tra-lai | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| to-khai-qtt.nop | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| to-khai-qtt.phu-luc | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| to-khai-qtt.xem | read | HR-S |  | SETTINGS | SETTINGS: api/cai-dat.ts:76 settingNumber | CANDIDATE (own schema + core runtime only; unverified) |
| to-khai-tncn.doi-chieu | read | HR-A |  | BRANCHES LEDGER_QUERY | LEDGER_QUERY: api/to-khai.ts:202 ledgerOf | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| to-khai-tncn.dong-bo-sung | write | HR-S |  | BRANCHES SETTINGS | SETTINGS: api/cai-dat.ts:60 settingText; BRANCHES: api/store-tk.ts:116 branchTaxInfo | NO as-is (needs BRANCHES which open-kiot does not provide) |
| to-khai-tncn.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| to-khai-tncn.mo-bo-sung | write | HR-S |  | BRANCHES SETTINGS | SETTINGS: api/cai-dat.ts:76 settingNumber; BRANCHES: api/store-tk.ts:116 branchTaxInfo | NO as-is (needs BRANCHES which open-kiot does not provide) |
| to-khai-tncn.nop | write | HR-S |  | BRANCHES SETTINGS | SETTINGS: api/cai-dat.ts:60 settingText; BRANCHES: api/store-tk.ts:116 branchTaxInfo | NO as-is (needs BRANCHES which open-kiot does not provide) |
| to-khai-tncn.xem | read | HR-S |  | BRANCHES SETTINGS | SETTINGS: api/cai-dat.ts:76 settingNumber; BRANCHES: api/store-tk.ts:116 branchTaxInfo | NO as-is (needs BRANCHES which open-kiot does not provide) |
| tra-thay.doi-chieu | read | HR-A |  | LEDGER_VIEW | LEDGER_VIEW: api/store-tt.ts:113 receiptsOn | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| tra-thay.huy | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| tra-thay.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| tra-thay.luu | write | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| trich-truoc.goi-y | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| trich-truoc.huy | write | HR-A |  | LEDGER_WRITE | LEDGER_WRITE: api/thuong.ts:277 huyTrichTruoc | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| trich-truoc.lap | write | HR-A |  | BRANCHES LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/thuong.ts:236 lapTrichTruoc | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| trich-truoc.list | read | HR-S |  | BRANCHES | BRANCHES: api/store.ts:68 branches | NO as-is (needs BRANCHES which open-kiot does not provide) |
| viec-can-lam.list | read | HR-A |  | BRANCHES LEDGER_QUERY LEDGER_WRITE SETTINGS | LEDGER_WRITE: api/chi-luong.ts:56 post; LEDGER_QUERY: api/to-khai.ts:202 ledgerOf | NO (needs LEDGER port + payroll/manual_journal posting rule) |
| vung-luong.list | read | HR-S |  |  |  | CANDIDATE (own schema + core runtime only; unverified) |
| vung-luong.save | write | HR-S |  | LIB | LIB: api/service.ts:76 param | NO as-is (needs LIB which open-kiot does not provide) |
