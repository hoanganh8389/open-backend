# Open Backend — chuẩn thương hiệu

<!-- [2026-11-29 08:14 PM Johnny Chu - Chu Hoàng Anh] BRAND — chủ chốt: tên sản phẩm của open-core là Open Silk; câu chuyện sợi chỉ đỏ; giữ tên repo, tên gói, BizCity là công ty. -->
<!-- [2026-11-29 09:48 PM Johnny Chu - Chu Hoàng Anh] BRAND — chủ chốt 2026-11-29: "Giữ tên open-silk", "chấp nhận tên mới, sửa brand" (repo GitHub đã đổi open-core → open-silk) -->

> **Chốt 2026-11-29.** Tài liệu này là nguồn duy nhất cho tên gọi. Khi một tài liệu khác viết khác, sửa tài liệu đó theo đây.

<!-- [2026-12-27 11:07 PM Johnny Chu - Chu Hoàng Anh] OBM-1 — chủ 2026-12-27: OpenSilk / Open Silk đổi thành Open Backend (opensilk-growth docs/OPEN-BACKEND-MIGRATION.md) -->
> **Đổi tên 2026-12-27.** Sản phẩm tên **Open Backend** (trước đây là OpenSilk / Open Silk): nền tảng backend mã nguồn mở, tự host được, dẫn dắt bằng kinh nghiệm, cho lập trình viên và AI Agent. **Silk** là phát kiến đặc trưng của Open Backend (Business Silk, Trust Silk), không phải sản phẩm riêng. Repo đã đổi từ `open-silk` thành `open-backend` ngày 2026-12-27 (cùng repository id; URL cũ vẫn chuyển hướng — **không bao giờ tạo lại repo `hoanganh8389/open-silk`**). <!-- [2026-12-27 11:31 PM Johnny Chu - Chu Hoàng Anh] OBM-3 --> Định danh máy giữ nguyên: ID Silk `hoanganh8389/open-silk:…`, `open-silk:L-nn`, marker `opensilk:*`, `OPENSILK_*`, lệnh `opensilk`, namespace chữ ký `opensilk-release`, gói `@bizcity/*`. Các mục §3 trở đi giữ câu chuyện của tên cũ làm lịch sử.

