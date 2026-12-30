# UAR · 10 — Kiến trúc: repo lõi, repo nghiệp vụ, repo khách theo chuẩn Universal App Runner

<!-- [2026-12-05 02:35 PM Johnny Chu - Chu Hoàng Anh] UAR-00 — cụ thể hoá repo lõi (open-silk) và repo nghiệp vụ (open-cake, open-ketoan làm mẫu) theo UAR; quyết định ở ADR-0012 (đề xuất) -->

> **One Core. One Runner. Infinite Applications.** Lõi chạy, app chỉ viết nghiệp vụ.
>
> Tài liệu này là **TO-BE đề xuất**. Mỗi mục ghi rõ: *đã có* (dẫn file), *sửa*, *xây mới*, *hoãn*. Quyết định cần chủ chốt nằm ở [ADR-0012](../adr/ADR-0012-universal-app-runner.md). Hiện trạng có bằng chứng ở [00-AUDIT-GAP](00-AUDIT-GAP.md).

## 1. Ba lớp, ba loại repo

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Lớp 3 — Repo khách (Customer Extension)                                    │
│   vd. computer-shop-extension: bizcity.app.json + 1–3 module + test        │
│   KHÔNG chứa: lõi, catalog, server, kernel kế toán                         │
├────────────────────────────────────────────────────────────────────────────┤
│ Lớp 2 — Repo nghiệp vụ (Business Distribution)                             │
│   open-cake (Care Kernel, CRM, kênh, đơn) · open-ketoan (sổ cái, thuế,     │
│   giá vốn, kho, công nợ) · open-pos (sau)                                  │
│   = bizcity.app.json + modules/ + kernel thuần + migration lịch sử         │
├────────────────────────────────────────────────────────────────────────────┤
│ Lớp 1 — Repo lõi (open-backend)                                            │
│   @bizcity/contracts · platform · module-sdk · catalog · web-shell ·       │
│   accounting-contracts · server (MỚI) · cli (MỚI) · testing (MỚI, dev)     │
└────────────────────────────────────────────────────────────────────────────┘
        ▲ phụ thuộc qua tarball GitHub Release có integrity (không vendor, không symlink)
