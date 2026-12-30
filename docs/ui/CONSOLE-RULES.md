# Open Backend console: màn sửa luật (OB03-R3)

<!-- [2026-12-29 04:35 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — tài liệu giao diện trước: mockup r1…r5 CHỜ DUYỆT; chưa có mã màn -->

<!-- [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — chủ duyệt mockup + Q1…Q6 theo đề xuất; (B) hoãn sau 0.9.18 -->

**Mockup (ĐÃ DUYỆT 2026-12-29):** [`mockup-src/console-rules.html`](mockup-src/console-rules.html). Mở `#r1` … `#r5` để xem từng khung.

Ảnh:
- [r1 luật của collection (đọc)](mockup-shots/r1-rules-doc.png)
- [r2 sửa, bước chọn](mockup-shots/r2-rules-sua.png)
- [r3 xác nhận + kết quả](mockup-shots/r3-rules-xac-nhan.png)
- [r4 các trạng thái](mockup-shots/r4-rules-trang-thai.png)
- [r5 điện thoại](mockup-shots/r5-rules-dien-thoai.png)

Chụp lại bằng Edge headless 1400 × 900, như [CONSOLE.md](CONSOLE.md):

```
msedge --headless=new --window-size=1400,900 --screenshot=<ảnh> "file:///…/docs/ui/mockup-src/console-rules.html?one#r1"
```

**Người đọc:**
- chủ: duyệt mockup và Q1…Q6;
- điều phối;
- lane OB-L4: chủ console, làm màn sau khi duyệt;
- lane OB-L1: chủ bộ tính quyền và `access` của collection.

## 1. Vì sao

OB03-R3 trên bảng Lean ("policy editor in the console") còn thiếu. Khung o5 của console hiện chỉ đọc, chờ OB03-R2. OB03-R2 nay đã xong (#1109, #1117, #1140, #1144, #1149): mỗi thao tác list / view / create / update / delete của collection cần một quyền, kiểm trên dòng, lọc theo nơi và người lập. Màn này thay o5 bằng màn sửa được, đi đúng đường ghi đã có.

## 2. Ràng buộc

- **Đọc trước.** r1 là màn đọc. Nút **Edit rules…** mới mở chế độ sửa.
- **Sửa qua ActionSheet hai bước, có xác nhận:**
  - r2 chọn: bấm ô chỉ đánh dấu, phải có lý do;
  - r3 xác nhận: trước → sau, số người giữ vai, rồi mới lưu.
- **Không thêm đường ghi.** Lưu chỉ qua `core.roles.update` (`PATCH /api/v1/roles/:key`: `addRules`, `removeRules` kèm lý do, `version`). Action này đã có, cần `users:write`, ghi lịch sử vai và bằng chứng.
- **Vai hệ thống khoá.** Owner và các vai định nghĩa trong mã không sửa được ở đây. Chỉ vai riêng của đơn vị (`r-…`).
- **Ai thấy màn:** như console (Q3 của [CONSOLE.md](CONSOLE.md)). Người không có `devtools:read` nhận 404 của lõi; với họ console không tồn tại. Có `devtools:read` mà thiếu `users:write` thì chỉ đọc, nút sửa khoá kèm lý do (r4).
- **Một bộ UI:** màn web-shell (bảng, sheet, form kit). Chỉ API công khai, mang vé của người đăng nhập; máy chủ kiểm lại mỗi lời gọi.

## 3. Khung và API

| Khung | Nội dung | API |
|---|---|---|
| r1 | Ma trận thao tác × vai của một collection. ✓ cấp · — không cấp (đóng mặc định) · ✗ bị luật Cấm gỡ. Thêm: nơi vai giữ, điều kiện (chỉ đọc), cách ly đơn vị | `GET /api/v1/roles/matrix` (`core.roles.matrix`), `GET /api/v1/roles` (`holders`), thao tác → quyền của collection (xem G4) |
| r2 | Sửa một vai: bấm ô để đánh dấu cấp / gỡ; sheet liệt kê thay đổi; lý do bắt buộc | — (chưa ghi) |
| r3 | Xác nhận: trước → sau, số người giữ vai, rồi lưu. Kết quả: đã lưu (version + 1) · `CONFLICT VERSION_STALE` (người khác vừa sửa) · `FORBIDDEN` | `PATCH /api/v1/roles/:key` (`core.roles.update`) |
| r4 | Đang tải · rỗng (collection khai `permissions` cũ; chưa có vai riêng) · lỗi có cách sửa + mã · chỉ đọc (thiếu `users:write`) · không phải quản trị ⇒ 404 · phiên hết | — |
| r5 | Điện thoại 390 px: từng vai một, dạng thẻ; sửa trong sheet đáy; bước xác nhận; nút 44 px | — |

## 4. Chỗ thiếu ở API (không làm trong bước mockup)

- **G4 — thao tác → quyền của collection chưa có trong API công khai.**
  - `core.meta.entities` trả `entityMeta`, mà `entityMeta` không mang `access`. Đây là chủ ý ở #1117, để api-surface 0 phá vỡ.
  - Đề xuất: thêm trường **tuỳ chọn** `access` (năm quyền + `place` + `docDate`) vào đầu ra `core.meta.entities`, chỉ cho collection khai `access`. Đây là thay đổi additive, lane OB-L1 làm.
- **G5 — điều kiện của luật không ghi được.**
  - `core.roles.update` không nhận `conditions`, và CHECK của `tenant_role_rules.conditions` chỉ cho `{}`.
  - Màn hiện điều kiện là "—" / "not editable yet". Mở được khi chủ quyết (B), cùng PR thực thi điều kiện.
- **G6 — số người theo từng nơi.**
  - `core.roles.list` chỉ có tổng `holders` / `assignments`, nên r1 / r3 chỉ nói tổng số người giữ vai.
  - Chia theo chi nhánh cần đọc lần gán (màn Users). Không đề xuất action mới ở bước này.

## 5. Câu hỏi cho chủ (kèm đề xuất)

**Quyết định của chủ (2026-12-29):** duyệt mockup r1…r5 và Q1…Q6 đúng như đề xuất dưới đây, gồm G4 (`access` tuỳ chọn, additive). Bước (B) — nguồn điều kiện trong CSDL — **hoãn tới sau 0.9.18**, làm cùng open-ketoan: giữ CHECK `conditions = '{}'`, điều kiện trên màn chỉ đọc (Q5).

- **Q1 — Sửa ở đâu:**
  - Đề xuất: **theo collection** (r1 mở từ chip "Rules" của o2 / o3).
  - Màn **Roles** (web-shell, theo vai) giữ nguyên cho người muốn sửa theo vai. Hai màn cùng ghi qua `core.roles.update`.
- **Q2 — Sửa luật Cấm ở màn này:**
  - Đề xuất: **không ở bước đầu**. r1 hiện ✗ kèm "deny rule", nhưng thêm / gỡ Cấm vẫn ở màn Roles.
  - Lý do: Cấm thường đặt theo mẫu (`kho:*`), phủ nhiều collection, sửa từ một collection dễ hiểu sai phạm vi.
- **Q3 — Một lần lưu = một vai:**
  - Đề xuất: **có**. Mỗi sheet một vai, một `PATCH`, một `version`.
  - Đánh dấu ở nhiều vai thì lưu lần lượt, mỗi vai qua bước xác nhận riêng. Như vậy không có ghi nhiều vai "nửa thành công".
- **Q4 — Quyền mở chế độ sửa:**
  - Đề xuất: **`users:write`**, đúng quyền của `core.roles.update`; không thêm quyền mới.
  - Nếu vai được cấp có quyền rủi ro cao, máy chủ đòi xác nhận lại mật khẩu (luồng step-up sẵn có), sheet hỏi mật khẩu ở bước r3.
  - <!-- [2026-12-29 10:48 AM Johnny Chu - Chu Hoàng Anh] OB03-R3a -->Sửa: luồng này trước đây chỉ có ở `core.roles.assign`; `core.roles.update` không đòi. OB03-R3a thêm vào `core.roles.update` (thêm Cho quyền cao, hoặc gỡ Cấm đang chặn quyền cao ⇒ `AUTH_STEP_UP_REQUIRED`; màn gọi `core.auth.step-up` với mật khẩu rồi lưu lại, đầu vào của `core.roles.update` không đổi).
- **Q5 — Điều kiện (người lập, cửa sổ xem) trên màn:**
  - Đề xuất: **chỉ hiện, không sửa** cho tới khi có quyết định (B) (G5).
- **Q6 — Bổ sung `access` vào `core.meta.entities` (G4):**
  - Đề xuất: **có**, additive, lane OB-L1, trước khi OB-L4 làm r1.
  - Không có trường này thì màn chỉ hiện được quyền đọc / ghi chung của collection, không hiện được từng thao tác.

## 6. Checklist (đã duyệt, đang làm)

**A — màn theo mockup:** <!-- [2026-12-29 11:13 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 --> (ảnh mã thật: `mockup-shots/r*-rules-that-*.png`, chụp bằng `packages/server/test/fixtures/console-shots.mjs` trên trình duyệt headless)
- [x] r1 đọc, mở từ tab Rules của collection khai `access`, thay o5 (collection khai `permissions` cũ: giữ o5 + thẻ "No rules to edit here");
- [x] r2 đánh dấu (một vai mỗi lần, chọn bằng chip) + sheet + lý do;
- [x] r3 xác nhận (trước → sau, số người giữ vai) + ba kết quả: đã lưu · `VERSION_STALE` (nút tải lại) · `FORBIDDEN`; `AUTH_STEP_UP_REQUIRED` ⇒ ô mật khẩu, `core.auth.step-up`, lưu lại một lần;
- [x] r4: đang tải · lỗi · chỉ xem (thiếu `users:write` ⇒ nút khoá kèm lý do) · không có vai riêng · không phải quản trị ⇒ 404 của lõi (cổng console sẵn có);
- [x] r5: điện thoại hiện một vai một lúc (chip), ô bấm 44 px, sheet dưới đáy.

**B — mã:**
- [x] G4 (OB-L1): `access` tuỳ chọn trong `core.meta.entities` + test (`ob03-g4-meta-access`); <!-- [2026-12-29 10:37 AM Johnny Chu - Chu Hoàng Anh] OB03-R3 G4 -->
- [x] #1163 (OB03-R3a, L-270): `core.roles.update` đòi xác thực lại khi mở quyền rủi ro cao; <!-- [2026-12-29 11:13 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 -->
- [x] màn trong console (làm ở lane OB-L1 theo điều phối, mã console của OB-L4): chỉ gọi `core.roles.matrix` / `core.roles.get` / `core.roles.update` (+ `core.auth.step-up`); máy chủ gắn thêm đúng hai action vai này khi bật console, các action ghi vai khác vẫn không gắn;
- [x] test `packages/server/test/ob03-r3-rules-editor.test.mjs` (dưới `oc_app`): mô hình (ô khoá có lý do, một vai mỗi lần, đầu vào update, kết quả) + đường thật: quyền cao ⇒ cần mật khẩu, sai mật khẩu, step-up rồi lưu, `version` cũ ⇒ `VERSION_STALE`, người đọc ⇒ `FORBIDDEN`; 404 cho người không phải quản trị nằm ở `ob08-console.test.mjs`;
- [x] bằng chứng trình duyệt: `console-shots.mjs` lái trình duyệt thật qua r1 → r2 → r3 → đã lưu → r4 → r5 (không lỗi console).
- Còn mở: màn Vai của web-shell (`roles-edit-model.ts`) cần cùng cách xử lý `AUTH_STEP_UP_REQUIRED` ở bản vá sau (lane I).
