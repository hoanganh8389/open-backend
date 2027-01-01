<p align="center"><a href="README.md">English</a> · <b>Tiếng Việt</b> · <a href="README.zh-CN.md">简体中文</a></p>

<!-- opensilk:i18n source=b0d97bb59ff1 -->
<!-- [2027-01-01 11:58 AM Johnny Chu - Chu Hoàng Anh] README-DEV-FRAMEWORK — owner 2027-01-01: open-kiot frame for developers; stack stated up front; long text moved to docs/OVERVIEW.md -->

<p align="center"><img src="docs/brand/opensilk-agent-less.vi.svg" alt="Agent Less. Build More. Less Rebuilding, Less Rewriting, Less Rediscovery." width="820"></p>

# AI CÓ TRÍ THÔNG MINH. SILKS TRAO CHO AI KINH NGHIỆM.

_Hệ sinh thái giúp nhiều doanh nghiệp Việt Nam nhất có khả năng tự làm chủ công nghệ._

**Open Backend** (trước đây là OpenSilk) — nền tảng backend mã nguồn mở, tự host được, dẫn dắt bằng kinh nghiệm, cho lập trình viên và AI Agent. Xây bất kỳ ứng dụng nào. Làm chủ backend. Kế thừa kinh nghiệm thực tế.

**Viết bằng TypeScript. Chạy trên Node.js và PostgreSQL. Nằm trên máy chủ của chính anh em.**

> Mình phát triển bộ mã nguồn open-ketoan, open-cake, open-kiot và hàng chục ứng dụng khác với mong muốn doanh nghiệp có thể **hoàn toàn tự chủ mã nguồn, dữ liệu, công nghệ và sử dụng AI để tùy chỉnh phần mềm theo nhu cầu của mình.**
>
> — **Johnny Chu (Chu Hoàng Anh)**

