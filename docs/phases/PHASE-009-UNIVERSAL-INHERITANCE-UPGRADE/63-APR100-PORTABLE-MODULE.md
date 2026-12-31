# 63 · APR100 — Portable Business Module: kiểm kê, ánh xạ cổng, kế hoạch

<!-- [2026-12-28 05:24 PM Johnny Chu - Chu Hoàng Anh] APR100-W0 — kiểm kê chỉ đọc + kế hoạch theo PROMPT-APR100 / APR100-PORTABLE-BUSINESS-MODULE-IMPLEMENTATION của chủ; chỉ tài liệu -->

**Trạng thái: W0 (kiểm kê + kế hoạch).** APR100 mở rộng CER ([62](62-COMPOSABLE-ERP-CER.md)) từ một module Mua hàng sang **mọi module** của open-ketoan: một module đóng gói một lần, cài **cùng artifact digest** vào repo bất kỳ chạy Open Backend, không chép mã nghiệp vụ, không kéo cả ERP. Không có cổng nào PASS: mọi ô là OBSERVED (thấy trong mã), NOT_RUN hoặc BLOCKED. Tên "APR100" giữ theo tài liệu của chủ; không tạo ADR / phase / lane mới — APR100 chạy trong PHASE-009 cùng CER.

Bản đọc: open-ketoan `f41037403` (= snapshot trong đặc tả), open-backend `5bce0227`, open-kiot `220ebbaf` (lại lệch mốc CER `1d40b75d`), bizcity-platform `aada9646`. Đọc qua `git archive`, không sửa repo nào.

## 1. Quyết định áp dụng

| | |
|---|---|
| Host | H1 open-ketoan (nguồn) · H2 host tham chiếu sạch, cục bộ, trong repo sẵn có (chưa có) · **H3 open-kiot** ([Q009-22](05-DECISIONS.md)) |
| Open HRM | **chỉ là ví dụ** (chủ 2026-12-28, Q009-27): không cổng nào phụ thuộc repo open-hrm; P5 chạy trên H1 → H2 → H3. Không tạo repo mới. |
| Pilot | Mua hàng (CER, P0 chỉ phát intake) giữ nguyên; Nhân sự (HR) là pilot APR100 song song khi không tranh claim lõi. |
| Bảng điểm | Mức P0–P5 theo module là **phép chiếu** lên scoreboard PHASE-009 (§12 UIU-09), không bảng thứ hai; seed JSON của chủ chỉ là đầu vào. |

## 2. Kiểm kê (chi tiết: [63-apr100/inventory.md](63-apr100/inventory.md), [inventory.json](63-apr100/inventory.json))

- `modules/`: **15 thư mục, 14 có manifest ở gốc**, `mua-hang` không có — khớp snapshot.
- Toàn repo: 37 `bizcity.module.json` = 27 manifest sản phẩm (14 `modules/`, 9 `apps/api/src/phan-he/*`, 3 add-in, 1 `ung-dung`) + 10 fixture / template.
- Phân loại (28 mục): business 7 (de-nghi-dieu-chuyen, loyalty, nhan-su, phieu-ban, pos, voucher, xuat-dieu-chinh) · integration 6 (hoa-don-dien-tu, doi-soat-qr, 3 add-in, tgs-wp) · platform_contribution 5 (phan-quyen, thiet-lap, thu-vien, nhap-ton-khoi-dau, tra-cuu) · legacy_business 10 (9 phan-he + `modules/mua-hang` domain).
- Mẫu số APR100 = 28 mục trên; khoá lại khi chủ duyệt phân loại. 14 manifest ≠ 14 phân hệ độc lập.
- 5 gói lệch phiên bản package / manifest: hoa-don-dien-tu, loyalty, phieu-ban, pos, voucher. Mọi `modules/*/package.json` là `private: true`, license `GPL-2.0-or-later`.

**Ít ràng buộc nhất** ([import-graph.md](63-apr100/import-graph.md)): hoa-don-dien-tu (1 cạnh ngoài), voucher (1), de-nghi-dieu-chuyen (2), doi-soat-qr (3), xuat-dieu-chinh (3) — chỉ import `@ketoan/ui-kit` (+ `@ketoan/ledger-port`), không import vào `apps/*`, không ghi bảng ngoài. doi-soat-qr import `@ketoan/ledger-port` nhưng không khai trong package.json, không khai capability `ledger.*`. Nặng nhất: `phan-he/mua-hang` (150 import tương đối vào `apps/api/src`, 52 tệp dùng `db/client` chung, ghi 18 bảng của host).

## 3. Nhân sự ([63-apr100/hr-map.md](63-apr100/hr-map.md), [hr-map.json](63-apr100/hr-map.json))