<!-- [2026-12-28 05:01 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — chủ giao 2026-12-28: Open Backend là thương hiệu chính thức; One Silk là trụ cột kinh nghiệm (Business Silk + Trust Silk); §1 sửa tên repo hiện hành; §3–4 đánh dấu lịch sử -->
## 0. Câu giới thiệu chuẩn (dùng ở lần nhắc đầu)

> Open Backend (trước đây là OpenSilk / Open Silk) là nền tảng backend mã nguồn mở, có thể tự triển khai, dành cho developer và AI agents. One Silk là trụ cột tích lũy và truyền thừa kinh nghiệm của Open Backend, gồm Business Silk (sợi kinh nghiệm nghiệp vụ) và Trust Silk (sợi kinh nghiệm kỹ thuật và độ tin cậy). Các sợi kinh nghiệm được tích lũy, kiểm chứng, quản lý phiên bản và tái sử dụng trong quá trình xây dựng, vận hành và phát triển phần mềm.

> *Open Backend (formerly OpenSilk / Open Silk) is an open-source, self-hostable backend for developers and AI agents. One Silk is a foundational experience pillar of Open Backend, comprising Business Silk (real-world business experience) and Trust Silk (engineering and reliability experience). These experience threads are accumulated, verified, versioned and reused throughout software development and operations.*

- Giữ ngôn ngữ của từng tài liệu; được viết lại câu cho hợp giọng, không đổi nghĩa.
- Ghi chú tên cũ chỉ ở **lần giới thiệu đầu** của tài liệu kiến trúc / lộ trình chính, kèm liên kết về tệp này; không lặp ở mọi đoạn.

## 1. Tên

| Dùng ở đâu | Viết | Ví dụ |
|---|---|---|
| Tên sản phẩm, trong câu văn, tiêu đề, giao diện | **Open Backend** | "Open Backend lo phần app nào cũng cần." |
| Kèm đơn vị làm ra | **Open Backend — by BizCity** | chân trang, trang giới thiệu |
| Tên repo, URL, đường tải bản phát hành (từ 2026-12-27) | **`open-backend`** | `hoanganh8389/open-backend`, `https://github.com/hoanganh8389/open-backend/releases/download/v0.9.17/…` |
| Ghim và đường dẫn cũ đã ghi (vẫn chuyển hướng, đổi ở lần nâng lõi kế tiếp) | `open-silk` (2026-11-29 → 2026-12-27), `open-core` (trước 2026-11-29) | `https://github.com/hoanganh8389/open-silk/releases/download/v0.7.0/…` trong một app đã ghim |
| Định danh máy giữ nguyên (không đổi khi đổi tên) | ID Silk, mã lỗi, marker, biến, lệnh, chữ ký | `hoanganh8389/open-silk:trust.idempotency`, `open-silk:L-12`, `opensilk:*`, `OPENSILK_*`, lệnh `opensilk`, namespace `opensilk-release` |
| Mã định danh máy của nhân (giữ nguyên) | `open-core` | `"id": "open-core"` trong `bizcity.app.json`, `requires: { "open-core": "^1.0" }` của app, khoá trong `scoreboard.json` |
| Tên gói npm | `@bizcity/*` (giữ nguyên) | `@bizcity/platform`, `@bizcity/module-sdk` |
| Công ty, nhãn hiệu, bản quyền | **BizCity** | `Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity` |

- **Không viết:** "OpenBackend", "Open-Backend", "open backend" trong câu văn; tên cũ "OpenSilk", "Open Silk" chỉ dùng khi nói lịch sử hoặc trong ghi chú "trước đây là OpenSilk"; "Open-Core" hay "Bizcity Core" để chỉ sản phẩm.
- **Repo đã đổi tên hai lần:** `open-core` → `open-silk` (2026-11-29, chủ chấp nhận) <!-- [2026-11-29 09:48 PM Johnny Chu - Chu Hoàng Anh] BRAND — chủ chốt 2026-11-29: "Giữ tên open-silk", "chấp nhận tên mới, sửa brand" (repo GitHub đã đổi open-core → open-silk) --> rồi `open-silk` → `open-backend` (2026-12-27). GitHub chuyển hướng tên cũ sang tên mới — kể cả đường tải bản phát hành — **chỉ khi không có repo nào khác mang tên cũ**. Luật: **không bao giờ tạo lại repo `hoanganh8389/open-core` hay `hoanganh8389/open-silk`**; tài liệu và đường cài mới viết **`open-backend`**; app đang ghim đường cũ chuyển sang đường mới ở lần nâng lõi kế tiếp. <!-- [2026-12-28 05:01 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — đường cài mới viết open-backend (thay câu cũ "viết open-silk") -->
- **Vì sao giữ mã `open-core` và gói `@bizcity/*`:** đó là mã máy đọc (manifest, `requires`, bảng điểm, đường import). Đổi làm mọi app đang cài lõi (open-cake, open-ketoan, open-kiot…) gãy. Nếu đổi thì có lộ trình riêng, đi cùng một bản phát hành.
- **Tên app trong hệ sinh thái giữ nguyên:** open-cake, open-ketoan, open-kiot, open-pos… Mỗi app là một hạt; Open Backend là nền, Silk là sợi chỉ kinh nghiệm.
- **Hai nghĩa của chữ "Silk" — đừng lẫn:** *Open Silk* / *OpenSilk* (kèm chữ Open, viết liền hay tách) là **tên cũ của sản phẩm** ⇒ trong văn hiện hành viết Open Backend (vd "Open Silk Kernel" ⇒ "Open Backend Kernel"). *Silk* đứng riêng (Business Silk, Trust Silk, Silk Thread, Silk Completion Gate, Silk maturity) là **tài sản kinh nghiệm** ⇒ giữ nguyên. Không bao giờ đổi một khái niệm Silk thành "Backend".

<!-- [2026-12-28 05:01 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — định nghĩa One Silk, luật, thứ tự ưu tiên, bảng kiểm thương hiệu -->
## 1a. One Silk — trụ cột kinh nghiệm

**One Silk** là trụ cột tích lũy và truyền thừa kinh nghiệm của Open Backend, gồm hai loại sợi:

| Sợi | Chứa gì |
|---|---|
| **Business Silk** | kinh nghiệm nghiệp vụ thật: mục đích, tình huống, quy tắc, ngoại lệ, quyết định, bài học, hợp đồng và bằng chứng liên quan |
| **Trust Silk** | kinh nghiệm kỹ thuật, vận hành, độ tin cậy: bất biến, sự cố, nguyên nhân, cách phòng, property test, conformance, đối soát, bằng chứng kiểm chứng |

**One Silk không phải** sản phẩm, runtime, framework hay một thương hiệu thay thế. Nó không thêm phụ thuộc runtime bắt buộc nào.

**One Silk thống nhất**, theo các chuẩn đang có (không đặt chuẩn mới): định danh (ID Silk), phiên bản, nguồn gốc, kiểm chứng ([Silk Completion Gate](phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/56-SILK-COMPLETION-GATE.md)), độ trưởng thành ([Silk maturity](phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/59-SILK-MATURITY.md)) và tái sử dụng (`bizcity_silk_thread@1` ở bizcity-platform; sợi của repo này ở [`docs/silk/`](silk/index.json)).

**Luật:**
- Một Silk ≠ một module ≠ một test. Module là mã chạy; test là phép kiểm; Silk là kinh nghiệm có nguồn, có thể dẫn tới module và test.
- Không ép mỗi PR phải có hai Silk. Mỗi việc chọn đúng một: **CREATE** · **EVOLVE** · **REUSE** · **NO-OP** (đổi tên, sửa chữ, việc không đổi nghiệp vụ hay độ tin cậy ⇒ NO-OP).
- Không lẫn One Silk với Business Continuity Spine (`bizcity_spine@1`, luồng dữ liệu), Module SDK (`@bizcity/module-sdk`, cách viết module) hay chủ quyền dữ liệu (ai được ghi, sổ kế toán chỉ do Accounting Kernel ghi).
- Không tạo framework, registry, chuẩn hay scoreboard thứ hai cho Silk. Dùng `bizcity_silk_thread@1`, `docs/silk/index.json`, bảng Silk maturity hiện có.

**Thứ tự ưu tiên khi tài liệu nói khác nhau:** (1) quyết định có ngày của chủ; (2) câu chữ quảng bá: opensilk-growth `brand/messaging.json`; (3) luật kỹ thuật của Silk: `bizcity_silk_thread@1` ở bizcity-platform; (4) cách viết tên trong repo này: tệp này. Tài liệu thấp hơn sửa theo tài liệu cao hơn; ghi lý do trong PR.

## 1b. Bảng kiểm thương hiệu (người và agent, trước khi gửi PR tài liệu)

1. Văn hiện hành viết **Open Backend**; tên repo / URL mới viết `open-backend`.
2. Tên cũ OpenSilk / Open Silk chỉ ở lần giới thiệu đầu ("trước đây là…", liên kết về tệp này) hoặc khi kể lịch sử.
3. Không đổi định danh máy (§1), tên repo khác (`opensilk-growth`, `opensilk-benchmarks`, `opensilk-skills`, `opensilk-kit`), tên phase, mã luật, khoá bảng điểm, logo.
4. Không sửa lịch sử: dấu R-SIG, mục CHANGELOG đã phát hành, ADR đã chấp nhận, CLAIMS / LANES cũ, biên bản, bằng chứng đã ký. Cần thì thêm ghi chú.
5. Không sửa tay khối sinh (`<!-- opensilk:…:start/end -->`, khối `bizcity:loi-truoc`, scoreboard máy sinh): sửa nguồn rồi sinh lại; nguồn ở repo khác ⇒ ghi việc chặn trong PR.
6. "Silk" tài sản kinh nghiệm giữ nguyên; One Silk viết đúng định nghĩa §1a; Silk của PR ghi một trong CREATE / EVOLVE / REUSE / NO-OP.
7. Không thay hàng loạt bằng regex; xem từng chỗ.

## 2. Logo và màu

<!-- [2026-11-29 08:27 PM Johnny Chu - Chu Hoàng Anh] BRAND — chủ duyệt logo opensilk (chữ đen, chấm đỏ trên chữ i, sợi chỉ đỏ đi qua chữ o); màu đo từ ảnh gốc -->

![opensilk](brand/opensilk-logo.png)

- **Nhãn chữ:** `opensilk` — một từ, chữ thường, đen. Chỉ dùng trong logo cũ; trong câu văn viết **Open Backend** (§1). Logo mới chờ chủ duyệt.
- **Hai chi tiết đỏ, cùng một ý:** chấm trên chữ **i** là một điểm dữ liệu (một mã, một chứng từ); **sợi chỉ đỏ** luồn qua chữ **o** rồi chạy dài dưới cả chữ là luồng dữ liệu nối mọi app.
- **Tệp gốc:** [`docs/brand/opensilk-logo.png`](brand/opensilk-logo.png) (2172 × 724, nền trắng). Bản SVG và bản nền tối: chưa có.

| Màu | Mã | Dùng cho | Đo từ |
|---|---|---|---|
| **Đỏ sợi chỉ** | `#E6040E` | điểm nhấn duy nhất: chấm, sợi chỉ, nút chính, trạng thái "đang chạy qua" | trung bình 13 × 13 điểm ảnh giữa chấm đỏ (sợi chỉ đo được `#E60003`, cùng màu, lệch do khử răng cưa) |
| **Mực** | `#13171A` | chữ logo, tiêu đề | trung bình 13 × 13 điểm ảnh trên nét chữ **l** |
| **Nền** | `#FFFFFF` | nền logo | góc ảnh (`#FEFEFE`) |

**Token giao diện** (`bizcity_ux@1`, chủ chốt 08:44 PM 29/11): <!-- [2026-11-29 08:44 PM Johnny Chu - Chu Hoàng Anh] BRAND — thêm --brand / --brand-ink, giữ --primary xanh -->
- **Thêm** `--brand: #E6040E` và `--brand-ink: #13171A`. **Giữ** `--primary: #1f6bf2` (xanh) cho nút chính, chip, dòng đang chọn — mockup f1–f20 đã duyệt không đổi.
- Đã có ở bản chép token của Open Backend (`docs/ui/mockup-src/tokens.css`). Token gốc ở `packages/ui-kit` của open-cake: thêm khi open-cake lên bản lõi kế tiếp (ghi ở LANES), lõi không sửa repo khác.
- `--destructive` (`#c92222`) cũng là đỏ, gần `--brand` ⇒ không đặt điểm nhấn thương hiệu cạnh thông báo lỗi.

**Luật dùng:**
- Đỏ là điểm nhấn, không làm nền lớn; mỗi màn tối đa một vùng đỏ nổi bật, đúng như logo chỉ có một chấm và một sợi chỉ.
- Không đổi màu, không kéo méo, không tách sợi chỉ khỏi chữ; chừa khoảng trống quanh logo ít nhất bằng chiều cao chữ **o**.
- Không dùng đỏ cho lỗi trong giao diện quản trị nếu cùng màn đã có đỏ thương hiệu — lỗi dùng màu lỗi của bộ token (`bizcity_ux@1`), để "đỏ = sợi chỉ" không bị hiểu nhầm là "đỏ = hỏng".

<!-- [2026-12-28 05:01 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — §3–4 là lịch sử của tên cũ -->
## 3. Câu chuyện: sợi chỉ đỏ (lịch sử — tên cũ Open Silk)

> **Lịch sử, giữ nguyên.** Câu chuyện dưới đây viết khi sản phẩm còn tên Open Silk (2026-11-29 → 2026-12-27). Không dùng làm câu quảng bá hiện hành; câu hiện hành ở §0 và opensilk-growth `brand/messaging.json`. Ý sợi chỉ xuyên suốt dữ liệu nay là Business Continuity Spine (§5), khác One Silk (§1a).

Doanh nghiệp không dùng một phần mềm. Họ dùng hàng chục: bán hàng, kho, khách hàng, nhân sự, kế toán. Mỗi phần mềm một repo, một nhóm làm, một cơ sở dữ liệu. Vấn đề không nằm ở từng phần mềm, mà ở **khoảng trống giữa chúng**: món hàng bên bán một mã, bên kho một mã, sang kế toán gõ lại; cuối tháng đối chiếu bằng Excel.

**Open Silk là sợi chỉ đỏ đi qua khoảng trống ấy.**

- **Sợi chỉ, không phải tấm vải.** Open Silk không gộp các app thành một khối. Mỗi repo vẫn độc lập: chạy riêng được, phát hành riêng, tắt đi thì phần còn lại không sập.
- **Một sợi, xuyên suốt.** Cùng một mã cho một món hàng, một khách, một kho, ở mọi app. Cùng một chuỗi chứng từ từ đơn đặt tới bút toán. Cùng một kiểu sự kiện để các app nói chuyện.
- **Màu đỏ: nhìn thấy được.** Cầm một mã bất kỳ, lần theo sợi chỉ ra cả câu chuyện: ai lập, ai duyệt, sinh ra từ đâu, đang ở bước nào. Minh bạch là mặc định, không phải tính năng thêm.
- **Lụa: bền và mảnh.** Hợp đồng dữ liệu nhỏ, rõ, có phiên bản, có bộ kiểm. Thêm một app không phải viết lại cơ chế tích hợp.

Một câu: **Hàng chục repo độc lập, một luồng dữ liệu thống nhất, xuyên suốt, minh bạch.**

## 4. Khẩu hiệu (lịch sử — tên cũ)

> **Lịch sử, không dùng ở tài liệu mới.** Khẩu hiệu hiện hành do opensilk-growth `brand/messaging.json` giữ ("Build any app. Own your backend. Inherit real-world experience." · "Agent Less. Build More.").

| Dùng | Câu |
|---|---|
| Chính | **Open Silk — sợi chỉ đỏ của dữ liệu doanh nghiệp.** |
| Phụ | Hàng chục repo độc lập. Một luồng dữ liệu xuyên suốt. |
| Tiếng Anh | *The red thread through your business data.* · *Standalone by default. Connected by design.* |

## 5. Từ vựng theo câu chuyện

| Khái niệm kỹ thuật | Cách nói theo câu chuyện | Giữ tên kỹ thuật ở mã |
|---|---|---|
| ba trụ cột Danh mục · Chứng từ · Đồng bộ | ba lớp của sợi chỉ | `master-data`, `document-spine`, `events` / `sync` |
| Business Continuity Spine | sợi chỉ xuyên suốt | `bizcity_spine@1` |
| app (open-cake, open-ketoan…) | hạt xâu trên sợi chỉ | khoá app trong `bizcity.app.json`, `scoreboard.json` |
| chuỗi chứng từ, lưu vết | lần theo sợi chỉ | `document_links`, `audit_logs` |

## 6. Phạm vi lần đổi này và việc còn lại

> Danh sách dưới ghi lần đổi 2026-11-29 (lịch sử). Lần đổi 2026-12-27 (Open Backend, OBM-1…3) và 2026-12-28 (BRAND-V2: tài liệu hiện hành + One Silk) ghi ở CHANGELOG; việc còn lại của BRAND-V2 (JSON / SVG / template / khối sinh ở repo nguồn) ghi ở PR của đợt đó.

- **Đã đổi:** README, AGENTS, ARCHITECTURE, ECOSYSTEM, FOUNDATION (phần mở đầu), mục lục phase, mô tả trong `package.json` của các gói, `name` hiển thị trong `bizcity.app.json`.
- **Không đổi, có chủ ý:**
  - nhật ký và tài liệu phase đã ghi (LANES, CLAIMS, CHANGELOG cũ, PHASE-001…006): là lịch sử, ghi đúng tên lúc đó;
  - khoá `open-core` trong bảng điểm (`scoreboard.json`, `dx.json`) và trong công cụ: là mã định danh, công cụ đọc theo khoá.
- **Chưa làm, cần chủ quyết:**
  - đăng ký nhãn hiệu (tên hiện hành **Open Backend**; đề xuất cũ là "Open Silk") và thêm vào `TRADEMARK.md`;
  - logo bản SVG + bản nền tối; dùng `--brand` trong mockup (khi chụp lại ảnh) và thêm token ở ui-kit của open-cake;
  - đổi tên gói npm (lộ trình riêng, xem §1); tên repo đã đổi sang `open-silk` (2026-11-29), rồi `open-backend` (2026-12-27);
  - Mockup `docs/ui/mockup-src/web-shell.html` và ảnh chụp còn chữ "open-core": đổi cùng lúc chụp lại ảnh.
