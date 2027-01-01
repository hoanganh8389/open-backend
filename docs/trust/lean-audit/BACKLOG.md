# Open Backend — Lean Code backlog (đề xuất; lane chủ chốt)

<!-- [2027-01-01 01:05 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT -->

Mỗi việc: giữ chỗ ở CLAIMS trước, một PR ngắn. Effort: S (một phiên ngắn) · M · L. Lane ghi ở đây là **đề xuất**.

| # | Việc | File | Lane | Baseline → nghiệm thu | Test | Rủi ro / lùi | Effort |
|---|---|---|---|---|---|---|---|
| SW-1 | Gộp vòng đọc tar — **đã làm, PR #1387** | `cli/src/release-check.mjs` | R | 2 vòng chép → 1; −5 dòng | 58 ca trước = sau (55 qua, 3 bỏ qua); 196 tar cho kết quả giống hệt | thấp; revert một tệp | S |
| SW-2 | jscpd đọc thêm `javascript,jsx` (**đổi chính sách ⇒ chủ duyệt**) | `bizcity.code-quality.json`, `tools/lean-code/no.json` | R / OB-L2 | clone JS production 0 sau SW-1; `policy_hash` đổi ⇒ dựng lại sổ có review, không thêm mục clone | `probe.mjs`: JS↔JS phải bị bắt | cổng BỊ CHẶN nếu sổ không dựng lại | S |
| SW-3 | Cổng chặn quét cả clone / vòng **mới** so merge-base (hiện bỏ qua ở `--changed`) | scanner ở bizcity-platform, `tools/kiem-lean-code.mjs` | platform + OB-L2 | clone / vòng mới ⇒ thoát 1; nợ cũ không chặn | fail-before: một clone, một vòng | chậm thêm khoảng 2 phút mỗi lần quét đủ (đo lượt này) | M |
| SW-4 | Thu sổ nợ 50 mục đã trả (`debt --shrink`) | `tools/lean-code/no.json` | R | 877 → nhỏ hơn, chỉ bớt | `kiem-lean-code` | đụng tệp chung, làm lúc không PR nào sửa sổ | S |
| SW-5 | Tách `console/model.mjs` theo màn (không đổi sang TS) | `server/src/console/*`, `console-assets.ts` | I / OB-L4 | 38 phát hiện → giảm; mỗi PR một màn; export giữ nguyên | `ob08-console*`, `ob03-r3*`, `at01-tarball-app` trên tarball | thiếu tệp trong `CONSOLE_APP_FILES` ⇒ console trắng | M |
| SW-6 | Tách component / hàm lớn của `console/app.mjs`, dùng thành phần web-shell có sẵn | như trên | I | số đo lớn nhất 101 → ≤ mức trước + không phát hiện mới | test trình duyệt | trung bình | L |
| SW-7 | Đưa `tools/` vào **báo cáo** (không chặn) | chính sách | R / OB-L0 | có số nền cho tools | — | chỉ báo | S |
| SW-8 | Gộp helper của `tools/kiem-*.mjs`; `ma-tran-app` dùng `lib/import-scan` | `tools/**` | OB-L2 | khối trùng tools giảm; mã thoát và đầu ra không đổi | test `kiem-*` hiện có | cổng báo đạt giả ⇒ so đầu ra trước / sau | M |
| SW-9 | Kiểm đồng bộ các bản `core.mjs` của mẫu | `tools/kiem-mau-ghim.mjs` (mở rộng) | OB-L4 | lệch ⇒ đỏ | self-test | thấp | S |
| SW-10 | Cắt vòng `platform/core/auth` ↔ `authz` | `platform/src/core/**` | T | 19 cạnh → ít hơn | test authz + RLS trên Postgres thật | **cao** — không gộp chung việc khác | L |

Chuyển JS → TS: chưa đề xuất. Console được trình duyệt tải thẳng qua import map (không build); CLI chạy không build. Nếu cần an toàn kiểu, thử `// @ts-check` + JSDoc ở biên trước.

**Cần chủ quyết:** (a) SW-2 đổi chính sách; (b) SW-3 sửa scanner ở bizcity-platform; (c) 247 nợ mới — giữ cách "trả dần" đã chốt 31/12 (đề xuất), không lập lại sổ để qua cổng.
**Đề xuất thêm một dòng sổ lỗi** (chưa ghi, cần giữ chỗ): cổng `--changed` và `formats` chỉ TS khiến trùng lặp JS / mới không bị chặn.

## Cập nhật sau lượt đầu

<!-- [2027-01-01 01:43 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT -->

- **SW-2 bị chặn bởi công cụ.** Đổi chính sách ⇒ `policy_hash` đổi ⇒ cổng BỊ CHẶN (R-STD-LCQ-7), mà scanner chỉ có `debt --init` (từ chối khi đã có sổ; xoá sổ rồi init sẽ nuốt nợ mới) và `--shrink`. Cần chủ quyết: thêm ở bizcity-platform một lệnh ghim lại chính sách, giữ nguyên danh sách nợ và chỉ chạy khi chính sách mới không sinh thêm phát hiện so với chính sách cũ.
- **SW-4 bị chặn.** `debt --shrink` chỉ chạy khi cổng quét đủ ĐẠT; hiện còn nợ mới ngoài sổ.
- **SW-11 (mới, PR #1388):** tách `parseRoute` / `routeHash` của console — `model.mjs` từ 38 còn 33 phát hiện; 105/105 test console; 600.000 đầu vào đối chiếu giống hệt.

## Cập nhật sau đợt merge

<!-- [2027-01-01 11:23 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT SW-3 -->

- **SW-2 xong** (platform #331 `debt --repin`, open-backend #1389): chỗ chặn ghi ở trên không còn.
- **SW-11, SW-12 xong** (#1388): `console/model.mjs` 38 → 15 phát hiện.
- **SW-3 trong PR này**: cổng `--changed` chặn đoạn trùng / vòng import mới. Đổi lại, PR có sửa mã chạy lâu hơn vài phút.