- Khớp đặc tả: **173 action**, 39 quyền, 46 thiết lập, 13 capability. Bảng: khai 28, SQL dùng 33 — 5 bảng được ghi mà không khai (`insurance_notices`, `insurance_benefits`, `pit_declaration_openings`, `pit_certificates`, `payroll_cost_splits`), trong khi báo cáo kiểm của module vẫn `pass`.
- Hồ sơ (đồ thị gọi theo hàm): **HR-S 139 · HR-A 34 · UNKNOWN 0**. HR-A = 31 ghi sổ + 3 chỉ đọc sổ. Tính lương là HR-S; chỉ ghi sổ, chi trả, đối soát sổ là HR-A.
- **HR-P0** (lát mỏng): 27 action, đều HR-S — hồ sơ 6, hợp đồng 5, chấm công 16 (bảng công, ca, đơn nghỉ).
- Phụ thuộc ẩn: `@ketoan/ledger-port` import ở 9 tệp nhưng không khai trong package.json; `@ketoan/ui-kit`, `@ketoan/ledger-port` đều private.
- DM04 (nhân viên) đọc từ view host `bizcity_read.dimensions`; tạo nhân viên đi qua route host `PUT /api/v1/dimensions/employee/:code` — không thuộc lõi.
- Thư viện `vn.tham-so-phap-ly` ở gốc repo open-ketoan (1.0.0, `sha256:bebd1894…`), manifest không ghim phiên bản / hash.
- Trên open-kiot: không có view `bizcity_read.*`, không `libraries/`, không `@ketoan/ui-kit`, không provider sổ cái. 96 action HR-S không phụ thuộc mấy thứ đó (ứng viên, chưa xác minh); trong HR-P0 chỉ 12/27.
- 28 test tích hợp (`apps/api/test/nhan-su-*`) đều khởi `buildApp` của host ⇒ chứng minh nhan-su **trong** open-ketoan, không chứng minh tính di động.

## 4. Cổng PM-01…PM-12 (chi tiết: [63-apr100/pm-projection.md](63-apr100/pm-projection.md))

Mỗi cổng tái dùng biên nhận CER / MK có sẵn, không biên nhận mới: PM-01→CER-01 · PM-02→CER-02A,04 · PM-03→CER-02B,04 · PM-04→CER-03, MK-02 · PM-05→CER-05 · PM-06→CER-06,09, MK-03 · PM-07→CER-02B,05,06 · PM-08→CER-02B,04,06 · PM-09→CER-06 · PM-10→CER-07,09, MK-03 · PM-11→CER-06,07, MK-05 · PM-12→CER-08,10, MK-06. Mức P cộng dồn; lát mỏng có dòng riêng, không tính là cả module.

Baseline W0: PM-01 / PM-02 / PM-03 **OBSERVED** cho cả 15 module trong `modules/`; **PM-04 BLOCKED cho tất cả** (lõi chưa có `pack | verify | install` tgz có digest); PM-05…PM-12 NOT_RUN; mọi ô H2 BLOCKED (H2 chưa có). Tiến độ APR100 = **0 module ở P1 trở lên đã xác minh**.

<!-- [2026-12-28 08:21 PM Johnny Chu - Chu Hoàng Anh] CER-A5 -->
> **H2 (CER-A5, 2026-12-28):** host tham chiếu có ở `examples/h2-reference-host/`. `packages/cli/test/cer-a5-h2-host.test.mjs` chứng minh, CHỈ trong H2 và với một module thử dạng Mua hàng: cùng gói D từ pack tới sổ module / lock / thư mục cài; host thiếu cổng từ chối cùng D. Đây là bằng chứng tính di động trong một host — không phải PM-06 / PM-10 (cần H1 + H3 cùng D, module thật). Ô của 15 module ở [pm-projection](63-apr100/pm-projection.md) không đổi.

## 5. Test fail-before ([63-apr100/fail-before.md](63-apr100/fail-before.md))

Sáu test định nghĩa cổng, dự kiến FAIL hôm nay (chưa chạy): F1 đóng gói nhan-su rồi cài vào host sạch · F2 mọi bảng module chạm tới phải được khai · F3 thiếu provider sổ cái phải bị chặn **lúc lập kế hoạch** (hôm nay chỉ chặn lúc gọi, 501) · F4 thư viện bắt buộc vắng / không ghim phải bị chặn · F5 view `bizcity_read.*` khai báo phải có trên host đích · F6 tạo nhân viên không qua route REST của host.

## 6. Kế hoạch — đơn vị việc theo đồ thị phụ thuộc

Bắt đầu với **5 worktree thật**; chỉ tăng 10 / 25 / 50 / 100 khi claim, CI, hàng đợi review cho phép (CI GitHub đang không chạy — OB-B2).

