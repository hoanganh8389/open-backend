<!-- [2026-11-30 08:41 PM Johnny Chu - Chu Hoàng Anh] LOI-DA-GAP L-68 — README của @bizcity/web-shell: dựng giao diện app bằng khung -->
# @bizcity/web-shell

Khung giao diện của Open Backend: vẽ màn **danh sách / form / chi tiết** từ metadata máy chủ (`core.meta.screens`), cùng chân trang phiên bản, màn Tổng quan, thanh Bàn soi và khe mở rộng. React 18 là phụ thuộc ngang hàng; gói không kèm bundler (ADR-0005).

Ví dụ chạy được từ đầu tới cuối: [`examples/`](../../examples/README.md) (sổ tài sản, đơn xin nghỉ).

## Dựng một app trong 5 bước

1. **Máy chủ** — khai thực thể + màn (`defineEntity`, `defineScreen`), gắn action bằng `mountActions`. Fastify của app phải có bộ kiểm zod:
   `app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler)` (`fastify-type-provider-zod`).
2. **Bảng tuyến** — đưa cho trình duyệt `{ <mã action>: { method, path, write } }` từ chính các action đã gắn (xem `examples/app.mjs`).
3. **Gọi action** — `createHttpCall(routes, { headers })` ⇒ hàm `call`. Quy ước: `call` trả **đầu ra của action** (list ⇒ `{ data, meta }`, get ⇒ bản ghi), lỗi ném đúng phong bì lõi `{ code, message, details, requestId, status }`.
4. **Vẽ màn** — `call('core.meta.screens', { key })` ⇒ `<ScreenRenderer meta call route onRoute />`. Giữ `route` trên URL (R-ROUTE).
5. **Kiểu** — nạp `tokens.css` của `bizcity_ux@1`, rồi `<ScreenStyles />` (màn), `<DashboardStyles />` (Tổng quan, chân trang), `<InspectorStyles />` (Bàn soi, khi bật).

## Mục xuất

| Đường | Có gì |
|---|---|
| `@bizcity/web-shell` | mọi mục dưới đây |
| `/components` | `ListScreen`, `FormSheet`, `DetailScreen`, `ScreenRenderer`, `DocumentDetail`, `EntityActivities`, `MyTasks`, `NotificationBell`, `RefPicker`, `RefLabel` |
| `/model` | hàm thuần: URL danh sách, kiểm form (`validateForm`), `formInput` (bỏ ô chỉ đọc / bị che), `runBulk` + `bulkSummary` (hàng loạt báo từng dòng) |
| `/field-kinds` | sổ kiểu trường (`fieldKind`, `registerFieldKind`); số / tiền là chuỗi thập phân, không `Number` |
| `/action-client` | `createHttpCall`, `buildRequest` |
| `/slots` | khe mở rộng công khai (`Slot`, `registerSlotWidget`, `SlotRegistry`); danh sách khe ở `slots.lock.json` (chỉ thêm) |
| `/footer` | `OpenSilkFooter` — "Open Backend phiên bản x" từ `core.meta.about` |
| `/dashboard`, `/dashboard-css` | `DashboardScreen` + CSS |
| `/inspector-bar`, `/inspector-css` | thanh Bàn soi (`registerInspectorBar()` cắm vào khe `shell:footer:before`) |
| `/screen-css` | `ScreenStyles` — CSS các màn, chỉ token |
| `/auth-screen`, `/auth-model` | <!-- [2026-12-07 10:37 PM Johnny Chu - Chu Hoàng Anh] S003-21 --> `SignInScreen` (u1: đăng nhập · quên mật khẩu · tạm khoá), `ChangePasswordScreen` (u9: bắt đổi mật khẩu tạm), `SignOutButton` (thu hồi phiên ở máy chủ rồi mới báo app), `AuthStyles`; <!-- [2026-12-07 11:09 PM Johnny Chu - Chu Hoàng Anh] S003-21 --> `AcceptInviteScreen` (u9 ①), `ResetPasswordScreen` (u9 ②), `AuthLinkInvalid` (u9 ③), `PasswordMeter`; `parseAuthLink` đọc liên kết trong thư; hàm thuần `signInInput`, `authProblem`, `nextAfterSignIn`. App dùng màn này, không tự vẽ màn đăng nhập |

