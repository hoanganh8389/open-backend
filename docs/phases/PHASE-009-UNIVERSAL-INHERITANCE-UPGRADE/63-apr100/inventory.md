# APR100 · Inventory (open-ketoan modules)

Source: open-ketoan origin/main f41037403c1aeba479d30d7090415ef4a8c2efcf. Read-only. Static scan; nothing built or run.

## Snapshot check

| Claim | Snapshot | Recomputed | Note |
|---|---|---|---|
| dirs under modules/ | 15 | 15 | de-nghi-dieu-chuyen, doi-soat-qr, hoa-don-dien-tu, loyalty, mua-hang, nhan-su, nhap-ton-khoi-dau, phan-quyen, phieu-ban, pos, thiet-lap, thu-vien, tra-cuu, voucher, xuat-dieu-chinh |
| root manifests in modules/*/ | 14 | 14 | |
| module without manifest | mua-hang | mua-hang | modules/mua-hang has only domain/ |
| bizcity.module.json anywhere | — | 37 | 27 product (14 modules/ + 9 phan-he + 3 addins + 1 ung-dung), 10 fixtures/templates |

Non-product manifests (not counted as modules): `apps/api/test/fixtures/sdk-modules/ghi-chu/bizcity.module.json`, `templates/starter-module/bizcity.module.json`, `tests/conformance/fixtures/authz-bad/modules/x/bizcity.module.json`, `tests/conformance/fixtures/module-bad/app-xau/bizcity.module.json`, `tests/conformance/fixtures/module-bad/xau/bizcity.module.json`, `tests/conformance/fixtures/module-good/hop-dong-mini/bizcity.module.json`, `tests/conformance/fixtures/module-libraries-bad/modules/lech/bizcity.module.json`, `tests/conformance/fixtures/module-libraries-bad/modules/sach/bizcity.module.json`, `tests/conformance/fixtures/repo-bad/apps/api/src/phan-he/alpha/bizcity.module.json`, `tests/conformance/fixtures/repo-bad/apps/api/src/ung-dung/gamma/bizcity.module.json`.

## Kinds

- **business** (7): modules/de-nghi-dieu-chuyen, modules/loyalty, modules/nhan-su, modules/phieu-ban, modules/pos, modules/voucher, modules/xuat-dieu-chinh
- **integration** (6): modules/doi-soat-qr, modules/hoa-don-dien-tu, addins/excel-export, addins/spreadsheet-ai, addins/tro-ly, ung-dung/tgs-wp
- **legacy_business** (10): modules/mua-hang, phan-he/api, phan-he/ban-hang, phan-he/he-thong, phan-he/ke-toan, phan-he/kho, phan-he/mua-hang, phan-he/quy, phan-he/tai-san, phan-he/thue
- **platform_contribution** (5): modules/nhap-ton-khoi-dau, modules/phan-quyen, modules/thiet-lap, modules/thu-vien, modules/tra-cuu

## Per module

| id | kind | manifest id@ver | package (private, license) | act man/code | tbl | perm | set | caps | reads | libs | ledger submits | mig | tests local/host | UI | perm file |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| modules/de-nghi-dieu-chuyen | business | bizcity.de-nghi-dieu-chuyen@0.1.0 (module) | @bizcity-module/de-nghi-dieu-chuyen@0.1.0 (private, —) | 11/11 | 2 | 4 | 0 | 6 | 6 | — | — | 2 | 2/0 | web/ 7 | yes |
| modules/doi-soat-qr | integration | bizcity.doi-soat-qr@0.1.0 (module) | @bizcity-module/doi-soat-qr@0.1.0 (private, —) | 6/6 | 3 | 3 | 0 | 6 | 2 | — | — | 2 | 0/0 | web/ 4 | yes |
| modules/hoa-don-dien-tu | integration | bizcity.hoa-don-dien-tu@0.2.0 (module) | @bizcity-module/hoa-don-dien-tu@0.1.0 (private, —) | 7/6 ⚠ +M1/+C0 | 3 | 2 | 0 | 7 | 1 | — | — | 2 | 1/0 | web/ 4 | yes |
| modules/loyalty | business | bizcity.loyalty@0.5.0 (module) | @bizcity-module/loyalty@0.1.0 (private, —) | 24/24 | 6 | 6 | 0 | 10 | 3 | — | — | 4 | 9/0 | web/ 19 | yes |
| modules/mua-hang | legacy_business | NONE | no package.json | —/0 | — | — | — | — | — | — | — | 0 | 0/15 | — + apps/web/src/screens/mua-hang.ts | yes |
| modules/nhan-su | business | bizcity.nhan-su@0.1.0 (module) | @bizcity-module/nhan-su@0.1.0 (private, —) | 173/173 | 28 | 39 | 46 | 13 | 5 | vn.tham-so-phap-ly | payroll manual_journal | 32 | 31/28 | web/ 91 + apps/web/src/screens/nhan-su.ts | yes |
| modules/nhap-ton-khoi-dau | platform_contribution | bizcity.nhap-ton-khoi-dau@0.1.0 (module) | @bizcity-module/nhap-ton-khoi-dau@0.1.0 (private, —) | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 1/0 | web/ 5 | — |
| modules/phan-quyen | platform_contribution | bizcity.phan-quyen@0.1.0 (module) | @bizcity-module/phan-quyen@0.1.0 (private, —) | 0/0 | 0 | 0 | 2 | 0 | 0 | — | — | 0 | 6/17 | web/ 26 | — |
| modules/phieu-ban | business | bizcity.phieu-ban@0.10.0 (module) | @bizcity-module/phieu-ban@0.1.0 (private, —) | 39/39 | 5 | 9 | 6 | 13 | 10 | — | sale sale_return transfer | 6 | 11/0 | web/ 8 | yes |
| modules/pos | business | bizcity.pos@0.11.0 (module) | @bizcity-module/pos@0.1.0 (private, —) | 145/144 ⚠ +M1/+C0 | 24 | 21 | 36 | 15 | 17 | — | sale sale_return manual_journal customer_payment | 30 | 68/5 | web/ 52 | yes |
| modules/thiet-lap | platform_contribution | bizcity.thiet-lap@0.1.0 (module) | @bizcity-module/thiet-lap@0.1.0 (private, —) | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 2/0 | web/ 7 | — |
| modules/thu-vien | platform_contribution | bizcity.thu-vien@0.1.0 (module) | @bizcity-module/thu-vien@0.1.0 (private, —) | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 1/6 | web/ 12 | — |
| modules/tra-cuu | platform_contribution | bizcity.tra-cuu@0.1.0 (module) | @bizcity-module/tra-cuu@0.1.0 (private, —) | 4/4 | 3 | 3 | 0 | 8 | 1 | — | — | 2 | 4/0 | web/ 8 + apps/web/src/screens/tra-cuu.ts | yes |
| modules/voucher | business | bizcity.voucher@0.2.0 (module) | @bizcity-module/voucher@0.1.0 (private, —) | 15/15 | 3 | 3 | 0 | 9 | 3 | — | — | 3 | 1/3 | web/ 4 | yes |
| modules/xuat-dieu-chinh | business | bizcity.xuat-dieu-chinh@0.1.0 (module) | @bizcity-module/xuat-dieu-chinh@0.1.0 (private, —) | 7/7 | 2 | 3 | 0 | 8 | 8 | — | stock_adjustment sale | 1 | 1/0 | web/ 8 | yes |
| phan-he/api | legacy_business | bizcity.api@0.1.0 (module) | no package.json | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 0/1 | — | — |
| phan-he/ban-hang | legacy_business | bizcity.ban-hang@0.1.0 (module) | no package.json | 2/0 ⚠ +M2/+C0 | 0 | 32 | 0 | 2 | 1 | — | — | 0 | 0/1 | — + apps/web/src/screens/ban-hang.ts | yes |
| phan-he/he-thong | legacy_business | bizcity.he-thong@0.1.0 (module) | no package.json | 0/0 | 0 | 62 | 0 | 0 | 0 | — | — | 0 | 0/0 | — + apps/web/src/screens/he-thong.ts | yes |
| phan-he/ke-toan | legacy_business | bizcity.ke-toan@0.1.0 (module) | no package.json | 38/37 ⚠ +M16/+C15 | 7 | 211 | 0 | 5 | 3 | — | — | 0 | 0/0 | — | yes |
| phan-he/kho | legacy_business | bizcity.kho@0.1.0 (module) | no package.json | 28/23 ⚠ +M7/+C2 | 0 | 45 | 0 | 3 | 0 | — | — | 0 | 0/0 | — + apps/web/src/screens/kho.ts | yes |
| phan-he/mua-hang | legacy_business | bizcity.mua-hang@0.1.0 (module) | no package.json | 104/93 ⚠ +M17/+C6 | 12 | 90 | 1 | 6 | 0 | — | purchase purchase_return stock_adjustment | 0 | 0/15 | — + apps/web/src/screens/mua-hang.ts | yes |
| phan-he/quy | legacy_business | bizcity.quy@0.1.0 (module) | no package.json | 12/7 ⚠ +M5/+C0 | 2 | 63 | 0 | 6 | 0 | — | — | 0 | 0/3 | — | yes |
| phan-he/tai-san | legacy_business | bizcity.tai-san@0.1.0 (module) | no package.json | 0/0 | 6 | 23 | 0 | 1 | 0 | — | — | 0 | 0/0 | — | yes |
| phan-he/thue | legacy_business | bizcity.thue@0.1.0 (module) | no package.json | 12/12 | 6 | 32 | 0 | 2 | 3 | — | — | 0 | 0/0 | — + apps/web/src/screens/thue.ts | yes |
| addins/excel-export | integration | bizcity.excel-export@1.0.0 (addin) | no package.json | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 0/1 | — | — |
| addins/spreadsheet-ai | integration | bizcity.spreadsheet-ai@0.1.0 (addin) | no package.json | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 0/0 | — | — |
| addins/tro-ly | integration | bizcity.tro-ly@0.1.0 (addin) | no package.json | 0/6 ⚠ +M0/+C6 | 0 | 0 | 0 | 1 | 0 | — | transfer stock_adjustment cash_transfer | 0 | 0/1 | — | — |
| ung-dung/tgs-wp | integration | tgs.tgs-wp@0.2.2 (app) | no package.json | 0/0 | 0 | 0 | 0 | 0 | 0 | — | — | 0 | 0/0 | — | — |

Kind reasons:

- modules/de-nghi-dieu-chuyen: own schema + actions for a business process
- modules/doi-soat-qr: wraps an external provider (e-invoice / bank QR reconciliation)
- modules/hoa-don-dien-tu: wraps an external provider (e-invoice / bank QR reconciliation)
- modules/loyalty: own schema + actions for a business process
- modules/mua-hang: no root manifest; only a domain/ folder
- modules/nhan-su: own schema + actions for a business process
- modules/nhap-ton-khoi-dau: no actions/tables in manifest; UI/setup contribution to the host
- modules/phan-quyen: no actions/tables in manifest; UI/setup contribution to the host
- modules/phieu-ban: own schema + actions for a business process
- modules/pos: own schema + actions for a business process
- modules/thiet-lap: no actions/tables in manifest; UI/setup contribution to the host
- modules/thu-vien: no actions/tables in manifest; UI/setup contribution to the host
- modules/tra-cuu: host/lookup surface with 4 actions
- modules/voucher: own schema + actions for a business process
- modules/xuat-dieu-chinh: own schema + actions for a business process
- phan-he/api: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/ban-hang: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/he-thong: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/ke-toan: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/kho: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/mua-hang: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/quy: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/tai-san: business area inside the host apps/api/src/phan-he (not a separate package)
- phan-he/thue: business area inside the host apps/api/src/phan-he (not a separate package)
- addins/excel-export: add-in under apps/api/src/addins (manifest kind=addin), host-internal
- addins/spreadsheet-ai: add-in under apps/api/src/addins (manifest kind=addin), host-internal
- addins/tro-ly: add-in under apps/api/src/addins (manifest kind=addin), host-internal
- ung-dung/tgs-wp: app adapter (manifest kind=app) for an external system

## Manifest ↔ code action mismatches

Code actions = `defineAction({ id: '…' })` found under the module folder (regex). A host-registered action outside the folder counts as "only in manifest".

- **modules/hoa-don-dien-tu**: only in manifest 1 (hoa-don-dien-tu.secrets.read); only in code 0 ()
- **modules/pos**: only in manifest 1 (pos.report.data-completeness); only in code 0 ()
- **phan-he/ban-hang**: only in manifest 2 (ban-hang.cash-movement.list, ban-hang.cash-fund.get); only in code 0 ()
- **phan-he/ke-toan**: only in manifest 16 (ke-toan.desk.open, ke-toan.desk.my-tasks, ke-toan.desk.scope, ke-toan.desk.layout-get, ke-toan.desk.layout-save, ke-toan.desk.hide, ke-toan.phan-bo.chay-thu, ke-toan.phan-bo.giai-trinh, …); only in code 15 (ke-toan.store-day.close, ke-toan.store-day.reopen, ke-toan.store-day.transfer, ke-toan.store-day.get, ke-toan.store-day.transfer-get, ke-toan.consolidation-run.prepare, ke-toan.consolidation-run.recalculate, ke-toan.consolidation-run.submit, …)
- **phan-he/kho**: only in manifest 7 (kho.stock-count.create, kho.stock-count.update, kho.stock-count.record, kho.stock-count.unrecord, kho.stock-count.verify, kho.stock-count.decide, kho.stock-count.undecide); only in code 2 (kho.transfer.return, kho.transfer.settle)
- **phan-he/mua-hang**: only in manifest 17 (mua-hang.transfer-request.done, mua-hang.transfer-request.cancel, mua-hang.transfer-request.reopen, mua-hang.policy.create, mua-hang.policy.update, mua-hang.purchase.contract-application-submit, mua-hang.purchase.contract-application-approve, mua-hang.purchase.contract-application-reject, …); only in code 6 (mua-hang.purchase.documents-step, mua-hang.policy.comment, mua-hang.policy.lifecycle, mua-hang.purchase.settings.approval, mua-hang.purchase.contract-term-template-save, mua-hang.transfer-schedule.save)
- **phan-he/quy**: only in manifest 5 (quy.payment-request.submit, quy.payment-request.approve, quy.payment-request.reject, quy.payment-request.cancel, quy.payment-request.pay); only in code 0 ()
- **addins/tro-ly**: only in manifest 0 (); only in code 6 (tro-ly.knowledge.create, tro-ly.knowledge.update, tro-ly.knowledge.delete, tro-ly.knowledge.import, tro-ly.image.upload, tro-ly.posting.simulate)

## Notes

- License: every modules/* package.json has `license` = —; all are `private: true` ⇒ not publishable as-is (PM-01 input).
- Workflow declarations live in the host permission registry, not the module: `modules/phan-quyen/permissions/<key>.json › groups[].workflow` (nhan-su: 8 groups with workflow: bank-account, termination, timesheet, leave-request, payroll, bonus, payment-order, contractor-payroll).
- Host screens: `apps/web/src/screens/<area>.ts` are per menu area (ban-hang, kho, mua-hang, nhan-su, tra-cuu, …), not per module; the "hostScreen" column only matches a file with the module key.
- Host tests are matched by file name prefix `apps/api/test/<key>*.test.ts`; tests for a module under another name are not counted.

## Verification of flagged mismatches (manual)

- `modules/hoa-don-dien-tu` "only in manifest" `hoa-don-dien-tu.secrets.read`: generated by core `defineModule` from `secrets[]` (`modules/hoa-don-dien-tu/api/index.ts:3`) — not a defect.
- `modules/pos` "only in manifest" `pos.report.data-completeness`: defined at `modules/pos/api/data-completeness.ts:34`; the scan's regex allows 40 chars between `defineAction({` and `id:` — false positive.
- phan-he mismatches (ke-toan, kho, mua-hang, quy, ban-hang) and addins/tro-ly "only in code": host areas register actions differently (host route files outside the folder, wrappers); NOT verified one by one → UNKNOWN.
- `modules/mua-hang`: package.json sits in `domain/`, not the module root → package columns empty; its `@ketoan/contracts` dependency is declared there.
