# Open Backend — Lean Code audit scoreboard (**DRAFT**, công thức chưa được duyệt)

<!-- [2027-01-01 01:05 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT — không thay bảng Trust / Lean hiện có; mốc b3a6b382 -->

Điểm = trọng số × mức / 5. Mức do người làm audit tự chấm, chưa có người rà độc lập.

| Hạng mục | Trọng số | Mức | Điểm | Vì sao chưa cao hơn |
|---|---:|---:|---:|---|
| Inventory và phân loại | 15 | 2 | 6 | đủ SHA, nhưng `owner_lane` UNKNOWN, 1.168 tệp chưa audit |
| Reachability, ownership, ranh giới | 15 | 1 | 3 | chỉ đồ thị import tĩnh |
| Phạm vi cổng JS / TS | 20 | 2 | 8 | đã chứng minh chỗ lọt; chưa sửa cổng |
| Tái dùng, không trùng | 20 | 2 | 8 | có bản đồ clone; mới gộp một chỗ |
| Bảo trì, kiểu | 15 | 1 | 3 | có hotspot, chưa giảm |
| Hồi quy, phát hành | 15 | 1 | 3 | chưa chạy ma trận app / tarball |
| **Tổng** | 100 | | **31** | |

Hard gate: không đổi contract, authz, RLS, bằng chứng ghim. CI: **BLOCKED** (khoá thanh toán).

| Kiểm của lượt này | Kết quả |
|---|---|
| 9 tệp test đọc tar (cli, platform), trước và sau SW-1 | 58 ca: 55 qua · 0 trượt · 3 bỏ qua (cả hai lượt) |
| Đối chiếu `tarEntries` / `tarListing` cũ ↔ mới | 196 tar (184 `.tgz` phát hành), 38.770 mục, 0 khác biệt |
| `kiem-lean-code --changed origin/main` | ĐẠT (chỉ ESLint) |
| `kiem-khung` | ĐẠT (0 chặn, 8 cảnh báo có sẵn) |
| `kiem-lean-code` quét đủ (trước SW-1) | **KHÔNG ĐẠT** |
| `pnpm test` toàn bộ, ma trận app, `standard-check`, test trình duyệt | NOT_RUN |

Chi phí token / thời gian của lane: chưa đo.
