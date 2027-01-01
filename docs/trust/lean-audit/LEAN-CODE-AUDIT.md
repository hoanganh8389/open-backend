# Open Backend — Lean Code audit, lượt 1 (baseline)

<!-- [2027-01-01 01:05 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT — audit read-only + baseline; một thay đổi mã nhỏ (SW-1) -->

Mốc: `main` @ `b3a6b382dea510f890805d6be5392ea98c6f0974` (2027-01-01 00:15 +07), bản mới nhất `v0.9.18`. Scanner: bizcity-platform `50b4232c`.
Đi kèm: [inventory từng file](FILE-AUDIT-INVENTORY.jsonl) ([CSV](FILE-AUDIT-INVENTORY.csv), [tổng hợp](SUMMARY.json), [máy sinh](inventory.mjs)) · [backlog](BACKLOG.md) · [scoreboard](SCOREBOARD.md) · [phép thử lỗi cài cắm](probe.mjs).

## 1. Kết luận chính

1. **Cổng chặn PR không kiểm trùng lặp và vòng phụ thuộc.** `kiem:truoc-merge` chặn bằng `kiem-lean-code --changed`; ở chế độ này scanner bỏ qua jscpd và dependency-cruiser. Quét đủ (`--check`) chỉ ở mức báo. Clone và vòng import mới không bao giờ chặn một PR.
2. **jscpd không đọc JavaScript.** Chính sách ghi `formats: ["typescript","tsx"]`: clone `.mjs` / `.cjs` / `.jsx` lọt. Clone JS↔TS không bị bắt kể cả khi thêm `javascript,jsx`.
3. **Quét đủ trên `main` đang KHÔNG ĐẠT:** 1.074 phát hiện, sổ nợ 877, mới 247, tăng 62, dời 58, đã trả 50. Bảng Trust đã ghi `T09.code-quality` FAIL (mục không bắt buộc). Trong phần chưa ghi sổ, `console/model.mjs` (38) và `console/app.mjs` (37) đứng đầu.
4. **Ngoài `packages/*/src` không có gì được đo.** Mở phạm vi sang `tools/`, `examples/`, `templates/` và bật JS: 1.469 phát hiện, 69 khối trùng (724 dòng) so với 34 (289 dòng).
5. **CI không chạy:** GitHub báo "account is locked due to a billing issue". Mọi trạng thái CI là **BLOCKED**, không phải PASS.

Tác động thực của điểm 2 lên mã production hiện nhỏ: chỉ một vòng lặp chép đôi (đã gộp, SW-1). Sau SW-1, jscpd với `javascript,jsx` trên `packages/*/src` cho **0** clone ⇒ bật lúc này không thêm nợ.

## 2. Số đo

Đếm từ `git ls-tree -r -l` tại mốc; SLOC = dòng có ít nhất một token mã (AST TypeScript 5.6.3).

| Nhóm | Tệp | Byte | SLOC |
|---|---:|---:|---:|
| runtime (`packages/*/src`, `bin`) | 449 | 6.790.035 | 66.900 |
| test + test-helper | 716 | 5.978.526 | 66.654 |
| fixture | 87 | 149.253 | 1.632 |
| tool (kể cả `packages/*/scripts`, `db`) | 86 | 1.011.982 | 9.652 |
| docs / evidence | 49 | 321.386 | 3.725 |
| example | 30 | 163.443 | 1.452 |
| template | 28 | 87.936 | 737 |
| vendor | 6 | 3.666 | 36 |
| **Tổng mã** | **1.451** / 2.428 tệp được track | 14.506.227 | 150.788 |

JS 1.034 tệp · 8.399.874 byte; TS 417 tệp · 6.106.353 byte (snapshot `483e4819`: 1.033 / 8.382.756 và 417 / 6.105.600 — cùng xu hướng).
**JS production chỉ 35 tệp, 688 KB, 6.624 SLOC.** Phần lớn JS là test; tỷ lệ ngôn ngữ GitHub không phản ánh nợ.

Runtime SLOC theo gói (TS / JS): platform 30.409 / 0 · web-shell 17.614 / 0 · testing 4.438 / 154 · contracts 4.148 / 0 · cli 0 / 4.198 · server 1.553 / 2.272 · catalog 1.383 / 0 · module-sdk 731 / 0.
Gói phát hành v0.9.18: 8 tgz, 4.321.569 byte (platform 2,1 MB, web-shell 1,5 MB). Phụ thuộc runtime, cài sạch, CRUD đầu tiên: chưa đo lượt này.

## 3. Ma trận phạm vi cổng chất lượng

| Vùng | Độ phức tạp | Trùng lặp | Vòng import | Kiểu |
|---|---|---|---|---|
| `packages/*/src` TS | chặn (chỉ tệp đổi) | chỉ báo | chỉ báo | typecheck |
| `packages/*/src` JS (cli, console, testing) | chặn (chỉ tệp đổi) | **không** | chỉ báo | **không** (0 tệp `@ts-check`) |
| `tools/`, `examples/`, `templates/`, `packages/*/scripts` | **không** | **không** | **không** | không |
| test, fixture | loại trừ có chủ ý | loại trừ | loại trừ | — |
| JS ↔ TS | — | **không** (giới hạn jscpd) | có theo import | — |

Phép thử lỗi cài cắm (`probe.mjs`, kho tạm): hàm phức tạp `.mjs` — bắt; vòng import `.mjs` — bắt; clone `.ts` — bắt; clone `.mjs` / `.cjs` / `.jsx` — **lọt** ở chính sách hiện hành, bắt khi thêm format; clone `.mjs` ↔ `.ts` — **lọt** cả hai; hàm phức tạp ở `tools/` — **lọt**.
Analyzer lỗi ⇒ BỊ CHẶN: dựa vào `code-quality-check --self-test` (35 vector, 10 đột biến — ĐẠT); không cài cắm lại ở repo này.

## 4. Hotspot (30 đầu)

Đủ bảng ở [SUMMARY.json](SUMMARY.json) › `hotspots`. Mười hai đầu (số phát hiện / chưa ghi sổ / số đo lớn nhất):

| File | SLOC | Phát hiện | Ghi chú |
|---|---:|---|---|
| `packages/server/src/console/model.mjs` | 1.037 | 38 / 38 / 69 | một file cho mọi màn; đã có test node |
| `packages/server/src/console/app.mjs` | 1.179 | 37 / 37 / 101 | Users / Roles đã kế thừa web-shell; phần còn lại tự dựng |
| `packages/platform/src/entity/entity.ts` | 848 | 34 / 6 / 401 | rủi ro cao, chưa đọc kỹ |
| `tools/kiem-loi-da-gap.mjs` | 648 | 27 / 27 / 32 | ngoài cổng |
| `packages/web-shell/src/components.tsx` | 968 | 25 / 0 / 202 | dính 3 vòng import |
| `tools/ung-vien-loi.mjs` | 229 | 25 / 25 / 103 | ngoài cổng |
| `packages/cli/src/cli.mjs` | 794 | 24 / 10 / 73 | đã có bảng lệnh (`LOCAL_HANDLERS`, `RENDER`) |
| `tools/trust-scoreboard.mjs` | 337 | 24 / 24 / 42 | đổi phải giữ nguyên cách tính |
| `tools/backend-maturity.mjs` | 390 | 22 / 22 / 87 | ngoài cổng |
| `tools/journey-consumer.mjs` | 677 | 21 / 21 / 118 | ngoài cổng |
| `tools/api-surface.mjs` | 228 | 16 / 16 / 79 | ngoài cổng |
| `tools/ma-tran-app.mjs` | 139 | 16 / 16 / 20 | trùng với `tools/lib/import-scan.mjs` |

19 cạnh vòng import, phần lớn quanh `platform/core/auth` ↔ `authz/*`, `logger` ↔ `request-context` ↔ `db/site`, `web-shell/components` ↔ `import-sheet` / `slots`.

## 5. Trùng lặp đã xem

| Cặp | Kết luận |
|---|---|
| `tarEntries` / `tarListing` (`cli/release-check.mjs`) | trùng thật — đã gộp (SW-1) |
| `templates/*/core.mjs` (bốn mẫu + example) | chép **có chủ ý** (mẫu chạy độc lập) — KEEP; nên có kiểm đồng bộ thay vì gộp |
| `console/vendor/*` ↔ `examples/web/vendor/*` | vendor — KEEP |
| `examples/personal-assets` ↔ `templates/minimal-app`, `cli/doctor.mjs` | DEFER — phải đọc trước; mẫu không được import nội bộ repo |
| `tools/kiem-*.mjs` (bảo mật / đệm / tiền / css / màn) | ứng viên gộp helper (SW-5) |

## 6. Không nên đụng

`docs/receipts/**`, `docs/trust/*.json*`, `docs/silk/**` (bằng chứng ghim); `**/vendor/**`; fixture âm trong `tools/fixtures/**` (cố ý sai); test (không xoá vì số lượng); migration và ngữ nghĩa authz / RLS / sổ.

**Không đề xuất xoá file nào.** File không thấy tham chiếu tĩnh chỉ còn fixture, script chụp ảnh, test trình duyệt và entrypoint của mẫu. Năm module `*-actions` lúc đầu bị báo nhầm vì test import từ `dist/`.

## 7. Đã audit đến đâu

| `audit_status` | Tệp | Nghĩa |
|---|---:|---|
| `TRIAGED_AUTO` | 283 | có tham chiếu, không phát hiện trong quét mở rộng (hoặc vendor / evidence) — kết luận bằng quy tắc, **không phải đọc tay** |
| `INDEXED` | 786 | mới định danh (chủ yếu test / fixture ngoài phạm vi scanner); **chưa audit** |
| `NEEDS_DEEP_READ` | 382 | có phát hiện, clone, >400 SLOC hoặc vùng rủi ro cao; **chưa audit** |

Đọc tay theo chức năng đến hết file: **0**. Đọc một phần: `release-check.mjs` (bộ đọc tar), `console/model.mjs` và `app.mjs` (bản đồ hàm), `cli.mjs` (bản đồ lệnh), `kiem-lean-code.mjs`, scanner.
`owner_lane` và `framework_reuse` = `UNKNOWN` ở mọi bản ghi: máy không suy được, cần người rà. `coverage_status` là import trực tiếp từ test, không phải đo độ phủ.

Lượt sau tiếp tục theo `blob_sha`: file không đổi blob thì giữ kết quả.
