# Open Backend console: màn quản trị do chính máy chủ phục vụ (OB08-R2)

<!-- [2026-12-28 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — tài liệu giao diện trước: mockup o1…o8 CHỜ DUYỆT; chưa có mã màn -->

<!-- [2026-12-28 10:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — chủ DUYỆT mockup o1…o8 và Q1…Q5 theo đề xuất (2026-12-28) -->
**Mockup (chủ DUYỆT 2026-12-28):** [`mockup-src/console.html`](mockup-src/console.html). Mở `#o1` … `#o8` để xem từng khung.
Ảnh: [o1 đăng nhập](mockup-shots/o1-console-dang-nhap.png) · [o2 collections](mockup-shots/o2-console-collections.png) · [o3 bản ghi + tạo mới](mockup-shots/o3-console-ban-ghi-tao-moi.png) · [o4 schema](mockup-shots/o4-console-schema.png) · [o5 rules](mockup-shots/o5-console-rules.png) · [o6 module đóng gói](mockup-shots/o6-console-modules-dong-goi.png) · [o7 bốn trạng thái](mockup-shots/o7-console-bon-trang-thai.png) · [o8 điện thoại](mockup-shots/o8-console-dien-thoai.png).
Chụp lại bằng Edge headless 1400 × 900, như các mockup khác: `msedge --headless=new --window-size=1400,900 --screenshot=<ảnh> "file:///…/docs/ui/mockup-src/console.html?one#o1"`.

**Người đọc:** điều phối / chủ (đã duyệt mockup và Q1…Q5), lane OB-L4 (làm sau khi duyệt), lane I (chủ của các màn web-shell được dùng lại).

## 1. Vì sao

Một bản cài Lean (`templates/tarball-app`) hôm nay chỉ có API: đăng nhập, collection `hello.note`, OpenAPI. Người dùng mới muốn xem dữ liệu và cấu hình mà không phải viết client. OB08-R2 thiếu hai thứ: màn collections / schema / rules, và một console do chính máy chủ phục vụ. Màn người dùng / vai / cài đặt (OB08-R1) đã có trong `@bizcity/web-shell`.

## 2. Ràng buộc (đã chốt khi giao việc)

- **Bật bằng tuỳ chọn, mặc định tắt:** `createServer({ console: true })`, cùng kiểu `openapi` / `auth`. Tắt ⇒ không có route nào dưới `/console/` (o1 ③). Mẫu tarball-app bật.
- **Một bộ UI:** dùng lại `@bizcity/web-shell` (`AuthScreen`, `users-screen`, `roles-screen`, `settings-screen`, form kit, data grid, sheet). Không có bộ thành phần thứ hai.
- **Chỉ API công khai:** mọi lời gọi qua route có trong `/api/v1/openapi.json`, mang vé của người đang đăng nhập. Không khoá quản trị, không khoá dịch vụ trong trình duyệt. Máy chủ kiểm quyền lại ở mỗi lời gọi.
- Console là tệp tĩnh + API; cài module, migrate vẫn là bước triển khai (CLI), không làm từ trình duyệt.

## 3. Khung và API dùng

| Khung | Nội dung | API (đã có) |
|---|---|---|
| o1 | ① đăng nhập · ② chủ đầu tiên bắt đổi mật khẩu tạm (`.owner-signin.txt`) · ③ console chưa bật | `POST /api/v1/auth/login`, `POST /api/v1/auth/change-password` (màn u1, u9 ④ của web-shell) |
| o2 | Collections: mỗi `defineEntity` người gọi đọc được | `GET /api/v1/meta/entities` (`core.meta.entities`, lọc theo quyền read, bỏ module đã tắt) |
| o3 | Bản ghi: danh sách phân trang con trỏ, sheet tạo mới dựng từ trường, lỗi trường kèm mã, `Idempotency-Key` mỗi sheet | route sinh từ `defineEntity`: list / get / create / update (`PATCH`) / archive |
| o4 | Schema (chỉ đọc; tạo / sửa collection từ màn: mockup m1…m5 DUYỆT 2026-12-30, [CONSOLE-COLLECTION-DRAFT.md](CONSOLE-COLLECTION-DRAFT.md) <!-- [2026-12-29 10:54 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 -->): trường, phần mở rộng của app, action và route | `entityMeta` qua `GET /api/v1/meta/entities` + `/api/v1/openapi.json` |
| o5 | Rules (chỉ đọc tới OB03-R2; collection khai `access` ⇒ màn sửa luật r1…r5, [CONSOLE-RULES.md](CONSOLE-RULES.md) <!-- [2026-12-29 11:13 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 -->): quyền mỗi action × vai, cách ly đơn vị | quyền trong `entityMeta.permissions`; vai từ `GET /api/v1/roles` (cần `users:write`; thiếu quyền ⇒ chỉ hiện mã quyền) |
| o6 | Module: tĩnh / đóng gói, băm lock, degraded, không nạp (kèm cách sửa); bật / tắt theo đơn vị | `GET /api/v1/modules` (`core.module.list`), `POST /api/v1/modules/:key/disable|enable` (có lý do, `settings:write`) |
| o7 | Bốn trạng thái: đang tải · rỗng · lỗi có cách sửa + mã · không có quyền; nút khoá có lý do; phiên bị thu hồi | — |
| o8 | Điện thoại 390 px: collections thành thẻ, bản ghi thành thẻ + trang sau, tạo trong sheet đáy, nút 44 px | — |

Menu của console: Data (Collections, Modules) · Access (Users, Roles, Rules) · Instance (Settings, API). Users / Roles / Settings là màn web-shell sẵn có. <!-- [2026-12-31 02:04 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users --> **Users đã gắn** (LF-04): `#/users` là màn Người dùng của web-shell (danh sách u2, trang một người u4, thêm u3, khoá u7), chạy trên `core.users.*` mà `createServer({ auth: true })` gắn sẵn (#1293).
  - Chỉ người có `users:write` thấy mục này trên menu; người khác mở thẳng `#/users` thì gặp trạng thái không có quyền, và lõi từ chối mọi lời gọi.
  - Các việc ghi do lõi yêu cầu xác thực lại (tạo với mật khẩu tạm, khoá, đặt lại mật khẩu) thì sheet hỏi mật khẩu của người quản trị.
  - Chưa có phạm vi đơn vị: chỉ gán được vai cho cả đơn vị, phần đơn vị chờ chủ.
  - <!-- [2026-12-31 02:22 AM Johnny Chu - Chu Hoàng Anh] OB-L4 console Roles --> **Roles đã gắn:** `#/roles` là màn Vai trò của web-shell (danh sách vai, ma trận quyền của một vai, sửa luật có lý do), chạy trên `core.roles.*`. Cũng chỉ người có `users:write` thấy. Sửa luật mở quyền rủi ro cao thì lõi đòi xác thực lại; console hỏi mật khẩu trong một sheet rồi gửi lại đúng lần lưu đó. Chỉ phạm vi cả đơn vị.
  - Settings vẫn là "Not on this instance".
  - Menu có test chặn L-312: test đơn vị so `NAV` với danh sách cố định, test trình duyệt so menu đã dựng với cùng danh sách.

## 4. Chỗ thiếu ở API (không làm trong bước mockup)

- **G1 — đã làm.** <!-- [2026-12-31 01:05 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — fields added to core.module.list --> `core.module.list` nay trả thêm (cộng thêm, bản cũ bỏ qua được): `source` (`static` | `artifact`), `artifact` (`file`, `sha256`, `lockedAt`), `degraded[]` (`need`, `mode`, `why`) và `notLoaded[]` (module có trong kế hoạch hoặc trong `module-artifacts.lock.json` mà không nạp, kèm lý do). o6 hiện cột Source (tĩnh / đóng gói + băm rút gọn · ngày lock), nhãn degraded và dòng "not loaded" có cách sửa, không có nút. Test: `packages/server/test/g1-module-source.test.mjs` (server thật) và test "G1 modules" trong `ob08-console-browser.test.mjs`.
- **G2 — không có số bản ghi.** `meta/entities` không đếm; o2 không có cột đếm. Không đề xuất action mới ở bước này.
- **G3 — tên chính sách RLS không có trong API công khai.** o5 dùng một câu cố định "cách ly đơn vị luôn bật".

## 5. Quyết định (chủ duyệt 2026-12-28, cả năm câu theo đề xuất)

- **Q1 — Ngôn ngữ màn:** **tiếng Anh mặc định** (Open Backend hướng dev quốc tế), tiếng Việt qua i18n của web-shell (`shell-messages`). Mockup viết tiếng Anh.
- **Q2 — Đường dẫn:** **`/console/`**, đổi được bằng `console: { path }`.
- **Q3 — Ai mở được console:** ~~mọi người đã đăng nhập~~ — **đổi theo chủ 2026-12-28:** "bật sẵn console và inspector với quyền cao nhất, các quyền khác không phải role admin tự động không hiện". <!-- [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — chủ chốt lại: chỉ vai cao nhất, người khác không thấy -->
  - Mẫu `tarball-app` bật sẵn `console: true` và Bàn soi (`core.inspect.*`): máy dev `INSPECTOR=dev` như cũ; bản thật `main.mjs` đặt `INSPECTOR=sampled` khi chưa đặt (lõi vẫn cấm `dev` ở bản thật, không nới).
  - Quyền mở: **`devtools:read`** (quyền lõi có sẵn, mức rủi ro cao). Vai quản trị (`owner`, vai `admin: true`) có mọi quyền nên có nó; vai khác không có trừ khi app cấp rõ. Không thêm quyền mới: Bàn soi đã gác bằng đúng quyền này, một quyền cho cả hai thì không lệch. Đổi được bằng `console: { permission }`.
  - Người khác **không thấy gì**, chặn ở máy chủ: mọi GET dưới `/console` trả đúng 404 của lõi như khi console tắt (cùng mã, cùng thân, không cookie, không CSP), trừ khi yêu cầu mang **vé console** — cookie HttpOnly · Secure · SameSite=Strict · `Path=/console/`, ký bằng khoá dẫn từ `JWT_SECRET`, sống 1 giờ, console tự gia hạn khi đang mở.
  - Đăng nhập dời sang trang trung tính **`/signin/`** (o1): trang này không nhắc tới console; đăng nhập xong nó hỏi `POST /api/v1/signin/next` — máy chủ trả `/console/` + vé cho người có quyền, `null` cho người khác (cùng dạng 200). Route này không phải action nên không có trong OpenAPI. Thanh Bàn soi chỉ vẽ trong console; `core.inspect.*` trả 403 cho người không có `devtools:read`, 401 cho khách, và vắng khỏi OpenAPI của họ.
  - Hệ quả: o7 "không có quyền" của console giờ chỉ gặp khi một vai có `devtools:read` mà thiếu quyền của từng màn.
- **Q4 — Sửa schema trên màn:** **không** ở bước này (schema là mã + migration; o4 nói cách sửa). <!-- [2026-12-30 05:38 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 --> **Đảo cho hồ sơ `dev` theo chủ 2026-12-30** (owner / 2026-12-30 / source=decision): tạo và sửa collection từ màn qua ba bước draft → plan → apply, chỉ ở `dev`, `devtools:write` + step-up; `prod` giữ quyết định cũ — xem [CONSOLE-COLLECTION-DRAFT.md](CONSOLE-COLLECTION-DRAFT.md) §5.
- **Q5 — Phục vụ tệp tĩnh:** **bản build của console đi kèm gói `@bizcity/server`**, không tải từ CDN. Lane R vẫn quyết cách đóng vào bản phát hành; mã giữ bước đóng gói ở một chỗ.

## 6. Checklist (sau khi duyệt)

**A — màn theo mockup:** o1 ①②③ · o2 · o3 danh sách + trang sau + sheet tạo + sửa + lưu trữ · o4 · o5 · o6 (cột đã có + cột G1) · o7 cho từng màn · o8.

**B — mã:** tuỳ chọn `console` trong `packages/server` (tắt mặc định, test: tắt ⇒ 404, bật ⇒ trang + không lộ khoá) · đọc routes từ OpenAPI (SDK OB07) · mẫu tarball-app bật · AT-01 mở console, đăng nhập, liệt kê `hello.note` · self-check trình duyệt cho mỗi màn.
