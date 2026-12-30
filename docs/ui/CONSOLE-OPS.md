# Console Open Backend — vận hành: Tệp, Việc nền, Sự kiện, Nhật ký, API playground (OB08-R3)

<!-- [2026-12-29 12:03 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — mockup trước, chưa có mã màn; chờ chủ duyệt -->

<!-- [2026-12-29 11:08 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — chủ duyệt 2026-12-29 ("đồng ý các đề xuất", OB-L0 chuyển): mockup p1…p8 và Q6–Q9 như viết -->
> **Trạng thái: đã duyệt** (chủ, 2026-12-29, "đồng ý các đề xuất", qua OB-L0). Duyệt cả mockup p1…p8 và các đề xuất Q6–Q9 ở §4 đúng như viết. Mã màn làm theo thứ tự Q6.

- Mockup: [`docs/ui/mockup-src/console-ops.html`](mockup-src/console-ops.html), khung p1…p8, 1400 × 900, mở `#p1` … `#p8`.
- Ảnh chụp: `docs/ui/mockup-shots/ops-p1.png` … `ops-p8.png`.
- Cùng khuôn với console o1…o8 (#1092, `docs/ui/CONSOLE.md`): menu thêm nhóm **Operate**.
- Mọi tên, mã, số liệu trên mockup là minh hoạ.

## 1. Ràng buộc

- **Ai mở được.** Console chỉ cho vai cao nhất, người khác không thấy (Q3, chủ 2026-12-28, mã ở #1100). Các màn dưới đây kế thừa luật đó. Trong console, mỗi nút ghi vẫn khoá theo quyền của action (vd `settings:write`), và máy chủ kiểm lại mọi lần gọi.
- **Chỉ API công khai đang có trên `main`.** Không thêm action mới ở bước này. API còn thiếu ghi ở §3 (G4…G7).
- **Playground:**
  - không giữ, không hiện khoá quản trị hay khoá dịch vụ, cũng không có ô để nhập khoá;
  - gọi bằng phiên của người đăng nhập (vé trong bộ nhớ, không hiện, không chép);
  - "Copy as curl" dùng `$TOKEN`, không bao giờ chèn vé thật;
  - lệnh ghi (`x-bizcity-action.effect = write`) luôn mở hộp xác nhận, phải đánh dấu "I understand this changes data", và mỗi lần gửi dùng một Idempotency-Key mới.
- **Dùng lại web-shell / ui-kit** của console #1100: State, Btn, Locked, Sheet, Badge, Chip, Search. Mỗi màn có bốn trạng thái (p7), vừa điện thoại (p8).

## 2. API của từng khung

| Khung | Đọc | Ghi (có xác nhận) | Quyền |
|---|---|---|---|
| p1 Tệp | `GET /api/v1/files/targets` (`core.files.targets`: đích dùng được với người gọi, `canUpload`, cỡ tối đa, kiểu nhận, dung lượng đã dùng / hạn mức) · `GET /api/v1/files?target=&id=` (`core.files.list`: tệp của một bản ghi, 200 mới nhất) — G4 đã làm <!-- [2026-12-30 12:55 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 --> | `POST /api/v1/files/upload` (multipart `target`, `id`, `file`; lỗi `FILE_TOO_LARGE` · `FILE_TYPE_NOT_ALLOWED` · `FILE_QUOTA_EXCEEDED`) · `POST /api/v1/files/link` (`core.files.link`: `attachmentId`, `ttlSec`, `inline`) · `POST /api/v1/files/link/revoke` | quyền của đích tải lên; `documents:read` cho link |
| p2 Việc nền | `GET /api/v1/jobs` (`core.jobs.list`: loại, nhịp, chờ / đang thử lại / dead, lần xong cuối, lỗi cuối ≤ 200 ký tự) | `POST /api/v1/jobs/:id/run` (`core.jobs.run`, chỉ cho **lịch**; ghi bằng chứng) | `documents:read` · `settings:write` |
| p3 Sự kiện | `GET /api/v1/system/events` (`core.events.status`: subscriber + chờ / xong / dead theo nơi nhận) · `GET /api/v1/notifications/stream` (SSE #1080, chuông của chính người dùng) | `POST /api/v1/system/events/replay` (`core.events.replay`: `consumer`, `from`, `to?`, `type?`, `subject?`; ghi bằng chứng) | `reports:read` · `settings:write` |
| p4 Nhật ký | `core.inspect.traces` / `trace` / `links` / `pack` (Bàn soi, `devtools:read`) · `GET /api/v1/evidence/:id` (`core.evidence.get`, kiểm băm) | — | `devtools:read` · `documents:read` |
| p5 · p6 Playground | `GET /api/v1/openapi.json` (lọc theo người gọi, `x-bizcity-action` = id · permission · effect · idempotency) | bất kỳ operation ghi nào trong tài liệu của người gọi, qua hộp xác nhận p6 | quyền của chính operation |

Ghi chú:

- **Luồng SSE.** `EventSource` không gửi được header Bearer, nên console đọc luồng bằng `fetch` + stream. Nối lại bằng `Last-Event-ID`; gặp `event: reset` thì tải lại danh sách.
- **Bàn soi ở bản thật.** Chế độ `sampled` không giữ câu SQL, chỉ giữ dấu vân, bảng và thời gian. Lõi chỉ thu khi có cờ lấy mẫu (`core.inspect.sample`, quyền `devtools:write`), và server không tự gắn action đó.

## 3. Chỗ thiếu API (đề xuất, chưa làm)

- **G4 — ĐÃ LÀM** <!-- [2026-12-30 12:55 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 --> (OB-L0 2026-12-30: thêm, chỉ HTTP, chỉ gắn khi `createServer({ files })`): `core.files.targets` + `core.files.list`, quyền `documents:read` + đích phải "dùng được" (có quyền của đích hoặc một quyền cùng nhóm; đích hoàn toàn ngoài quyền thì không hiện / 403) + kiểm bản ghi có thật của lõi (#1195) + `authorize` của đích ⇒ bản ghi của đơn vị khác 404; tệp riêng của người khác không bao giờ hiện. Ghi chú cũ: **không có API lõi liệt kê tệp hay đích tải lên.** Thiếu danh sách đính kèm của một bản ghi (hoặc của đơn vị, kèm dung lượng đã dùng / hạn mức) và danh sách đích tải lên app đã khai (key, quyền, giới hạn, kiểu nhận). Tới lúc đó, p1 chỉ mở được từ màn của bản ghi có sẵn danh sách tệp.
- **G5 — dead letter chỉ có số đếm.** `core.events.status` và `core.jobs.list` trả số dead, không trả từng dòng (sự kiện nào, lỗi gì, lúc nào). Thiếu một action đọc dòng dead theo nơi nhận (có trang), và có thể thêm phát lại theo id dòng thay vì theo khung thời gian.
- **G6 — không có luồng sự kiện miền trực tiếp.** Luồng SSE hiện có là chuông thông báo của người dùng, không phải đuôi `domain_events`. p3 chỉ hiện "Live" cho chuông.
- **G7 — không duyệt được nhật ký.** Bằng chứng chỉ mở được theo id. Nhật ký vận hành JSONL (run-log) và log máy chủ không có API đọc. p4 dùng Bàn soi cho các yêu cầu gần đây.

Các G này thuộc lane chủ của events / jobs / files (OB-L3) và lõi. OB-L4 không sửa các tệp đó; chỉ đề xuất.

## 4. Câu hỏi (đã duyệt 2026-12-29)

Chủ duyệt các đề xuất dưới đây đúng như viết.

- **Q6 — Thứ tự làm.** Đề xuất: p2 Việc nền và p3 Sự kiện trước, vì API đủ. Sau đó p5 / p6 Playground, rồi p4 Nhật ký. p1 Tệp làm sau cùng (chờ G4).
- **Q7 — Playground có chạy action ghi tiền / R3 không.** Đề xuất: có, như mọi lệnh ghi: hộp xác nhận + máy chủ quyết. Playground không thêm luật riêng.
- **Q8 — Bàn soi ở bản thật.** Đề xuất: p4 có nút "Sample 5 % for 15 min" khi app gắn `core.inspect.sample`. Không gắn thì nút khoá, kèm câu cách bật.
- **Q9 — Ngôn ngữ.** Đề xuất: tiếng Anh mặc định, tiếng Việt qua i18n, như Q1.

## 5. Checklist (sau khi duyệt)

<!-- [2026-12-29 11:21 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — bước 2: p2 + p3 theo Q6. Console không gắn JOBS_ACTIONS / EVENTS_ACTIONS: app gắn; không gắn thì màn nói cách gắn. Mỗi sheet một Idempotency-Key, chỉ gửi khi đã tick "I understand this changes data". -->

**A — màn theo mockup:**

- [x] p1 (danh sách tệp + sheet tải lên + link ký + thu hồi có xác nhận) — #/files?target=&id= <!-- [2026-12-30 12:55 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 -->: chọn đích + mã bản ghi (nằm trong URL), bảng tệp, chip dung lượng đã dùng / hạn mức; Tải lên… gửi multipart thật, lỗi `FILE_TOO_LARGE` · `FILE_TYPE_NOT_ALLOWED` · `FILE_QUOTA_EXCEEDED` nói bằng lời trong sheet; Lấy đường dẫn… (`core.files.link`, 30 s / 5 phút / 15 phút, inline khi kiểu an toàn) + nút Chép; Thu hồi đường dẫn… qua hộp xác nhận; người chỉ có `documents:read` thấy tệp nhưng nút Tải lên / Thu hồi bị khoá kèm lý do; máy chủ không bật files ⇒ màn nói cách bật; ảnh `docs/ui/console-shots/ops-p1-pick.png`, `ops-p1-empty.png`, `ops-p1-upload-sheet.png`, `ops-p1-files.png`, `ops-p1-link.png`, `ops-p1-revoke-confirm.png`, `ops-p8-phone-files.png`;
- [x] p2 (danh sách + Run now có xác nhận) — #/jobs, `feat/ob08-r3-jobs-events`; huỷ một lượt chờ (`core.jobs.cancel`) đã lên màn <!-- [2026-12-30 01:49 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel -->: hàng có lượt đang chờ có nút **Huỷ một lượt…**; sau **Chạy ngay**, màn hiện mã sự kiện của lượt vừa xếp kèm nút **Huỷ lượt này…**. Sheet huỷ nhận đúng một trong hai: mã sự kiện, hoặc lượt cron dạng YYYY-MM-DDTHH:MM. Nút huỷ chỉ bật khi đã tick "I understand this changes data", mỗi sheet một Idempotency-Key. Máy chủ từ chối thì sheet nói bằng lời: không có lượt, hoặc lượt không còn chờ (trạng thái, số lần thử). Thiếu `settings:write` hoặc app không gắn action thì nút khoá kèm lý do. Không có khung mockup riêng; sheet dùng lại khuôn của Run now (OB-L0 2026-12-30);
- [x] p3 (bảng nơi nhận + Replay có xác nhận + chip Live) — #/events; chip Live (bước 3) <!-- [2026-12-29 12:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 --> đọc luồng chuông của chính người dùng bằng fetch + Bearer + `Last-Event-ID`, nối lại khi `end reconnect` hoặc rớt mạng (1 s → 30 s), `reset` ⇒ tải lại số liệu, app không gắn luồng ⇒ chip "Live off" nói cách gắn; chưa có luồng sự kiện miền (G6);
- ảnh bản dựng thật (bước 2) <!-- [2026-12-29 11:26 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 -->: `docs/ui/console-shots/ops-p2-jobs.png`, `ops-p2-run-sheet.png`, `ops-p3-events.png`, `ops-p3-replay-sheet.png`, `ops-p8-phone-jobs.png` (sinh bằng `packages/server/test/fixtures/console-shots.mjs`);
- [x] p4 (yêu cầu gần đây + một lượt + tra bằng chứng) — #/logs (bước 4) <!-- [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 -->: bảng yêu cầu từ `core.inspect.traces` (50 gần nhất, kết quả ổn / bị từ chối / lỗi), một trace trong URL (`trace`) với mã trả về, action, span, sự kiện + nơi nhận, bằng chứng (bấm ⇒ tab Bằng chứng), tải gói truy vết, mở trong thanh Bàn soi; dòng chế độ Bàn soi; nút "Sample 5 % for 15 min" / "Stop sampling" (Q8) chỉ dùng được khi app gắn `core.inspect.sample` và Bàn soi ở `sampled`, không thì khoá kèm lý do và cách bật, gửi qua hộp xác nhận; tab Bằng chứng tra một mã (`core.evidence.get`, app gắn `EVIDENCE_ACTIONS`) với kết quả kiểm băm; ảnh `ops-p4-logs.png`, `ops-p4-trace.png`, `ops-p4-evidence.png`. Chưa có danh sách bằng chứng / log chạy (G7);
- [x] p5 (danh sách operation + form từ schema + gửi lệnh đọc) — #/playground (bước 4) <!-- [2026-12-29 03:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 -->: chỉ operation trong OpenAPI của chính người gọi, tìm theo id / đường dẫn, chọn operation nằm trong URL (`op`), gửi bằng phiên đăng nhập (vé không hiện), kết quả: mã · ms · request id · JSON (cắt ở 20 000 ký tự); "Copy as curl" dùng `$TOKEN`;
- [x] p6 (xác nhận lệnh ghi) — hộp xác nhận: yêu cầu, action + quyền, đơn vị, người gửi, Idempotency-Key mới cho mỗi lần gửi (gửi hỏng thì lần sau lấy khoá mới và phải tick lại), cảnh báo không phải môi trường thử; ảnh `ops-p5-playground.png`, `ops-p6-write-confirm.png`, `ops-p8-phone-playground.png`;
- [x] p7 cho từng màn <!-- [2026-12-30 01:35 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 p8 -->: `packages/server/test/ob08-console-browser.test.mjs` mở console thật trong Edge / Chrome không giao diện, với app mẫu trên Fastify + Postgres thật. Với từng màn p1 Tệp, p2 Việc nền, p3 Sự kiện, p4 Nhật ký, p5 Playground, test giữ yêu cầu đọc của màn đó để thấy trạng thái đang tải, làm rỗng câu trả lời thật để thấy câu "rỗng" riêng của màn, trả 500 để thấy lỗi kèm mã và request id rồi bấm Retry để tải lại, và trả 403 để thấy trạng thái không có quyền. Người chỉ có quyền đọc thấy Run now, Replay và nút lấy mẫu bị khoá kèm lý do. Test này tìm ra một lỗi: Playground bỏ mất mã lỗi và request id của máy chủ; đã sửa trong `loadOpenApi`;
- [x] p8 <!-- [2026-12-30 01:35 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 p8 -->: cùng test, ở 390 px mỗi màn chỉ còn một cột, không cuộn ngang, menu thành dải ngang, bảng thành thẻ có nhãn cột, nút cao ít nhất 44 px; sheet Run now mở từ đáy, rộng hết màn, nút chân cao ít nhất 44 px. Ở 1400 px bảng vẫn có đầu cột. Kiểm đột biến: tắt khối `@media (max-width: 720px)` thì cả 5 test p8 đỏ; coi 403 là lỗi thường thì cả 5 test "no permission" đỏ.

**B — mã:**

- đọc operation / route từ OpenAPI của người gọi (đã có ở #1100);
- không ô khoá; test: không tệp console nào chứa `x-api-key` hay `kt_…`;
- lệnh ghi luôn qua hộp xác nhận (test mô hình);
- luồng SSE bằng fetch có Bearer và `Last-Event-ID`;
- test Fastify + Postgres thật cho từng màn: chủ thấy, người không có quyền bị máy chủ từ chối;
- ảnh trình duyệt cạnh khung mockup.