```

Luật chiều phụ thuộc (kiểm bằng `tools/kiem-ranh-gioi.mjs` + `kiem-khung.mjs` đã có, mở rộng):

| Từ → Tới | Cho phép | Ghi chú |
|---|---|---|
| server → platform, module-sdk, contracts | ✅ | lớp lắp ráp |
| cli → server, platform | ✅ | CLI gọi **cùng** API của server, không chép logic |
| testing → server, platform | ✅ | chỉ `devDependencies` của app |
| platform → server / cli / testing | ❌ | tránh vòng |
| lõi → bất kỳ gói nghiệp vụ | ❌ | R-PLAT-1 (đã chặn) |
| module của app → `@bizcity/platform/<đường sâu>` | ⚠ tạm cho phép, đếm ở scoreboard | đích: chỉ `@bizcity/module-sdk` (+ `/web`) |
| app A → CSDL app B | ❌ | REST + outbox / inbox (ADR-0003) |

## 2. Repo lõi `open-backend` — TO-BE

<!-- [2026-12-28 05:10 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — repo đổi tên open-silk → open-backend 2026-12-27 -->
```text
open-backend/
├── packages/
│   ├── contracts/              # đã có — kiểu, schema, vector dùng chung
│   ├── accounting-contracts/   # đã có — hợp đồng kế toán, không ledger
│   ├── platform/               # đã có — engine: actions, auth, events, jobs, entity, db, migrate, diagnostics
│   │   └── src/
│   │       ├── config/schema.ts        # SỬA: tách schema env thuần (không side effect) khỏi env.ts
│   │       ├── core/module-lifecycle.ts # SỬA: 3 lỗi vòng đời (30 §3)
│   │       ├── core/registry-index.ts   # MỚI: facade chỉ đọc + snapshot + freeze (20 §6)
│   │       └── system/health.ts         # MỚI: route health / ready dùng L1 có sẵn
│   ├── module-sdk/             # đã có — mặt tiền cho module; thêm defineScreen/defineEntity/definePort vào facade
│   ├── catalog/                # đã có — danh mục tuỳ chọn (ADR-0002)
│   ├── web-shell/              # đã có — UI runtime
│   ├── server/                 # MỚI (S004-W3-1)
│   │   └── src/
│   │       ├── index.ts        # createServer, ServerHandle
│   │       ├── compose.ts      # đọc manifest + lockfile, planModules, decideLoad
│   │       ├── lock.ts         # sinh / kiểm bizcity.lock.json
│   │       ├── bootstrap.ts    # bước 1–10, dọn dẹp khi lỗi
│   │       ├── fastify.ts      # zod compiler, context, auth, error, CORS, swagger, observability
│   │       ├── workers.ts      # jobs + outbox theo lease
│   │       └── state.ts        # decideInstance (hàm thuần + vector)
│   ├── cli/                    # MỚI (S005-ML-3) — bin `bizcity`, alias `opensilk`
│   └── testing/                # MỚI (S005-ML-4) — freshDb, buildTestServer, fixture; chỉ dev
├── templates/minimal-app/      # đã có (MAIN_ONLY) — SỬA: dùng tarball + createServer thay core.mjs dò checkout
├── examples/                   # đã có — chuyển dần sang createServer; không chứa bản sao lõi
├── tools/dong-goi.mjs          # SỬA: thêm server, cli, testing; xuất SHA256SUMS + release-manifest.json
└── docs/uar/                   # bộ tài liệu này
```

**Không xây:** `@bizcity/runner` riêng, registry engine thứ hai, bảng registry trung tâm, package manager riêng, npm registry riêng (giữ GitHub Release `.tgz`).

### 2.1. Mảnh nào đi vào `@bizcity/server` — rút từ đâu

| Mảnh | Nguồn rút lên (R-CORE-10, đường A) | Lý do |
|---|---|---|
| Lắp Fastify: zod compiler, request-context, error, auth, CORS, swagger | open-ketoan `apps/api/src/app.ts` L142-200 + template `minimal-app/app.mjs` | hai app + template đang viết giống nhau |
| Observability (log request-done, metric http, span) | open-cake `observability.ts` (114) + open-ketoan `core/observability.ts` (81) | hai bản trùng |
| Nạp module có kiểm băm, `moduleGate`, ghi nhận lần nạp | open-ketoan `module-manifest.ts`, `sdk-modules.ts`, `app.ts` (`decideLoad`, `recordLoad`) | open-ketoan đã chạy production |
| Health / ready | open-ketoan `modules/system/system.routes.ts:116/127` | đã dùng L1 diagnostics |
| Event runtime + shutdown | open-ketoan `main.ts` (`startEventRuntime`, thứ tự đóng) | có SKIP LOCKED |
| Vòng nền (`loops`) + lease | thay ba `setInterval` của open-cake | hai trong ba chưa khoá (`retryQueuedOrders`, `reconcileSentOrders`); `retryChannelCommands` đã `SKIP LOCKED` |
| `freshDb` cho test | open-cake `apps/api/test/fresh-db.ts` | vào `@bizcity/testing` |

### 2.2. Lối mở rộng cho Distribution — `onRegister`

open-ketoan cần nối tay ≈15 `register*` / `provide*` (Kernel, cổng, diagnostics) **trước** khi mount route, và cần nạp `ketoan-legacy-nap` trước khi lõi đọc env. Runner cho **một** điểm tường minh thay cho thứ tự import ngầm:

```ts
// modules.mjs của Distribution — ĐỀ XUẤT
export const distribution = {
  env: { BOOK_MODE: z.enum(['single', 'multi']).default('single') },  // → extendEnv TRƯỚC bước 2
  migrations: { hooks: ketoanMigrationHooks },                        // hooks về lại app (bỏ khỏi lõi)
  async onRegister(r) {                                               // bước 7, trước mountActions
    r.providePort(LEDGER, ledgerPort);
    r.registerDiagnostics(KERNEL_DIAGNOSTICS);
    r.registerSubscribers(KETOAN_SUBSCRIBERS);
  },
};
export default [thietLap, phieuBan, pos /* … module SDK */];
```

`onRegister` **không** được mở DB ghi, không chạy migration, không gọi mạng; chạy lại mỗi lần start (idempotent). Đây là chỗ thay cho side-effect import, không phải lối thoát chung.

## 3. Repo nghiệp vụ mẫu 1 — `open-cake` TO-BE

Mục tiêu UAR-05A = tiêu chí xong của PHASE-019 open-cake (đã có, không mở phase mới): *"khởi động từ `@bizcity/server` với module `cake.crm`; tắt module ⇒ menu / action / subscriber biến mất"*.

```text
open-cake/
├── bizcity.app.json            # SỬA: thêm khối runner (sau PR chuẩn bizcity-platform)
├── bizcity.lock.json           # MỚI: sinh bởi `opensilk plan`
├── bizcity.authz.json          # đã có — vẫn sinh từ mã
├── modules.mjs                 # MỚI: export default [crm, catalog]
├── modules/
│   ├── cake.crm/               # MỚI — gom care/, orders/, contacts từ apps/api/src
│   │   ├── index.ts            # defineModule({ key:'cake.crm', requires:{core:'^0.9'}, actions, screens, permissions, lifecycle })
│   │   ├── actions/            # handler hiện có, viết lại chữ ký theo ActionContext của lõi
│   │   └── loops.ts            # loops của createServer: retryChannelCommands (đã SKIP LOCKED); retryQueuedOrders + reconcileSentOrders bọc leased(...) (thay setInterval)
│   └── cake.catalog/           # MỚI — catalog.ts, records.ts
├── packages/
│   ├── care-kernel/            # GIỮ — kernel thuần (≈640 LOC), không phụ thuộc lõi
│   ├── contracts/              # GIỮ — ActionSpecs, CAKE_REASONS
│   ├── action-client/          # xem lại: lõi có web-shell/action-client ⇒ xoá nếu trùng
│   └── ui-kit/                 # xem lại: lõi có ui-kit ⇒ xoá nếu trùng
├── db/migrations/0101…0109     # GIỮ nguyên — khai `runner.migrations: [{name:'cake', legacy:true}]`
├── apps/
│   ├── api/src/main.ts         # ≤ 20 dòng: createServer({ root, extend: ingressRoutes }).start()
│   ├── api/src/ingress/        # GIỮ — HMAC touch, pos-events (route ngoài action qua `extend`)
│   └── web/                    # GIỮ — dùng @bizcity/web-shell
└── (XOÁ sau khi đạt parity) runtime.ts, core-bridge.ts, core-reads.ts, observability.ts, migrate.ts
```

| Tệp hôm nay | Đích | Điều kiện xoá |
|---|---|---|
| `server.ts` (103) | `main.ts` + `createServer` | UAR-AT-26 xanh |
| `runtime.ts` (169) | `mountActions` của lõi | lõi sửa evidence: không ghi `after={input}` thô; `redactSecrets` giữ `{keyId,prefix}` |
| `core-bridge.ts` (156) | bỏ | cùng điều kiện trên |
| `core-reads.ts` (33) | `core.meta.*` do server tự mount | server có zod compiler |
| `observability.ts` (114) | server | — |
| `migrate.ts` (54) | `opensilk migrate apply`; `syncRecordTypes` → records registry lõi; `ensureAppRole` → bước provisioning | lõi có records registry (S019-4) |
| `stream.ts`, `client-errors.ts`, `storage/`, `0103_flex.sql` | đường A — ứng viên lõi | ≥ 2 app cần (R-PLAT-3) |
| Gọi open-ketoan bằng `x-api-key` | Silk Thread (REST + outbox / inbox, ADR-0003) | đã ghi nợ trong mã |

**Không làm:** đổi định danh contact / touch, sửa migration 01xx đã áp, đổi endpoint đang có consumer (Hub, POS).

## 4. Repo nghiệp vụ mẫu 2 — `open-ketoan` TO-BE

open-ketoan là Distribution **chủ sổ cái** và **chủ danh mục** (R-CORE-9). Runner chỉ thay phần lắp ráp; Kernel, sổ cái, migration lịch sử, quy tắc ghi sổ giữ nguyên.

```text
open-ketoan/
├── bizcity.app.json            # SỬA: thêm runner { core, modules, migrations:[{name:'app', legacy:true}] }
├── bizcity.lock.json           # MỚI
├── modules.mjs                 # MỚI: distribution { env, migrations.hooks, onRegister } + 11 module SDK + phân hệ
├── packages/
│   ├── kernel/                 # GIỮ — Accounting Kernel (ledger, posting, periods, inventory…); ĐỔI TÊN gói khỏi @bizcity/*
│   ├── accounting-contracts/   # GIỮ (@ketoan/contracts); khai @bizcity/contracts tường minh
│   ├── vn-rulepacks/           # GIỮ; ĐỔI TÊN khỏi @bizcity/*
│   ├── cli/                    # ĐỔI TÊN (vd. @ketoan/cli) — tránh đụng @bizcity/cli của lõi
│   ├── ui-kit/                 # xem lại so với web-shell ui-kit
│   └── ketoan-legacy/          # GIỮ tới khi lõi xoá bản trùng (PHASE-004 · 50 đợt A/B/C); nhận lại migrate-ketoan-legacy
├── modules/*                   # GIỮ — 11 module SDK đã theo defineModule
├── libraries/, presets/        # GIỮ
├── db/migrations/0001…0208     # GIỮ nguyên, không đổi số, không sửa tệp đã áp
├── apps/api/src/main.ts        # ≤ 30 dòng: createServer({ root, extend: phanHeRoutes }).start()
└── (XOÁ sau parity) app.ts phần lắp Fastify, core/observability.ts, module-lifecycle.ts riêng,
                     sdk-modules.ts, module-manifest.ts, ~25 tệp re-export 4 dòng
```

| Thứ tự | Việc ở open-ketoan (theo R-FLOW của repo đó) | Phụ thuộc lõi |
|---|---|---|
| K0 | xong LOI-0.8 (zod 4, kysely 0.28) — đang làm | `v0.8.0-beta.2` |
| K1 | đổi tên `@bizcity/{kernel,cli,ui-kit,vn-rulepacks}` cục bộ | không |
| K2 | khai `@bizcity/contracts` tường minh | không |
| K3 | `ketoanLegacyHooks` về lại app; khai qua `distribution.migrations.hooks` | lõi xuất API hooks (đã có `registerMigrationDefaults`) |
| K4 | `ketoan-legacy-nap` → `distribution.env` + `onRegister` | `@bizcity/server` R1 |
| K5 | `main.ts` qua `createServer`, giữ phân hệ / add-in qua `extend` | R1 |
| K6 | lên checksum migration lần đầu trên bản sao DB; đo bất biến trước / sau | `runMigrations` 0.8 |
| K7 | xoá bản trùng sau parity + phát hành | R3 |

**Bất biến không được đổi** (CANON §1 open-ketoan): không chứng từ không bút toán; sổ cái chỉ ghi thêm; một cửa nhập (event → version → posting → ledger); kế toán làm chủ danh mục, nguồn gửi mã không gửi tài khoản. Runner **không** được: tự migrate ở production, chạy `onInstall` khi restart, SelfFix số dư / bút toán / kỳ khoá, đọc bảng `ledger_*` từ lõi.

## 5. Repo khách mẫu — `computer-shop-extension` (UAR-05C)

```text
computer-shop-extension/
├── bizcity.app.json        # runner.distribution = { id:'open-ketoan', range:'^1.x' }, runner.core = '^0.9'
├── bizcity.lock.json
├── modules.mjs             # export default [computerSpecs]
├── modules/computer-specs/
│   ├── index.ts            # defineModule: extendEntity('item', { cpu, ram, ssd, serial_tracking }), 2 action, 1 screen
│   └── migrations/0001_specs.sql   # schema mod_computer_specs, RLS
├── test/                   # @bizcity/testing: freshDb + kịch bản 20 máy (item_id chung, serial riêng)
└── package.json            # deps: @bizcity/server, @bizcity/module-sdk (tarball); open-ketoan (artifact Distribution)
```

Không có: bảng `items`, ĐVT, danh mục, server, kernel, sync. Kiểm bằng UAR-AT-30: repo không chứa tệp nào trùng băm với lõi / Distribution.

### 5.1. LEAN-07 — không dựng lại lõi: năm vùng, biên nhận dùng lại

<!-- [2026-12-29 11:55 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 — định nghĩa theo quyết định của chủ -->
**Quyết định:** chủ chọn B + R1 + S2 ngày 2026-12-29 (nguồn: quyết định của chủ, chuyển qua điều phối OB-L0). Tiêu chí là dòng LEAN-07 trong `docs/backend-maturity/rubric.json`. Lane của tiêu chí vẫn là OB-L0.

- **B:** `tools/kiem-repo-khach.mjs` có thêm bộ kiểm ④. Bộ này tìm phần nền của lõi mà app tự viết lại thay vì dùng lại, chia theo năm vùng.
- **R1:** mỗi app có một biên nhận dùng lại. Biên nhận ghim nội dung app bằng băm cây và ghi commit nền.
- **S2:** phạm vi gồm mọi thư mục trong `templates/*` và `examples/*`, cộng ít nhất một app kết nối ghim tại một commit.

Biên nhận nằm ở `docs/receipts/tai-dung/`, do `tools/bien-nhan-tai-dung.mjs` tạo. Cổng trước merge chạy `--check` cho mọi app trong repo, kể cả khi PR chỉ sửa lõi.

**Định nghĩa từng vùng.** "Phát hiện" là một chỗ app tự làm việc mà lõi đã có công cụ làm. Mỗi phát hiện được báo kèm `tệp:dòng`, tên vùng và công cụ lõi nên dùng thay.

| Vùng | Là phát hiện khi | Nên dùng | Đếm là dùng lại khi |
|---|---|---|---|
| UAR | app import một framework web riêng (`fastify`, `express`, `koa`, `hono`, `@hono/node-server`, `restify`, `@nestjs/*`), kể cả qua `require` hoặc `fromCore('fastify')`, hoặc app tự tạo máy chủ bằng `createServer` của `node:http` / `https` / `http2` | `createServer` của `@bizcity/server`, hoặc runner | có `from '@bizcity/server'`, `createServer({`, hoặc lệnh `opensilk run` / `opensilk start` |
| Entity | trong một tệp không thuộc đường action, app ghi SQL thẳng (`INSERT INTO` / `UPDATE … SET` / `DELETE FROM`) vào bảng mà `defineEntity` / `defineCollection` đã khai (`storage.table` / `table`, của app hoặc của lõi). "Không thuộc đường action" nghĩa là tệp không có `defineAction(` và không dùng `ctx.data` / `ctx.tenant` / `ctx.actor` | action CRUD của thực thể | có `defineEntity`, `defineCollection` hoặc `extendEntity` |
| Action | app đăng ký route HTTP trên một máy chủ / router **tự dựng trong cùng tệp** (biến gán từ `Fastify(…)`, `fastify(…)`, `express(…)`, `new Koa(…)`, `new Hono(…)`, `Router(…)`, `express.Router(…)`, `restify.createServer(…)`): biến đó gọi `.get` / `.post` / `.put` / `.patch` / `.delete` / `.all` / `.head` / `.options` với đường dẫn bắt đầu bằng `/`, hoặc gọi `.route({ … })`. Route trong `extend` của `createServer` (và hàm phụ nhận `app` từ đó) **không** là phát hiện — quyết định (b) bên dưới | `defineAction` + `mountActions`; route ngoài action trong `extend` của `createServer` | có `defineAction` hoặc `mountActions` |
| View | một tệp vẽ `<table>` / `<form>` (JSX, `h(…)` hoặc `createElement(…)`) từ siêu dữ liệu trường (`.fields….map(`, `columns….map(`, `entities.meta`, `/meta/entities`) mà không dùng `defineScreen`, `ScreenRenderer` hay `@bizcity/web-shell` | `defineScreen` + `ScreenRenderer` | có `defineScreen`, `ScreenRenderer` hoặc `@bizcity/web-shell` |
| Trust | migration tạo bảng có tên chứa `audit`, `evidence`, `verification`, `activity_log` hoặc `bien_nhan`, hoặc mã dùng một định dạng biên nhận riêng `'<tên>_(verification_run\|evidence\|audit\|receipt)@N'` mà lõi không có | `ctx.evidence`, `logActivity`, `evidence:` của action, `bizcity_verification_run@1` | có `ctx.evidence`, `logActivity(`, `evidence: {` hoặc `bizcity_verification_run@1` |

**Không tính:**
- tệp test: thư mục `test/`, `tests/`, `__tests__/`, `e2e/`; tệp `*.test.*`, `*.spec.*`, `*.e2e.*`; tệp import `vitest`, `node:test` hoặc `@playwright/test`;
- thư mục `vendor/`;
- câu SQL đọc (`SELECT`);
- việc nghiệp vụ trong handler của action. Handler đã chạy trong giao dịch, kiểm quyền và ghi bằng chứng của lõi;
- bảng có chữ "receipt" theo nghĩa nghiệp vụ, như biên lai thu tiền. Vì vậy Trust không bắt mọi tên bảng có `receipt`.

**Giới hạn:**
- Bộ kiểm dò theo mẫu chữ, từng dòng, không phân tích cú pháp. Một máy chủ dựng qua lớp bọc lạ, hay câu SQL ghép từ biến, có thể lọt.
- Vùng Entity chỉ thấy bảng khai bằng chuỗi literal.

**Biên nhận** có schema `bizcity_reuse_receipt@1` và các trường:
- `source`: `repo`, `path`, `commit` và `tree`.
  - `tree` gồm số tệp và sha256 của các dòng `<sha256 tệp>  <tên>` xếp theo tên; tệp chữ được đổi CRLF → LF trước khi băm.
  - Với app trong repo, `commit` là commit nền trên main lúc ghi. Với app ngoài, `commit` là commit được ghim.
- `reused`: số tệp dùng lại theo từng vùng.
- `findings`: các phát hiện.
- `extensionErrors`: lỗi ① ② ③ của `kiem-repo-khach`.

**Kiểm tra:**
- `--check` KHÔNG ĐẠT khi xảy ra một trong các trường hợp sau:
  - thiếu biên nhận của một app;
  - băm cây không khớp với nội dung app hiện tại;
  - kết quả kiểm hiện tại khác nội dung biên nhận;
  - có phát hiện không nằm trong sổ nợ `docs/receipts/tai-dung/no.json`;
  - một dòng sổ nợ không còn xảy ra. Nợ chỉ được giảm.
- Với app ngoài (`docs/receipts/tai-dung/external/`), `--check` kiểm khuôn biên nhận và in số phát hiện. Phát hiện của app ngoài không chặn merge và không được sửa trong app đó.
- Tạo lại biên nhận của app ngoài bằng `node tools/bien-nhan-tai-dung.mjs --ngoai <owner/repo>@<commit>`. Lệnh này đọc tarball của commit qua `gh api` và không sửa gì ở app đó.

<!-- [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] LEAN-07a/b — hai quyết định của chủ dự án, ghi theo chỉ đạo của điều phối OB-L0 -->
**Quyết định (a) — chủ dự án, 2026-12-29 (source=decision):** `templates/minimal-app` và `examples/personal-assets` chuyển sang `createServer` của `@bizcity/server`.
- Kiểm sẵn sàng riêng của app vào `readinessChecks` (báo ở `checks['app:schema']`, `checks['app:rls']`); danh sách module vào `healthInfo` (`data.modules`).
- Bốn khẳng định readiness trong test của hai mẫu đổi sang khuôn của lõi (`data.checks`, `data.modules`).
- Route ngoài action (danh sách route, trang, web-shell, `/preview/call` của bản mẫu không CSDL) nằm trong `extend`.

**Quyết định (b) — chủ dự án, 2026-12-29 (source=decision):** route đăng ký trong `extend` của `createServer` là **dùng** lõi, không phải dựng lại. Vùng Action chỉ bắt route trên máy chủ tự dựng (bảng trên).

**Kết quả lần đầu (2026-12-29):** 18 app trong repo và `hoanganh8389/open-kiot@4960488c` (1860 tệp, cây `7932664a…`).
- open-kiot có 1 phát hiện, chỉ liệt kê: `apps/api/src/server.ts:69` [Action], route `/api/v1/system/core-routes` đăng ký trong `extend` của `createServer`.
- Sổ nợ có 6 dòng, thuộc `templates/minimal-app` và `examples/personal-assets`. Hai mẫu này tự dựng máy chủ Fastify từ các mảnh của lõi (`mountActions`, `authPlugin`…) thay vì dùng `createServer`. Các route phụ đi theo máy chủ đó: health, `/app/routes`, phục vụ web, `/preview/call`.

**Sau quyết định (a) + (b), cùng ngày:** sổ nợ còn 0 dòng; open-kiot tại cùng commit ghim `4960488c` còn 0 phát hiện (route `/api/v1/system/core-routes` nằm trong `extend`).

**Điều kiện tiên quyết chưa có:** open-ketoan chưa phát hành dưới dạng Distribution (gói / artifact có phiên bản). Việc này nằm sau UAR-05B; trước đó, vertical slice chạy với **app độc lập** dùng `@bizcity/catalog` (ADR-0002) — đã có `item.ts`, `uom.ts`.

## 6. Composer · Runner · Open-Setup — ai làm gì

| | Composer (lúc build) | Runner (lúc chạy) | Open-Setup (điều phối) |
|---|---|---|---|
| Ở đâu | `@bizcity/server/compose` + `opensilk plan/build` | `@bizcity/server` `createServer` | repo bizcity-open-setup |
| Đầu vào | manifest, package lock, mã module | artifact + lockfile + env | artifact digest, instance desired state |
| Đầu ra | `bizcity.lock.json`, snapshot registry, artifact | instance READY / DEGRADED, health, status | deploy, backup, staging, rollback |
| Không làm | tải mã từ mạng, eval | migrate, cài module mới, đổi quyền, seed demo | là nguồn sự thật của action / entity |

## 7. Ngoài repo — điều học và quyết định

| Mẫu | Nguồn | Hợp Open Backend | Quyết định |
|---|---|---|---|
| Core + addons, build theo nhánh, staging trung hoà | Odoo.sh | có — Open-Setup | **adapt**: trung hoà secret / egress ở staging (UAR-AT-21) |
| Release group, bench, site lifecycle | Frappe Press / Bench | một phần | **adapt** khái niệm release group = (core, distribution, modules) khoá trong lockfile; **reject** bench CLI quản lý nhiều app trong một thư mục |
| Bề mặt mở rộng ổn định, hook | WordPress Plugin Handbook | có | **adapt**: danh mục API có `stability`, chu kỳ deprecate |
| `exports`, lockfile, integrity | Node packages, pnpm | có | **reuse** — không viết package manager |
| Advisory lock, RLS, vai | PostgreSQL | đã dùng | **reuse** |

(Danh mục để nghiên cứu sâu ở đợt sau; đợt này chưa đọc mã các nền tảng trên.)