| # | Đơn vị việc | Repo | Lane / claim | Cổng | Phụ thuộc |
|---|---|---|---|---|---|
| A1 | Trường manifest additive: artifact digest, owns.paths, ports, degradation, `libraries[].version + contentHash`, `requires.core` (= CER-L1 [62 §7](62-COMPOSABLE-ERP-CER.md)) | open-backend module-sdk + bizcity-platform | CER-L1 (lane T) | PM-01, PM-03 | — |
| A2 | Kiểm lúc plan: `requires.capabilities`, thư viện bắt buộc, read views tồn tại — chặn hoặc bật profile có degradation (F3, F4, F5) | open-backend | lane T | PM-03, PM-07, PM-08 | A1 |
| A3 | `bizcity module pack | verify` (tgz + SHA256 + SBOM, tái dùng đường phát hành lõi) (F1) | open-backend cli | CER-L2 (lane T) | PM-04 | A1 |
| A4 | Nạp production từ artifact đã cài + khai báo thư viện đọc từ artifact, không từ `modulesDir()` | open-backend | CER-L2 | PM-06 | A3 |
| A5 | H2: host tham chiếu sạch trong `templates/` / `examples/` — **có**: `examples/h2-reference-host/` (CER-A5, lane T theo điều phối) | open-backend | OB-L4 → lane T | PM-06, PM-10 | A3, A4 |
| B1 | nhan-su: khai đủ 33 bảng, khai `@ketoan/ledger-port`, ghim thư viện (F2) | open-ketoan | người làm nghiệp vụ open-ketoan | PM-01, PM-02 | — |
| B2 | nhan-su: DM04 qua cổng master data công khai thay route host (F6) | open-ketoan + lõi (port) | open-ketoan + lane T | PM-03 | A1 |
| B3 | nhan-su: tách profile HR-S / HR-A trong manifest, HR-A chặn có cấu trúc khi thiếu sổ | open-ketoan | open-ketoan | PM-03, PM-08 | A1, A2 |
| C1 | HR-P0 (27 action) cài trên H2, rồi open-kiot (H3) cùng digest | open-backend H2 + open-kiot | OB-L4 + người phụ trách open-kiot | PM-06, PM-10 | A3–A5, B1–B3 |
| D1 | Phép chiếu PM lên scoreboard PHASE-009 (UIU-09) | open-backend | lane R | — | A1 |
| E1 | Mở rộng theo đồ thị: hoa-don-dien-tu, voucher, de-nghi-dieu-chuyen trước | open-ketoan | theo module | PM-01…04 | A1–A4 |

B1–B3, C1 phía open-kiot là việc repo khác, theo CLAIMS và chủ của repo đó; lane T chỉ ghi yêu cầu. Mỗi đơn vị việc: một claim, một worktree, một DB test, một PR.

## 7. Tiến độ <!-- [2026-12-31 05:56 PM Johnny Chu - Chu Hoàng Anh] APR100 — tiến độ hội tụ -->

| Việc | Trạng thái (31/12/2026) | Bằng chứng / còn thiếu |
|---|---|---|
| A1–A5 | xong | xem CLAIMS (CER-L1, CER-A2, CER-L2, CER-A5) |
| B1, B3 | đã vào main open-ketoan | open-ketoan #3007 |
| B2 | nửa lõi ở #1341, chờ lane T soát | nửa open-ketoan chờ bản lõi có cổng `masterdata.employee` |
| C1 trên H2 | **đạt cục bộ**: module nhân sự thật của open-ketoan (gói từ main sau #3007) cài và chạy đủ 27 action HR-P0 trên Postgres thật, vai `oc_app`, host không có sổ | `packages/cli/test/c1-nhan-su-h2.test.mjs` 4/4; cần `C1_NHAN_SU_ARTIFACT`, thiếu thì SKIP |
| C1 trên open-kiot (H3) | chưa chạy | chờ bản phát hành có L-335, L-336, L-350; open-kiot còn thiếu khung nhìn `branches` / `dimensions` / `partners`, cổng `approval`, thư viện pháp lý |
| D1, E1 | chưa bắt đầu | |

**Cài thật cho thấy gì** (kiểm lập kế hoạch không thấy được):

1. **Lỗi lõi L-350**: kế hoạch nhận suy giảm khung nhìn thiếu nhưng lúc cài vẫn GRANT trên khung nhìn đó nên hỏng. Đã sửa.
2. Gói module phải tự mang bốn thứ mà host open-ketoan đang làm thay: tệp vào `module.mjs`, trường `migrations`, tệp quyền + vòng đời duyệt của module `phan-quyen`, bản chép `@ketoan/ledger-port`. Script đóng gói ở open-ketoan (`scripts/dong-goi-module.mjs`) lo phần này, không sửa mã module.
3. Khoá cấu hình (`settings.registry.json`) do host gộp lúc khởi động; bộ cài của lõi chưa làm.
4. Cổng `approval` chưa có hợp đồng ở lõi: H2 khai theo tên. Muốn nhiều host cùng cấp thì nên đưa kiểu của cổng vào `@bizcity/contracts`.

**Chưa chứng minh:** màn hình web của module (dùng `@ketoan/ui-kit`), 146 action còn lại, cùng băm trên H1 và H3, nâng phiên bản có dữ liệu.
