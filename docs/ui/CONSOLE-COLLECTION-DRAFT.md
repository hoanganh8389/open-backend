# Open Backend console: tạo / sửa collection từ màn quản trị (LF-09, lát cuối)

<!-- [2026-12-29 10:48 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 — tài liệu giao diện trước: mockup m1…m5 CHỜ DUYỆT; chưa có mã màn, chưa có route -->
<!-- [2026-12-30 05:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 — chủ DUYỆT mockup m1…m5 và Q1…Q6 theo đề xuất (owner / 2026-12-30 / source=decision: "đồng ý các đề xuất và tiếp tục") -->

**Mockup (chủ DUYỆT 2026-12-30, owner / 2026-12-30 / source=decision):** [`mockup-src/console-collection-draft.html`](mockup-src/console-collection-draft.html). Mở `#m1` … `#m5` để xem từng khung.

Ảnh:
- [m1 khai báo collection](mockup-shots/m1-collection-dinh-nghia.png)
- [m2 plan: pending / refused / reviewed](mockup-shots/m2-collection-plan.png)
- [m3 xác nhận apply + kết quả](mockup-shots/m3-collection-apply.png)
- [m4 các trạng thái](mockup-shots/m4-collection-trang-thai.png)
- [m5 điện thoại](mockup-shots/m5-collection-dien-thoai.png)

Chụp lại bằng Edge headless 1400 × 900, như [CONSOLE.md](CONSOLE.md):

```
msedge --headless=new --window-size=1400,900 --screenshot=<ảnh> "file:///…/docs/ui/mockup-src/console-collection-draft.html?one#m1"
```

**Người đọc:**
- chủ: đã duyệt mockup và Q1…Q6 (2026-12-30);
- điều phối (OB-L0);
- lane OB-L4: chủ console;
- lane OB-L1: chủ bản nháp migration, `migrate plan` và cách ly đơn vị.

## 1. Vì sao

LF-09 đã chứng minh đường CLI: `bizcity migrate draft` dựng bảng + RLS từ một `defineCollection`, `migrate plan` / `apply --dry-run` cho thấy và chặn thay đổi mất dữ liệu, `apply` dưới vai `oc_app` làm collection đọc được như nhau qua REST, MCP và SDK (#1203). Bản nháp nay còn ghi một dòng về quyền của vai runtime trên bảng mới. Lát còn thiếu: làm cùng việc đó từ console, không phải mở terminal. Màn này chỉ dựng lại đúng đường đó; không thêm cách thứ hai để đổi lược đồ.

## 2. Ràng buộc

- **Chỉ quản trị, như console.** Người không có `devtools:read` nhận 404 của lõi ở mọi `GET /console/…` và ở cả các route draft / plan / apply (m4). Không có trang "cấm" làm lộ màn.
- **Ba bước trong một ActionSheet:**
  - ① Khai báo (m1): form dựng `defineCollection`. **Không ghi gì**: máy chủ đọc lược đồ sống qua kết nối owner chỉ đọc, như `bizcity migrate draft` (L-265).
  - ② Plan (m2): SQL của bản nháp + **mọi** tệp đang chờ, mỗi tệp một nhận định `pending` / `refused` / `reviewed`, đúng bản quét của `migrate plan` (#1182). Một tệp `refused` khoá bước ③.
  - ③ Apply (m3): gõ tên bảng để xác nhận + xác thực lại mật khẩu (step-up, như sửa luật r3). Kết quả: đã áp · dừng vì tệp mất dữ liệu (`MIGRATION_DESTRUCTIVE_UNREVIEWED`) · plan đã đổi.
- **Không có đường an toàn thứ hai.** Bản nháp không bao giờ viết DROP / RENAME; bỏ hay đổi tên trường bị từ chối và chỉ ra cách làm tay. Dấu `-- bizcity:destructive-reviewed <lý do>` được viết trong tệp, không phải bấm một nút trên màn.
- **Một bộ UI:** màn web-shell (bảng, sheet, form kit). Chỉ API công khai, mang vé của người đăng nhập; máy chủ kiểm lại mỗi lời gọi.
- **Bốn trạng thái và điện thoại:** đang tải · không có gì để đổi · lỗi có cách sửa + mã · chỉ xem; thêm: không phải quản trị ⇒ 404, bản production, phiên hết (m4). Điện thoại 390 px, ô bấm 44 px, sheet dưới đáy (m5).

## 3. Khung và API

| Khung | Nội dung | API |
|---|---|---|
| m1 | Form: key, nhãn, bảng (suy từ key), vòng đời, trường (kiểu, bắt buộc, tìm, mặc định), quyền đọc / ghi. Bên phải: mã `defineCollection` sinh ra. Sửa collection có sẵn: cùng ba bước, mở từ Schema | chưa có (G7) |
| m2 | Bảng "apply sẽ chạy gì": tệp, nhận định, câu lệnh + dòng, cách sửa. Danh sách từ chối của bản nháp (bỏ / đổi tên trường). SQL bản nháp chỉ đọc, sao chép / tải về | chưa có (G7); cùng hàm với `pendingMigrationReview` của `@bizcity/server` |
| m3 | Sheet xác nhận: tệp, tạo gì, bỏ gì (luôn "nothing" khi chỉ có bản nháp), CSDL; gõ tên bảng; mật khẩu. Ba kết quả | chưa có (G7, G8); step-up: `core.auth.step-up` có sẵn |
| m4 | Đang tải · không có gì để đổi · `NOT_READY MIGRATION_DRAFT_NO_OWNER_URL` (mã có sẵn) · chỉ xem (thiếu quyền ghi, Q3) · không phải quản trị ⇒ 404 · production: Apply thay bằng lệnh · phiên hết | — |
| m5 | Điện thoại: trường thành thẻ, plan thành thẻ có nhận định, apply trong sheet đáy | — |

Menu console thêm một mục **Migrations** dưới Data (cạnh Collections, Modules).

## 4. Chỗ thiếu (không làm trong bước mockup)

- **G7 — không có route cho draft / plan / apply.** Hôm nay ba việc chỉ có ở CLI. Cần ba lời gọi (tên tạm, chưa phải đề xuất cuối): dựng bản nháp từ một khai báo gửi lên (không ghi), plan (chỉ đọc sổ migration), apply (ghi). Chúng không phải action lõi thường: chúng chạm lược đồ, không chạm dữ liệu của đơn vị.
- **G8 — tiến trình web chạy bằng vai runtime.** Bản nháp cần kết nối owner chỉ đọc; apply cần vai migration. Máy chủ hôm nay chạy dưới `oc_app` và chỉ giữ chuỗi owner khi người vận hành đặt `DATABASE_URL` cho nó. Cho tiến trình web giữ quyền DDL là mở rộng thứ nó cầm (xem Q1).
- **G9 — collection là mã.** Sau khi áp bảng, collection chỉ có action list / get / create / update / archive khi khai báo nằm trong tệp entities của app và app khởi động lại. Màn không tự làm collection "sống" được nếu không ghi tệp mã (Q2).
- **G10 — `MIGRATION_PLAN_STALE` chưa có.** Kết quả "plan đã đổi" ở m3 cần một dấu của plan (băm danh sách tệp chờ) gửi kèm apply; máy chủ so lại trước khi chạy. Mã lỗi này là đề xuất, chưa có trong lõi.

## 5. Quyết định (chủ duyệt 2026-12-30, cả sáu câu theo đề xuất; owner / 2026-12-30 / source=decision)

- **Q1 — (b):** apply chỉ ở hồ sơ `dev`, có step-up; ở `prod` màn hiện lệnh `bizcity migrate apply` thay cho nút.
- **Q2 — đề xuất:** ở `dev` máy chủ ghi hai tệp (khai báo vào tệp entities, `NNNN_draft_<bảng>.sql.draft` vào thư mục migration); ở `prod` chỉ sao chép / tải về.
- **Q3 — đề xuất:** xem màn + plan cần `devtools:read`; dựng bản nháp + apply cần `devtools:write` + step-up. Không thêm quyền mới.
- **Q4 — có:** sửa collection có sẵn từ màn ở hồ sơ `dev` (thêm / nới; bỏ / đổi tên trường vẫn bị từ chối). **Đảo quyết định Q4 của console 2026-12-28** ("không sửa schema trên màn ở bước này") cho hồ sơ `dev`; ghi lại ở [CONSOLE.md](CONSOLE.md) §5.
- **Q5 — đề xuất:** dấu `destructive-reviewed` chỉ viết trong tệp; không có nút trên màn.
- **Q6 — đề xuất:** OB-L1 làm máy chủ (G7, G8, G10; G9 theo Q2), OB-L4 làm màn.

### Câu hỏi đã gửi (giữ để đối chiếu)

- **Q1 — Apply chạy ở đâu:**
  - (a) không bao giờ từ trình duyệt: màn dừng ở plan, hiện lệnh `bizcity migrate apply` (giữ đúng quy tắc của console "migrate là bước triển khai");
  - (b) **đề xuất:** chỉ ở hồ sơ `dev` (`createServer({ profile: 'dev' })`), có step-up; ở `prod` màn hiện lệnh thay cho nút (m4 "Production");
  - (c) ở mọi hồ sơ, có step-up.
  - Lý do của (b): người dùng mới thử Lean trên máy mình cần đường không terminal; bản thật giữ migrate trong job triển khai, tiến trình web không giữ quyền DDL (G8).
- **Q2 — Khai báo đi đâu:**
  - Đề xuất: ở `dev`, máy chủ ghi hai tệp vào thư mục app — khai báo vào tệp entities và `NNNN_draft_<bảng>.sql.draft` vào thư mục migration (đúng chỗ CLI ghi) — rồi người dùng khởi động lại; ở `prod` chỉ cho sao chép / tải về.
  - Thay thế: không bao giờ ghi tệp, luôn chỉ sao chép / tải về.
- **Q3 — Quyền:**
  - Đề xuất: mở màn và xem plan cần `devtools:read` (như console); dựng bản nháp và apply cần **`devtools:write`** (quyền lõi có sẵn, mức rủi ro cao ⇒ step-up). Không thêm quyền mới.
- **Q4 — Sửa collection có sẵn từ màn:**
  - Quyết định Q4 của console (2026-12-28) là "không sửa schema trên màn ở bước này". Màn này đổi điều đó cho hồ sơ `dev` nếu chủ đồng ý Q1 (b).
  - Đề xuất: **có**, cùng ba bước; bỏ / đổi tên trường vẫn bị từ chối, chỉ thêm / nới được.
- **Q5 — Dấu duyệt `destructive-reviewed`:**
  - Đề xuất: **chỉ viết trong tệp**, không có nút "đánh dấu đã duyệt" trên màn. Màn chỉ hiện tệp nào thiếu dấu và cách sửa.
- **Q6 — Thứ tự làm sau khi duyệt:**
  - Đề xuất: lane OB-L1 làm G7, G8 và G10 phía máy chủ (dưới `oc_app`, test 404 cho người không phải quản trị, test plan / apply giống CLI); lane OB-L4 làm màn; G9 theo Q2.

## 6. Checklist (sau khi duyệt)

**A — màn theo mockup:**
- [ ] m1 khai báo (mới + sửa có sẵn), lỗi trường kèm lý do;
- [ ] m2 plan: ba nhận định, khoá apply khi có `refused`, danh sách từ chối của bản nháp, SQL chỉ đọc;
- [ ] m3 xác nhận + step-up + ba kết quả;
- [ ] m4 bảy trạng thái;
- [ ] m5 điện thoại.

**B — mã:**
- [ ] G7: ba route, 404 cho người không có `devtools:read`;
- [ ] G8 theo Q1;
- [ ] G9 theo Q2;
- [ ] G10: dấu của plan + `MIGRATION_PLAN_STALE`;
- [ ] test dưới `oc_app`: kết quả của màn giống CLI (`lf09-collection-migration-plan.test.mjs`); bằng chứng trình duyệt như `console-shots.mjs`.