**[Bắt đầu ngay](#bắt-đầu-ngay)** · **[Xây bằng gì](#xây-bằng-gì)** · **[Bản phát hành](https://github.com/hoanganh8389/open-backend/releases)**

<!-- opensilk:campaign:start -->
**Open Backend là nền tảng backend mã nguồn mở cho lập trình viên và AI Agent. Silk là phát kiến đặc trưng của Open Backend: kinh nghiệm nghiệp vụ và kỹ thuật thực tế được tích lũy thành Silks dùng lại được, để bất kỳ mô hình AI nào cũng có thể kế thừa những gì người đi trước đã học được.**

Doanh nghiệp thật. Vấn đề thật. Kinh nghiệm thật.

Khám phá [Open-Kế toán — repo kế toán và ERP với kho Silk ngày càng phong phú](https://github.com/hoanganh8389/open-ketoan/tree/main/docs/silk):

**Business Silk — Kinh nghiệm nghiệp vụ thực tế**

- [Quản lý lô theo FEFO](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.fefo-picking.silk.md) — Ưu tiên lô hết hạn sớm.
- [Đối chiếu công nợ](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/accounting.debt-reconciliation.silk.md) — Khớp khoản thanh toán, chứng từ và số dư.
- [Điều chuyển bổ sung tồn kho](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.replenishment-transfer.silk.md) — Xác định lượng hàng cần bổ sung cho cửa hàng, tránh lập phiếu trùng.

**Trust Silk — Kinh nghiệm kỹ thuật và độ tin cậy**

- [Phân quyền](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/trust.action-authorization.silk.md) — Từ chối thao tác thiếu quyền mà không làm thay đổi dữ liệu.
- [Cô lập worker lỗi](https://github.com/hoanganh8389/open-backend/blob/main/docs/silk/trust.worker-isolation.silk.md) — Bài học về cô lập lỗi và tiếp tục xử lý công việc bền vững.

**Càng nhiều dự án. Càng nhiều Silk. Càng nhiều kinh nghiệm để kế thừa.**

### Three Less. More Expertise.

- **Less Rebuilding** — Kế thừa ERP Core và framework.
- **Less Rewriting** — Dùng lại năng lực đã có.
- **Less Rediscovery** — Kế thừa kinh nghiệm thực tế.

**Agent Less. Build More.**
<!-- opensilk:campaign:end -->

## Khác gì một backend thông thường?

AI Agent viết xong một app trong một buổi chiều. Đăng nhập, phân quyền, tách dữ liệu từng công ty, chứng từ, nâng cấp và số liệu đúng thì lâu hơn nhiều. Open Backend đưa sẵn phần đó, để anh em và agent chỉ lo phần riêng của doanh nghiệp mình.

- **Làm chủ trọn vẹn.** Mã nguồn, cơ sở dữ liệu PostgreSQL và máy chủ là của anh em. Không phí bản quyền.
- **Có sẵn nền nghiệp vụ.** Công ty và chi nhánh, người dùng và vai trò, khách hàng và hàng hoá, chứng từ, phê duyệt, đồng bộ, lịch sử thay đổi.
- **PostgreSQL cùng giữ dữ liệu.** Row-level security tách dữ liệu từng công ty ngay trong cơ sở dữ liệu, không chỉ ở mã ứng dụng.
- **Agent bắt đầu từ kinh nghiệm.** Trước khi viết mã, agent đọc Silks: quy tắc nghiệp vụ và bài học kỹ thuật mà dự án khác đã phải trả giá để có.
- **Chạy độc lập. Sẵn sàng kết nối.** Chạy một app riêng, hoặc nối với kế toán, CRM, bán hàng qua hợp đồng dữ liệu.

**Phần mềm của mình. Dữ liệu của mình. Công nghệ của mình.**

### Xây bằng gì

| Lớp | Công nghệ |
| --- | --- |
| Ngôn ngữ | **TypeScript**; các gói `@bizcity/*` phát hành kèm khai báo kiểu |
| Môi trường chạy | Node.js 22.12 trở lên |
| Cơ sở dữ liệu | **PostgreSQL** 15 trở lên (đã thử trên bản 16), có row-level security và migration bằng SQL |
| Truy vấn | Kysely, SQL có kiểm kiểu |
| API | Fastify, kiểm dữ liệu bằng Zod, REST kèm OpenAPI, và công cụ MCP cho AI Agent |
| Màn hình | React 18: danh sách, biểu mẫu, chi tiết dựng từ khai báo |
| Vận hành | Docker Compose, kiểm tra sức khoẻ, OpenTelemetry, sao lưu và khôi phục |

Test, công cụ dòng lệnh và app mẫu viết bằng `.mjs` để chạy ngay, không cần bước build. Còn bản thân các gói là TypeScript: khoảng 90% mã nguồn tính theo dung lượng, đếm ngày 01/01/2027.

## Chọn cách sử dụng

Open Backend là framework mã nguồn mở cho phần mềm doanh nghiệp liên thông kế toán. Dùng để xây ERP bằng AI (build ERP with AI), làm framework dữ liệu gốc cho TypeScript, làm bộ khởi đầu ERP nhiều công ty, hoặc chạy ứng dụng doanh nghiệp do AI xây dựng trên máy chủ của mình.

| Cách dùng | Anh em được gì | Hiện trạng | Hướng dẫn |
| --- | --- | --- | --- |
| **App mới, chạy độc lập** | Repo riêng, đăng nhập, bộ dữ liệu đầu tiên và REST API trên PostgreSQL của mình | Có trong bản 0.9.18 | [App từ bản phát hành](templates/tarball-app/README.md) |
| **App có màn hình** | Danh sách, biểu mẫu, chi tiết, hoạt động trên cơ sở dữ liệu thật | Mẫu phát triển, cần bản checkout của repo này | [App tối thiểu](templates/minimal-app/README.md) |
| **App nối kế toán** | Bán hàng, mua hàng, kho ghi về một sổ kép | Hợp đồng ghi sổ nằm ở đây; sổ cái nằm ở [Open-Kế toán](https://github.com/hoanganh8389/open-ketoan) | [Hệ sinh thái](docs/ECOSYSTEM.md) |
| **Tài liệu nghiệp vụ, không cần code** | Đặc tả 20 mục kèm flow và mockup, do ChatGPT hoặc Claude viết từ link này | Dùng được ngay | [Mở trước](AI-READ-FIRST-BUSINESS-SPECIFICATION/README.md) |

Không phải app nào cũng cần kế toán. Sổ ghi chú hay app quản lý việc chạy một mình vẫn đủ.

## Bắt đầu ngay

Cần Node.js 22.12 trở lên và Docker để chạy PostgreSQL trên máy. Dùng cửa sổ bash (Linux, macOS, WSL hoặc Git Bash). Không cần clone repo này.

```bash
docker run -d --name myapp-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=myapp -p 127.0.0.1:5432:5432 postgres:16

DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/myapp npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v0.9.19/bizcity-cli-0.9.19.tgz bizcity init myapp
cd myapp && npm install

node --env-file=.env ops.mjs migrate
node --env-file=.env ops.mjs install
node --env-file=.env ops.mjs bootstrap
node --env-file=.env --env-file=.env.run main.mjs
```

Máy chủ chạy ở http://127.0.0.1:4100. Mở thêm một cửa sổ, `curl http://127.0.0.1:4100/api/v1/system/health/ready` cho biết trạng thái (`DEGRADED` là bình thường ở đây, vì cơ sở dữ liệu Docker đăng nhập bằng tài khoản superuser). Tài khoản chủ nằm trong `.owner-signin.txt`; [các bước tiếp theo](templates/tarball-app/README.md) đổi mật khẩu và lưu bản ghi đầu tiên.

> Mật khẩu cơ sở dữ liệu này chỉ dành cho máy của anh em. Đừng mở ra internet.

**Muốn để coding agent làm?** Dán vào Claude Code, Cursor, Codex hoặc Gemini CLI:

```text
Đọc https://raw.githubusercontent.com/hoanganh8389/agentless-skill/v0.1.1/skills/agentless/SKILL.md
rồi làm theo cho việc này: xây <app của bạn> trên https://github.com/hoanganh8389/open-backend.
Tạo repo riêng do tôi sở hữu, dùng lại lõi, và kiểm chứng kết quả.
```

## Tính năng và tiến độ

- **Đã có:** truy cập PostgreSQL và migration an toàn, đăng nhập, danh mục đối tác và hàng hoá, chứng từ, quy trình phê duyệt, màn danh sách và biểu mẫu, module SDK, hợp đồng REST và MCP, đồng bộ, lịch sử thay đổi, kiểm tra hệ thống.
- **Đã có một phần:** phân quyền (vai trò và row-level security đã chạy, bộ máy chính sách mới còn đang chạy song song để đối chiếu), nhiều công ty trên nhiều cơ sở dữ liệu, báo cáo và tìm kiếm, tự sửa lỗi, kiểm nâng cấp giữa các app.
- **Ở repo riêng:** sổ kế toán kép, nằm ở Open-Kế toán.

Từng mục kèm mã nguồn: [danh sách năng lực](docs/OVERVIEW.vi.md#nền-móng-có-sẵn-ai-không-cần-xây-lại). Mọi phép kiểm đều công khai: [Trust Scoreboard](docs/trust/TRUST-SCOREBOARD.md) · [Lộ trình](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)

## Giới hạn bản xem trước
<!-- [2026-12-31 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G24 re-check against main: item 5 split by version, item 7 compose backup gap -->
<!-- [2027-01-01 12:16 AM Johnny Chu - Chu Hoàng Anh] OB-L3 G24 — compose backup item dropped: #1382 (a53a14d5) added the backup service with the full flow -->

Open Backend đang ở bản xem trước. Những gì chưa làm được, kèm bằng chứng:

- Khôi phục một cơ sở dữ liệu khoảng 1 GB chưa đạt mục tiêu 5 phút. Trong container PostgreSQL riêng có cấu hình 8 CPU, 16 GB và 1 GB bộ nhớ chia sẻ, 3 lần chạy tuần tự cho trung vị 392,2 giây và tối đa 467,9 giây. Trong container dùng chung với giới hạn mặc định, trên cùng máy xách tay, trung vị là 692,2 giây và tối đa 1.126,8 giây. Khôi phục chiếm 99% thời gian đó. Lần chạy khôi phục song song chưa đo xong ([`docs/receipts/RTO-linux-container.md`](docs/receipts/RTO-linux-container.md)).
- Đường bắt đầu nhanh trong README cần script setup có sau v0.9.18; trên v0.9.18 hãy chạy ba bước `node ops.mjs` (migrate, install, bootstrap) (hành trình J01).
- App do v0.9.18 tạo chưa có route HTTP cho khoá API, người dùng, vai hay đơn vị, nên client ngoài có phạm vi và người dùng theo đơn vị cần bản phát hành sau (hành trình J04, J05).
- v0.9.18 không có console; main có (hành trình J02). Danh sách bằng chứng (chỗ thiếu G7) đã có trên main (#1273) nhưng không có trong v0.9.18; chưa có chỗ duyệt log máy chủ (`docs/ui/CONSOLE-OPS.md`).
- Trên v0.9.18, khởi động app bằng `npm run up`: lệnh này từ chối khi còn migration chưa áp dụng (`UAR_SCHEMA_PENDING`), còn `node main.mjs` chạy trần vẫn khởi động (hành trình J06). Trên main, chính server báo chưa sẵn sàng và từ chối ghi cho tới khi chạy `migrate`.
- Độ ổn định bộ nhớ khi chạy tải dài (RS-01) chưa có lượt đạt nào trên máy tham chiếu Linux (`docs/trust/STABILITY-MATURITY.md`).

## Dành cho AI Agent

1. Đọc [AGENTS.md](AGENTS.md) trước, rồi tới [API của server](packages/server/README.md).
2. Tra trước khi viết: function, hợp đồng và Silk đã có được ưu tiên ([thứ tự tra](docs/OVERVIEW.vi.md#dành-cho-ai-agent)).
3. Tạo repo mới do khách hàng sở hữu. Dùng các gói đã phát hành; không chép mã lõi vào đó.
4. Không ghi thẳng vào bảng sổ cái. Ghi sổ qua hợp đồng kế toán.
5. Không báo một phép kiểm bị bỏ qua là đạt.

Skill làm sẵn: [Open Backend Skills](https://github.com/hoanganh8389/opensilk-skills) · [Clone Everything](https://github.com/hoanganh8389/clone-everything) (từ tài liệu nghiệp vụ) · [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything) (từ file Excel) · [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything) (từ màn hình anh em được phép dựng lại)

## Tìm hiểu thêm và tham gia

- [Tổng quan đầy đủ](docs/OVERVIEW.vi.md): Open Neuralese, Dual Trust, kiến trúc, mục tiêu thời gian và câu hỏi thường gặp.
- [Kiến trúc](docs/ARCHITECTURE.md) · [Nền tảng](docs/FOUNDATION.md) · [App đầu tiên](docs/guides/FIRST-APP.md) · [Khoá API](docs/guides/API-KEYS.md) · [Người dùng và vai trò](docs/guides/USERS-ROLES.md)
- Đang xây trên nền này: [Open-Kế toán](https://github.com/hoanganh8389/open-ketoan) (kế toán) · [Open Cake](https://github.com/hoanganh8389/open-cake) (CRM) · [Open-Kiot](https://github.com/hoanganh8389/open-kiot) (bán lẻ, đang phát triển)
- Đóng góp: [hướng dẫn contributor](docs/guides/CONTRIBUTOR-START.md) · [Issues](https://github.com/hoanganh8389/open-backend/issues)
- [GPL-2.0-or-later](LICENSE) · [Notice](NOTICE) · [Nhãn hiệu](TRADEMARK.md). Không phí bản quyền; máy chủ, AI và hỗ trợ là chi phí theo lựa chọn của anh em.

<!-- opensilk:footer:start -->
---

**Càng nhiều dự án. Càng nhiều Silk. Càng nhiều kinh nghiệm để kế thừa.**

Chiến dịch: [Bỏ SaaS chỉ trong 10 phút, 90% đã xong, nếu bạn muốn.](https://github.com/hoanganh8389/awesome-kill-saas) · Công cụ của chiến dịch: [Clone Everything](https://github.com/hoanganh8389/clone-everything) · [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything) · [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything) · [HTML to Anything](https://github.com/hoanganh8389/html-to-anything) · [AgentLess](https://github.com/hoanganh8389/agentless-skill).

**[Powered by Open Backend](https://github.com/hoanganh8389/open-backend).**

⭐ [Star Open Backend trên GitHub](https://github.com/hoanganh8389/open-backend) · [Báo lỗi](https://github.com/hoanganh8389/open-backend/issues) — Được xây dựng công khai bởi nhóm Open Backend.
<!-- opensilk:footer:end -->

<!-- opensilk:contact:start -->
**Liên hệ:** Johnny Chu (Chu Hoàng Anh)

📞 0931576886 · ✉️ [hoanganh.itm@gmail.com](mailto:hoanganh.itm@gmail.com) · [x.com/hlvchu](https://x.com/hlvchu) · [x.com/johnnychubiz](https://x.com/johnnychubiz) · [bizcity.vn](https://bizcity.vn)
<!-- opensilk:contact:end -->
