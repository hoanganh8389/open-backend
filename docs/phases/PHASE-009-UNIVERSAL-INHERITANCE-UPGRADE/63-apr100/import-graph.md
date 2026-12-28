# APR100 · Import graph and data boundary

Source: open-ketoan origin/main f41037403c1aeba479d30d7090415ef4a8c2efcf. Static regex scan of `from '…'`, `import('…')`, `require('…')` and SQL `INSERT INTO / UPDATE / DELETE FROM / FROM / JOIN <schema>.<table>` plus kysely `insertInto/updateTable/deleteFrom/selectFrom('…')`. Test files excluded from counts. Groups: `bizcity_public` (allowed), `npm_declared` (in the module package.json), `npm_undeclared` (resolved only through workspace hoisting), `ketoan` / `ketoan_undeclared` / `ketoan_deep` (@ketoan/* package, root vs deep path; *_undeclared = not in package.json), `relative_into_apps` (relative path leaving the module into apps/*), `host_alias`.

Limits: unqualified kysely table names (legacy phan-he) are classed `foreign_or_unqualified` because they live in the host public schema; SQL built from string fragments may be missed.

## Ranking (lowest coupling first)

| # | module | kind | score | ext import edges | @ketoan/* edges | into apps/* | npm undeclared | foreign tables W / R | own tables not in data.tables | undeclared read views |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ung-dung/tgs-wp | integration | 0 | 0 | 0 | 0 | 0 | 0 / 0 | 0 | 0 |
| 2 | modules/hoa-don-dien-tu | integration | 1 | 1 | 1 | 0 | 0 | 0 / 0 | 0 | 0 |
| 3 | modules/nhap-ton-khoi-dau | platform_contribution | 1 | 1 | 1 | 0 | 0 | 0 / 0 | 0 | 0 |
| 4 | modules/voucher | business | 1 | 1 | 1 | 0 | 0 | 0 / 0 | 0 | 0 |
| 5 | phan-he/api | legacy_business | 1 | 1 | 0 | 1 | 0 | 0 / 0 | 0 | 0 |
| 6 | phan-he/he-thong | legacy_business | 1 | 1 | 0 | 1 | 0 | 0 / 0 | 0 | 0 |
| 7 | modules/de-nghi-dieu-chuyen | business | 2 | 2 | 2 | 0 | 0 | 0 / 0 | 0 | 0 |
| 8 | modules/thiet-lap | platform_contribution | 2 | 2 | 2 | 0 | 0 | 0 / 0 | 0 | 0 |
| 9 | modules/doi-soat-qr | integration | 3 | 3 | 3 | 0 | 0 | 0 / 0 | 0 | 0 |
| 10 | modules/tra-cuu | platform_contribution | 3 | 3 | 3 | 0 | 0 | 0 / 0 | 0 | 0 |
| 11 | modules/xuat-dieu-chinh | business | 3 | 3 | 3 | 0 | 0 | 0 / 0 | 0 | 0 |
| 12 | modules/mua-hang | legacy_business | 4 | 4 | 4 | 0 | 0 | 0 / 0 | 0 | 0 |
| 13 | addins/spreadsheet-ai | integration | 6 | 6 | 0 | 4 | 2 | 0 / 0 | 0 | 0 |
| 14 | modules/phieu-ban | business | 7 | 7 | 7 | 0 | 0 | 0 / 0 | 0 | 0 |
| 15 | phan-he/tai-san | legacy_business | 7 | 7 | 0 | 6 | 1 | 0 / 0 | 0 | 0 |
| 16 | modules/thu-vien | platform_contribution | 8 | 8 | 8 | 0 | 0 | 0 / 0 | 0 | 0 |
| 17 | addins/excel-export | integration | 8 | 8 | 1 | 4 | 3 | 0 / 0 | 0 | 0 |
| 18 | addins/tro-ly | integration | 13 | 11 | 1 | 7 | 3 | 0 / 2 | 0 | 0 |
| 19 | modules/phan-quyen | platform_contribution | 15 | 15 | 15 | 0 | 0 | 0 / 0 | 0 | 0 |
| 20 | modules/loyalty | business | 19 | 19 | 9 | 0 | 10 | 0 / 0 | 0 | 0 |
| 21 | phan-he/ban-hang | legacy_business | 19 | 19 | 1 | 12 | 6 | 0 / 0 | 0 | 0 |
| 22 | phan-he/quy | legacy_business | 38 | 26 | 3 | 18 | 5 | 1 / 7 | 0 | 0 |
| 23 | phan-he/kho | legacy_business | 68 | 68 | 5 | 42 | 21 | 0 / 0 | 0 | 0 |
| 24 | modules/nhan-su | business | 69 | 64 | 64 | 0 | 0 | 0 / 0 | 5 | 0 |
| 25 | modules/pos | business | 83 | 74 | 39 | 0 | 35 | 0 / 0 | 9 | 0 |
| 26 | phan-he/thue | legacy_business | 91 | 51 | 3 | 33 | 15 | 6 / 10 | 0 | 0 |
| 27 | phan-he/ke-toan | legacy_business | 202 | 179 | 20 | 100 | 59 | 2 / 11 | 0 | 2 |
| 28 | phan-he/mua-hang | legacy_business | 367 | 236 | 12 | 150 | 74 | 18 / 39 | 0 | 2 |

## Detail per module

### ung-dung/tgs-wp (integration, score 0)

- import groups: none; dynamic/require: 0
- read views used: —

### modules/hoa-don-dien-tu (integration, score 1)

- import groups: bizcity_public 10, npm_declared 1, ketoan 1; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×1
- sample edges: `modules/hoa-don-dien-tu/web/screens/HoaDonDienTuPage.tsx:13 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.branches

### modules/nhap-ton-khoi-dau (platform_contribution, score 1)

- import groups: bizcity_public 2, npm_declared 1, ketoan 1; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×1
- sample edges: `modules/nhap-ton-khoi-dau/web/screens/NhapTonPage.tsx:12 → @ketoan/ui-kit (ketoan)`
- read views used: —

### modules/voucher (business, score 1)

- import groups: bizcity_public 22, npm_declared 1, ketoan 1; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×1
- sample edges: `modules/voucher/web/screens/VoucherPage.tsx:18 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.products, bizcity_read.payment_methods, bizcity_read.partners

### phan-he/api (legacy_business, score 1)

- import groups: relative_into_apps 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/phan-he/types.js` ×1
- sample edges: `apps/api/src/phan-he/api/index.ts:11 → apps/api/src/phan-he/types.js (relative_into_apps)`
- read views used: —

### phan-he/he-thong (legacy_business, score 1)

- import groups: relative_into_apps 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/phan-he/types.js` ×1
- sample edges: `apps/api/src/phan-he/he-thong/index.ts:3 → apps/api/src/phan-he/types.js (relative_into_apps)`
- read views used: —

### modules/de-nghi-dieu-chuyen (business, score 2)

- import groups: bizcity_public 15, npm_declared 2, ketoan 2; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×2
- sample edges: `modules/de-nghi-dieu-chuyen/web/screens/DeNghiForm.tsx:9 → @ketoan/ui-kit (ketoan)`; `modules/de-nghi-dieu-chuyen/web/screens/DeNghiPage.tsx:10 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.branches, bizcity_read.warehouses, bizcity_read.products, bizcity_read.stock_on_hand, bizcity_read.lot_on_hand, bizcity_read.partners

### modules/thiet-lap (platform_contribution, score 2)

- import groups: bizcity_public 2, npm_declared 2, ketoan 2; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×2
- sample edges: `modules/thiet-lap/web/screens/DonViCongNoPage.tsx:6 → @ketoan/ui-kit (ketoan)`; `modules/thiet-lap/web/screens/ThietLapPage.tsx:8 → @ketoan/ui-kit (ketoan)`
- read views used: —

### modules/doi-soat-qr (integration, score 3)

- import groups: bizcity_public 10, ketoan_undeclared 2, npm_declared 1, ketoan 1; dynamic/require: 0
- external targets: `ketoan_undeclared @ketoan/ledger-port` ×2, `ketoan @ketoan/ui-kit` ×1
- sample edges: `modules/doi-soat-qr/api/actions/batch-cancel.ts:3 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/doi-soat-qr/api/actions/batch-save.ts:3 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/doi-soat-qr/web/screens/DoiSoatPage.tsx:8 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.money_in_transit

### modules/tra-cuu (platform_contribution, score 3)

- import groups: bizcity_public 9, npm_declared 3, ketoan 3; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×3
- sample edges: `modules/tra-cuu/web/screens/KiemSoatNoiBoPage.tsx:13 → @ketoan/ui-kit (ketoan)`; `modules/tra-cuu/web/screens/TraChinhSachPage.tsx:7 → @ketoan/ui-kit (ketoan)`; `modules/tra-cuu/web/screens/TrungTamKiemSoat.tsx:8 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.transfer_pending_lines

### modules/xuat-dieu-chinh (business, score 3)

- import groups: bizcity_public 12, ketoan 3, npm_declared 2; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×2, `ketoan @ketoan/ledger-port` ×1
- sample edges: `modules/xuat-dieu-chinh/api/service.ts:16 → @ketoan/ledger-port (ketoan)`; `modules/xuat-dieu-chinh/web/screens/PhieuXuatForm.tsx:12 → @ketoan/ui-kit (ketoan)`; `modules/xuat-dieu-chinh/web/screens/XuatDieuChinhPage.tsx:10 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.branches, bizcity_read.warehouses, bizcity_read.products, bizcity_read.branch_prices, bizcity_read.tax_codes, bizcity_read.stock_on_hand, bizcity_read.partners, bizcity_read.monthly_unit_costs

### modules/mua-hang (legacy_business, score 4)

- import groups: ketoan_undeclared 4; dynamic/require: 0
- external targets: `ketoan_undeclared @ketoan/contracts` ×4
- sample edges: `modules/mua-hang/domain/src/engine.ts:19 → @ketoan/contracts (ketoan_undeclared)`; `modules/mua-hang/domain/src/ke-hoach-hop-dong.ts:3 → @ketoan/contracts (ketoan_undeclared)`; `modules/mua-hang/domain/src/so-sanh-gia.ts:12 → @ketoan/contracts (ketoan_undeclared)`; `modules/mua-hang/domain/src/thuong-mai.ts:9 → @ketoan/contracts (ketoan_undeclared)`
- read views used: —

### addins/spreadsheet-ai (integration, score 6)

- import groups: npm_undeclared 2, relative_into_apps 4; dynamic/require: 0
- external targets: `npm_undeclared zod` ×1, `npm_undeclared fastify-type-provider-zod` ×1, `relative_into_apps apps/api/src/core/addins.js` ×1, `relative_into_apps apps/api/src/core/auth.js` ×1, `relative_into_apps apps/api/src/core/http.js` ×1, `relative_into_apps apps/api/src/core/actions.js` ×1
- sample edges: `apps/api/src/addins/spreadsheet-ai/index.ts:12 → zod (npm_undeclared)`; `apps/api/src/addins/spreadsheet-ai/index.ts:13 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/addins/spreadsheet-ai/index.ts:14 → apps/api/src/core/addins.js (relative_into_apps)`; `apps/api/src/addins/spreadsheet-ai/index.ts:15 → apps/api/src/core/auth.js (relative_into_apps)`; `apps/api/src/addins/spreadsheet-ai/index.ts:16 → apps/api/src/core/http.js (relative_into_apps)`; `apps/api/src/addins/spreadsheet-ai/index.ts:17 → apps/api/src/core/actions.js (relative_into_apps)`
- read views used: —

### modules/phieu-ban (business, score 7)

- import groups: bizcity_public 54, ketoan 7, npm_declared 3; dynamic/require: 0
- external targets: `ketoan @ketoan/ledger-port` ×4, `ketoan @ketoan/ui-kit` ×3
- sample edges: `modules/phieu-ban/api/diem.ts:12 → @ketoan/ledger-port (ketoan)`; `modules/phieu-ban/api/order-service.ts:44 → @ketoan/ledger-port (ketoan)`; `modules/phieu-ban/api/service.ts:29 → @ketoan/ledger-port (ketoan)`; `modules/phieu-ban/api/ship-thu-ho.ts:11 → @ketoan/ledger-port (ketoan)`; `modules/phieu-ban/web/screens/DonDatHangPage.tsx:18 → @ketoan/ui-kit (ketoan)`; `modules/phieu-ban/web/screens/LapChuyenKhoDialog.tsx:15 → @ketoan/ui-kit (ketoan)`
- read views used: bizcity_read.products, bizcity_read.branch_prices, bizcity_read.stock_on_hand_z, bizcity_read.partners, bizcity_read.warehouses, bizcity_read.stock_on_hand, bizcity_read.branches, bizcity_read.item_kinds, bizcity_read.tax_codes, bizcity_read.payment_methods

### phan-he/tai-san (legacy_business, score 7)

- import groups: relative_into_apps 6, npm_undeclared 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/modules/assets` ×2, `relative_into_apps apps/api/src/phan-he/types.js` ×1, `relative_into_apps apps/api/src/phan-he/loi.js` ×1, `npm_undeclared kysely` ×1, `relative_into_apps apps/api/src/db/client.js` ×1, `relative_into_apps apps/api/src/modules/access` ×1
- sample edges: `apps/api/src/phan-he/tai-san/index.ts:3 → apps/api/src/phan-he/types.js (relative_into_apps)`; `apps/api/src/phan-he/tai-san/index.ts:4 → apps/api/src/phan-he/loi.js (relative_into_apps)`; `apps/api/src/phan-he/tai-san/index.ts:5 → apps/api/src/modules/assets/asset.routes.js (relative_into_apps)`; `apps/api/src/phan-he/tai-san/index.ts:6 → apps/api/src/modules/assets/asset-plan.js (relative_into_apps)`; `apps/api/src/phan-he/tai-san/index.ts:7 → kysely (npm_undeclared)`; `apps/api/src/phan-he/tai-san/index.ts:8 → apps/api/src/db/client.js (relative_into_apps)`
- read views used: —

### modules/thu-vien (platform_contribution, score 8)

- import groups: bizcity_public 2, npm_declared 5, ketoan 8; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×8
- sample edges: `modules/thu-vien/web/screens/CanCuPanel.tsx:7 → @ketoan/ui-kit (ketoan)`; `modules/thu-vien/web/screens/CauHinhPanel.tsx:8 → @ketoan/ui-kit (ketoan)`; `modules/thu-vien/web/screens/DetailView.tsx:6 → @ketoan/ui-kit (ketoan)`; `modules/thu-vien/web/screens/DeXuatPanel.tsx:6 → @ketoan/ui-kit (ketoan)`; `modules/thu-vien/web/screens/KhoThuVienPage.tsx:7 → @ketoan/ui-kit (ketoan)`; `modules/thu-vien/web/screens/ListTab.tsx:2 → @ketoan/ui-kit (ketoan)`
- read views used: —

### addins/excel-export (integration, score 8)

- import groups: npm_undeclared 3, relative_into_apps 4, ketoan_undeclared 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/core/errors.js` ×2, `npm_undeclared zod` ×1, `npm_undeclared fastify-type-provider-zod` ×1, `relative_into_apps apps/api/src/core/addins.js` ×1, `relative_into_apps apps/api/src/core/auth.js` ×1, `npm_undeclared fastify` ×1, `ketoan_undeclared @ketoan/contracts` ×1
- sample edges: `apps/api/src/addins/excel-export/index.ts:15 → zod (npm_undeclared)`; `apps/api/src/addins/excel-export/index.ts:16 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/addins/excel-export/index.ts:17 → apps/api/src/core/addins.js (relative_into_apps)`; `apps/api/src/addins/excel-export/index.ts:19 → apps/api/src/core/auth.js (relative_into_apps)`; `apps/api/src/addins/excel-export/index.ts:20 → apps/api/src/core/errors.js (relative_into_apps)`; `apps/api/src/addins/excel-export/index.ts:21 → apps/api/src/core/errors.js (relative_into_apps)`
- read views used: —

### addins/tro-ly (integration, score 13)

- import groups: npm_undeclared 3, ketoan_undeclared 1, relative_into_apps 7, bizcity_public 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/core/errors.js` ×2, `npm_undeclared zod` ×1, `npm_undeclared kysely` ×1, `npm_undeclared fastify-type-provider-zod` ×1, `ketoan_undeclared @ketoan/contracts` ×1, `relative_into_apps apps/api/src/core/addins.js` ×1, `relative_into_apps apps/api/src/core/auth.js` ×1, `relative_into_apps apps/api/src/core/http.js` ×1, `relative_into_apps apps/api/src/db/client.js` ×1, `relative_into_apps apps/api/src/kernel/public.js` ×1
- sample edges: `apps/api/src/addins/tro-ly/index.ts:23 → zod (npm_undeclared)`; `apps/api/src/addins/tro-ly/index.ts:24 → kysely (npm_undeclared)`; `apps/api/src/addins/tro-ly/index.ts:25 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/addins/tro-ly/index.ts:26 → @ketoan/contracts (ketoan_undeclared)`; `apps/api/src/addins/tro-ly/index.ts:27 → apps/api/src/core/addins.js (relative_into_apps)`; `apps/api/src/addins/tro-ly/index.ts:28 → apps/api/src/core/errors.js (relative_into_apps)`
- read views used: —
- foreign tables read: 2 distinct (sample: tax_codes, accounting_events)

### modules/phan-quyen (platform_contribution, score 15)

- import groups: bizcity_public 2, ketoan 15, npm_declared 13; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×15
- sample edges: `modules/phan-quyen/web/lib/permission-rows.tsx:10 → @ketoan/ui-kit (ketoan)`; `modules/phan-quyen/web/screens/CaiDatPhanQuyen.tsx:4 → @ketoan/ui-kit (ketoan)`; `modules/phan-quyen/web/screens/DanhMucQuyenTab.tsx:10 → @ketoan/ui-kit (ketoan)`; `modules/phan-quyen/web/screens/NhatKyTab.tsx:9 → @ketoan/ui-kit (ketoan)`; `modules/phan-quyen/web/screens/NutChung.tsx:4 → @ketoan/ui-kit (ketoan)`; `modules/phan-quyen/web/screens/PhanQuyenPage.tsx:6 → @ketoan/ui-kit (ketoan)`
- read views used: —

### modules/loyalty (business, score 19)

- import groups: bizcity_public 36, ketoan_undeclared 9, npm_undeclared 10; dynamic/require: 0
- external targets: `npm_undeclared react` ×10, `ketoan_undeclared @ketoan/ui-kit` ×9
- sample edges: `modules/loyalty/web/screens/diem/ApDungCho.tsx:8 → @ketoan/ui-kit (ketoan_undeclared)`; `modules/loyalty/web/screens/diem/CaiDatTab.tsx:7 → react (npm_undeclared)`; `modules/loyalty/web/screens/diem/CaiDatTab.tsx:10 → @ketoan/ui-kit (ketoan_undeclared)`; `modules/loyalty/web/screens/diem/ChuongTrinhModal.tsx:10 → react (npm_undeclared)`; `modules/loyalty/web/screens/diem/ChuongTrinhModal.tsx:11 → @ketoan/ui-kit (ketoan_undeclared)`; `modules/loyalty/web/screens/diem/ChuongTrinhTab.tsx:8 → react (npm_undeclared)`
- read views used: bizcity_read.products, bizcity_read.branches, bizcity_read.partners

### phan-he/ban-hang (legacy_business, score 19)

- import groups: npm_undeclared 6, ketoan_undeclared 1, relative_into_apps 12, bizcity_public 1; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/modules/sales` ×4, `npm_undeclared fastify` ×2, `npm_undeclared kysely` ×2, `relative_into_apps apps/api/src/db/client.js` ×2, `relative_into_apps apps/api/src/core/auth.js` ×2, `relative_into_apps apps/api/src/core/http.js` ×2, `npm_undeclared fastify-type-provider-zod` ×1, `npm_undeclared zod` ×1, `ketoan_undeclared @ketoan/contracts` ×1, `relative_into_apps apps/api/src/phan-he/types.js` ×1, `relative_into_apps apps/api/src/phan-he/loi.js` ×1
- sample edges: `apps/api/src/phan-he/ban-hang/gross-profit.ts:11 → fastify (npm_undeclared)`; `apps/api/src/phan-he/ban-hang/gross-profit.ts:12 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/phan-he/ban-hang/gross-profit.ts:13 → zod (npm_undeclared)`; `apps/api/src/phan-he/ban-hang/gross-profit.ts:14 → kysely (npm_undeclared)`; `apps/api/src/phan-he/ban-hang/gross-profit.ts:15 → @ketoan/contracts (ketoan_undeclared)`; `apps/api/src/phan-he/ban-hang/gross-profit.ts:16 → apps/api/src/db/client.js (relative_into_apps)`
- read views used: —

### phan-he/quy (legacy_business, score 38)

- import groups: npm_undeclared 5, bizcity_public 4, ketoan_undeclared 3, relative_into_apps 18; dynamic/require: 0
- external targets: `ketoan_undeclared @ketoan/contracts` ×3, `relative_into_apps apps/api/src/modules/access` ×3, `relative_into_apps apps/api/src/kernel/public.js` ×3, `npm_undeclared fastify` ×2, `npm_undeclared zod` ×2, `relative_into_apps apps/api/src/db/client.js` ×2, `relative_into_apps apps/api/src/core/http.js` ×2, `relative_into_apps apps/api/src/core/errors.js` ×2, `npm_undeclared kysely` ×1, `relative_into_apps apps/api/src/core/auth.js` ×1, `relative_into_apps apps/api/src/core/date-rules.js` ×1, `relative_into_apps apps/api/src/phan-he/types.js` ×1, `relative_into_apps apps/api/src/phan-he/loi.js` ×1, `relative_into_apps apps/api/src/core/actions.js` ×1
- sample edges: `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:20 → fastify (npm_undeclared)`; `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:21 → zod (npm_undeclared)`; `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:22 → kysely (npm_undeclared)`; `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:25 → @ketoan/contracts (ketoan_undeclared)`; `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:26 → apps/api/src/db/client.js (relative_into_apps)`; `apps/api/src/phan-he/quy/chuyen-tien-noi-bo.ts:27 → apps/api/src/core/auth.js (relative_into_apps)`
- read views used: —
- foreign tables written: payment_requests (e.g. `apps/api/src/phan-he/quy/payment-requests/payment-request.routes.ts:203 payment_requests`; `apps/api/src/phan-he/quy/payment-requests/payment-request.routes.ts:238 payment_requests`; `apps/api/src/phan-he/quy/payment-requests/payment-request.routes.ts:257 payment_requests`)
- foreign tables read: 7 distinct (sample: dimensions, partners, branches, debt_items, accounts, contract_schedules, payment_requests)

### phan-he/kho (legacy_business, score 68)

- import groups: relative_into_apps 42, bizcity_public 13, npm_undeclared 21, ketoan_undeclared 5; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/modules/access` ×7, `npm_undeclared kysely` ×6, `relative_into_apps apps/api/src/db/client.js` ×6, `relative_into_apps apps/api/src/core/auth.js` ×6, `npm_undeclared fastify` ×5, `npm_undeclared fastify-type-provider-zod` ×5, `npm_undeclared zod` ×5, `ketoan_undeclared @ketoan/contracts` ×5, `relative_into_apps apps/api/src/core/http.js` ×5, `relative_into_apps apps/api/src/core/errors.js` ×4, `relative_into_apps apps/api/src/core/actions.js` ×3, `relative_into_apps apps/api/src/kernel/public.js` ×3, `relative_into_apps apps/api/src/phan-he/types.js` ×1, `relative_into_apps apps/api/src/phan-he/loi.js` ×1
- sample edges: `apps/api/src/phan-he/kho/index.ts:4 → apps/api/src/phan-he/types.js (relative_into_apps)`; `apps/api/src/phan-he/kho/index.ts:5 → apps/api/src/phan-he/loi.js (relative_into_apps)`; `apps/api/src/phan-he/kho/kiem-ke.ts:25 → fastify (npm_undeclared)`; `apps/api/src/phan-he/kho/kiem-ke.ts:26 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/phan-he/kho/kiem-ke.ts:27 → zod (npm_undeclared)`; `apps/api/src/phan-he/kho/kiem-ke.ts:28 → kysely (npm_undeclared)`
- read views used: —

### modules/nhan-su (business, score 69)

- import groups: bizcity_public 239, ketoan_undeclared 9, ketoan 55, npm_declared 52; dynamic/require: 0
- external targets: `ketoan @ketoan/ui-kit` ×55, `ketoan_undeclared @ketoan/ledger-port` ×9
- sample edges: `modules/nhan-su/api/bao-cao.ts:10 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/nhan-su/api/bao-hiem.ts:15 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/nhan-su/api/c12.ts:11 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/nhan-su/api/chi-luong.ts:17 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/nhan-su/api/duyet-luong.ts:16 → @ketoan/ledger-port (ketoan_undeclared)`; `modules/nhan-su/api/lenh-chi.ts:15 → @ketoan/ledger-port (ketoan_undeclared)`
- read views used: bizcity_read.partners, bizcity_read.branches, bizcity_read.ledger_entries, bizcity_read.ledger_lines, bizcity_read.dimensions
- own-schema tables used but missing from manifest data.tables: mod_nhan_su.insurance_notices, mod_nhan_su.payroll_cost_splits, mod_nhan_su.pit_certificates, mod_nhan_su.pit_declaration_openings, mod_nhan_su.insurance_benefits

### modules/pos (business, score 83)

- import groups: bizcity_public 168, ketoan 4, npm_undeclared 35, ketoan_undeclared 35; dynamic/require: 0
- external targets: `npm_undeclared react` ×35, `ketoan_undeclared @ketoan/ui-kit` ×35, `ketoan @ketoan/ledger-port` ×4
- sample edges: `modules/pos/api/actions/report-promo-cost.ts:17 → @ketoan/ledger-port (ketoan)`; `modules/pos/api/debt.ts:16 → @ketoan/ledger-port (ketoan)`; `modules/pos/api/ghi-so.ts:15 → @ketoan/ledger-port (ketoan)`; `modules/pos/api/store-alerts.ts:17 → @ketoan/ledger-port (ketoan)`; `modules/pos/web/lib.tsx:2 → react (npm_undeclared)`; `modules/pos/web/lib.tsx:3 → @ketoan/ui-kit (ketoan_undeclared)`
- read views used: bizcity_read.warehouses, bizcity_read.products, bizcity_read.stock_on_hand, bizcity_read.branches, bizcity_read.branch_prices, bizcity_read.unit_names, bizcity_read.tax_codes, bizcity_read.stock_on_hand_z, bizcity_read.item_kinds, bizcity_read.partners, bizcity_read.cash_transfers, bizcity_read.stock_moves, bizcity_read.lot_on_hand, bizcity_read.monthly_unit_costs, bizcity_read.payment_methods, bizcity_read.item_groups, bizcity_read.document_lots
- own-schema tables used but missing from manifest data.tables: mod_pos.online_orders, mod_pos.online_complaints, mod_pos.online_requests, mod_pos.einvoice_holds, mod_pos.debt_collections, mod_pos.online_order_events, mod_pos.online_files, mod_pos.online_messages, mod_pos.online_auto_assign

### phan-he/thue (legacy_business, score 91)

- import groups: npm_undeclared 15, ketoan_undeclared 2, relative_into_apps 33, ketoan_deep_undeclared 1, bizcity_public 5; dynamic/require: 0
- external targets: `relative_into_apps apps/api/src/core/auth.js` ×8, `npm_undeclared kysely` ×6, `relative_into_apps apps/api/src/db/client.js` ×6, `relative_into_apps apps/api/src/core/errors.js` ×5, `relative_into_apps apps/api/src/core/audit.js` ×4, `npm_undeclared fastify` ×3, `npm_undeclared fastify-type-provider-zod` ×3, `npm_undeclared zod` ×3, `relative_into_apps apps/api/src/core/http.js` ×3, `ketoan_undeclared @ketoan/contracts` ×2, `relative_into_apps apps/api/src/modules/access` ×2, `relative_into_apps apps/api/src/core/actions.js` ×2, `ketoan_deep_undeclared @ketoan/legacy/masterdata/catalog-ensure` ×1, `relative_into_apps apps/api/src/modules/reference-documents` ×1
- sample edges: `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:17 → fastify (npm_undeclared)`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:18 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:19 → zod (npm_undeclared)`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:20 → kysely (npm_undeclared)`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:24 → @ketoan/contracts (ketoan_undeclared)`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:25 → apps/api/src/db/client.js (relative_into_apps)`
- read views used: bizcity_read.ledger_entries, bizcity_read.ledger_lines, bizcity_read.ledger_balances_daily
- foreign tables written: authority_invoices, risky_taxpayers, cit_returns, taxpayer_profiles, long_term_balances, vat_returns (e.g. `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:194 authority_invoices`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:241 authority_invoices`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:260 authority_invoices`; `apps/api/src/phan-he/thue/authority-invoices/authority-invoice.routes.ts:278 risky_taxpayers`)
- foreign tables read: 10 distinct (sample: authority_invoices, risky_taxpayers, branches, product_units, products, cit_returns, taxpayer_profiles, tenants, partners, vat_returns)

### phan-he/ke-toan (legacy_business, score 202)

- import groups: npm_undeclared 59, relative_into_apps 100, ketoan_undeclared 20, bizcity_public 15; dynamic/require: 2
- external targets: `relative_into_apps apps/api/src/db/client.js` ×29, `npm_undeclared kysely` ×25, `relative_into_apps apps/api/src/core/auth.js` ×17, `ketoan_undeclared @ketoan/contracts` ×17, `npm_undeclared zod` ×13, `relative_into_apps apps/api/src/core/errors.js` ×13, `npm_undeclared fastify` ×11, `npm_undeclared fastify-type-provider-zod` ×10, `relative_into_apps apps/api/src/core/http.js` ×10, `relative_into_apps apps/api/src/modules/access` ×9, `relative_into_apps apps/api/src/kernel/public.js` ×8, `relative_into_apps apps/api/src/core/audit.js` ×5, `ketoan_undeclared @ketoan/kernel` ×3, `relative_into_apps apps/api/src/core/events.js` ×2
- sample edges: `apps/api/src/phan-he/ke-toan/dong-ngay/pham-vi.ts:11 → kysely (npm_undeclared)`; `apps/api/src/phan-he/ke-toan/dong-ngay/pham-vi.ts:12 → apps/api/src/db/client.js (relative_into_apps)`; `apps/api/src/phan-he/ke-toan/dong-ngay/pham-vi.ts:13 → @ketoan/kernel (ketoan_undeclared)`; `apps/api/src/phan-he/ke-toan/dong-ngay/routes.ts:11 → fastify (npm_undeclared)`; `apps/api/src/phan-he/ke-toan/dong-ngay/routes.ts:12 → zod (npm_undeclared)`; `apps/api/src/phan-he/ke-toan/dong-ngay/routes.ts:13 → kysely (npm_undeclared)`
- read views used: bizcity_read.ledger_lines, bizcity_read.ledger_entries, bizcity_read.ledger_balances_daily, bizcity_read.items, bizcity_read.ledger_entry_accounts (undeclared: bizcity_read.items, bizcity_read.ledger_entry_accounts)
- foreign tables written: cash_plans, cost_norms (e.g. `apps/api/src/phan-he/ke-toan/planning/planning.routes.ts:241 cash_plans`; `apps/api/src/phan-he/ke-toan/planning/planning.routes.ts:258 cash_plans`; `apps/api/src/phan-he/ke-toan/planning/planning.routes.ts:300 cash_plans`; `apps/api/src/phan-he/ke-toan/planning/planning.routes.ts:303 cash_plans`)
- foreign tables read: 11 distinct (sample: branches, partners, dimensions, cost_norms, accounts, debt_allocations, tenants, sales_lines, inventory_movements, posting_reasons, accounting_events)

### phan-he/mua-hang (legacy_business, score 367)

- import groups: npm_undeclared 74, bizcity_public 63, relative_into_apps 150, ketoan_undeclared 10, ketoan_deep_undeclared 2; dynamic/require: 1
- external targets: `relative_into_apps apps/api/src/db/client.js` ×52, `npm_undeclared kysely` ×40, `relative_into_apps apps/api/src/core/errors.js` ×38, `npm_undeclared zod` ×22, `relative_into_apps apps/api/src/core/auth.js` ×15, `ketoan_undeclared @ketoan/contracts` ×10, `relative_into_apps apps/api/src/kernel/public.js` ×8, `relative_into_apps apps/api/src/modules/access` ×7, `relative_into_apps apps/api/src/core/audit.js` ×5, `relative_into_apps apps/api/src/modules/warehouses` ×5, `npm_undeclared fastify` ×4, `npm_undeclared fastify-type-provider-zod` ×4, `relative_into_apps apps/api/src/core/http.js` ×4, `relative_into_apps apps/api/src/modules/system` ×4
- sample edges: `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:17 → fastify (npm_undeclared)`; `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:18 → fastify-type-provider-zod (npm_undeclared)`; `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:19 → zod (npm_undeclared)`; `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:21 → apps/api/src/db/client.js (relative_into_apps)`; `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:22 → apps/api/src/core/auth.js (relative_into_apps)`; `apps/api/src/phan-he/mua-hang/ai/ai-routes.ts:23 → apps/api/src/core/http.js (relative_into_apps)`
- read views used: bizcity_read.ledger_lines, bizcity_read.ledger_entries (undeclared: bizcity_read.ledger_lines, bizcity_read.ledger_entries)
- foreign tables written: purchase_documents, contract_applications, purchase_policies, supplier_products, supplier_items, stock_purposes, supplier_invoice_lines, supplier_invoices, supplier_item_aliases, dimensions, contract_appendices, document_links, document_versions, stock_levels, stock_sku_settings, order_formulas, transfer_requests, stock_max_requests (e.g. `apps/api/src/phan-he/mua-hang/analysis.ts:289 purchase_documents`; `apps/api/src/phan-he/mua-hang/dang-ky-ap-dung.ts:130 contract_applications`; `apps/api/src/phan-he/mua-hang/dang-ky-ap-dung.ts:136 contract_applications`; `apps/api/src/phan-he/mua-hang/dang-ky-ap-dung.ts:182 contract_applications`)
- foreign tables read: 39 distinct (sample: partners, supplier_invoices, dimensions, tenants, branches, products, accounts, payment_methods, posting_defaults, debt_items, product_units, purchase_documents)

## Known scan limits / false positives (checked by hand)

- `modules/mua-hang`: its package.json is in `domain/`, so `@ketoan/contracts` is shown as `ketoan_undeclared` — it is declared there.
- `npm_undeclared react` in loyalty (10) and pos (35): `react` is used in `web/` but not listed in those module package.json files; it resolves only via workspace hoisting (real finding for packing).
- `ketoan_undeclared @ketoan/ledger-port` in nhan-su (9) and doi-soat-qr (2), `ketoan_undeclared @ketoan/ui-kit` in loyalty (9) and pos (35): real — not in the module package.json.
- Coupling score is a ranking aid, not a gate. Platform-contribution modules with no backend (thiet-lap, nhap-ton-khoi-dau, thu-vien, phan-quyen) score low because they have nothing to couple, not because they are portable business modules.
- Top 5 lowest-coupling **business/integration** modules: hoa-don-dien-tu (1), voucher (1), de-nghi-dieu-chuyen (2), doi-soat-qr (3), xuat-dieu-chinh (3) — each only imports `@ketoan/ui-kit` (+ ledger-port for doi-soat-qr / xuat-dieu-chinh), no relative escapes, no foreign table writes, no undeclared own tables.