<!-- [2026-12-28 07:37 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB07R1 — dùng api-client ngoài monorepo -->
## Dùng khách API ngoài monorepo (`/api-client`)

Dự án Node ≥ 18 hoặc trình duyệt, không cần React, không cần workspace của kho này:

```sh
npm install https://github.com/hoanganh8389/open-backend/releases/download/v<bản>/<tệp web-shell>.tgz
```

(Tên tệp đúng của mỗi bản in ra khi đóng gói bằng `node tools/dong-goi.mjs`, cũng có ở trang phát hành.) React là peer **tuỳ chọn**: npm không kéo React vào khi bạn chỉ dùng `api-client`.

```js
import { createClient, isApiError } from '@bizcity/web-shell/api-client';

const api = createClient({
  base: 'https://api.example.vn',
  onSession: (s) => save(s),            // lưu vé mới sau mỗi lần làm mới (null = đã đăng xuất / làm mới hỏng)
  // token, refreshToken: phiên đã lưu từ lần trước
});
await api.login({ tenantCode: 'acme', email, password });
const n = await api.call('lean.note.create', { title: 'Xin chào' }, { idempotencyKey: 'note-0001' });
await api.call('lean.note.update', { id: n.id, title: 'Đã sửa' });
const { items, nextCursor } = await api.list('lean.note.list', { limit: 20 });
try { await api.call('lean.note.get', { id: '999' }); } catch (e) { if (isApiError(e, 'NOT_FOUND')) { /* e.status, e.requestId */ } }
await api.logout();
```

- Tuyến đọc từ `GET /api/v1/openapi.json` của máy chủ (chỉ những action người gọi được gọi); máy chủ phải gắn `mountOpenApi`. Gọi action theo mã, không viết URL tay.
- Phiên tự làm mới: vé truy cập hết hạn (hoặc 401) ⇒ một lần `core.auth.refresh` chung cho mọi lời gọi đang chạy, rồi gửi lại cùng `Idempotency-Key`. Gọi `api.refresh()` để làm mới chủ động.
- Hai máy khách giữ chung một vé làm mới (`refreshTransport: 'body'`) mà cùng làm mới <!-- [2026-12-28 11:44 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE -->: máy đến sau chỉ nhận vé truy cập, `onSession` được gọi **không có** `refreshToken` và máy khách bỏ vé cũ. Nơi lưu chung thì đừng ghi đè vé mới của máy kia bằng phiên không có `refreshToken`. Hết hạn vé truy cập ⇒ `UNAUTHORIZED`, đăng nhập lại. Trình duyệt cùng gốc dùng `refreshTransport: 'cookie'` thì không gặp: lần làm mới sau lấy cookie mới (ADR-0027).
- Bằng chứng: [`packages/platform/test/ob07-r1-packed-client.test.mjs`](../platform/test/ob07-r1-packed-client.test.mjs) đóng gói bằng `pnpm pack`, cài bằng npm vào thư mục tạm ngoài kho, rồi chạy đăng nhập · làm mới · tạo / đọc / sửa / lưu trữ trên máy chủ Fastify + PostgreSQL thật; gói import tên gói không khai trong `dependencies` / `peerDependencies` ⇒ test đỏ.

## Luật (đọc trước khi sửa gói)

- Mọi đọc / ghi qua `call`; không `fetch` riêng trong thành phần. Giao diện **không tự kiểm quyền** — máy chủ lọc nút / trường trong metadata và chặn khi bị lách.
- Màu chỉ token (`var(--…)`), không mã hex (SC-UX-1); có bản điện thoại (≤ 640 px).
- Nút ghi khoá khi đang chạy; sau action trên màn chi tiết thì **đọc lại bản ghi** (đầu ra action không phải bản ghi).
- Tiền / số: không `Number` / `parseFloat`; ngày hiện `dd/mm/yyyy`, gửi lên `YYYY-MM-DD`.
- Không dùng `ref` / `key` làm tên prop.
- Lỗi đã gặp và cách phòng: [`docs/LOI-DA-GAP.md`](../../docs/LOI-DA-GAP.md) (nhóm B).

## Kiểm

`pnpm test` chạy `packages/web-shell/test/*.test.mjs`: hàm thuần, render máy chủ, và app mẫu qua HTTP thật (`app-mau-http.test.mjs`, cần `TEST_DATABASE_URL`). Ảnh chạy thật ở `examples/anh/`, bộ chụp mockup ở `test/chup/`.
