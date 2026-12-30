# 62 · Composable ERP (CER) — baseline W0, quyết định, kế hoạch contract

<!-- [2026-12-28 09:24 AM Johnny Chu - Chu Hoàng Anh] CER-W0 — baseline chỉ đọc + quyết định chủ 2026-12-28; chỉ tài liệu, không đổi mã / canon -->

**Trạng thái: baseline W0.** Mục tiêu CER: một module Mua hàng (Purchase) đóng gói một lần, cài **cùng artifact SHA256** ở H1 Open Kế toán, H2 reference host và H3 host thứ ba, không chép mã nguồn nghiệp vụ. Tài liệu không được tính là đã làm: mọi ca CER-01A…CER-10B ở §6 giữ trạng thái quan sát (OBSERVED / NOT_RUN); **điểm CER = 0 / 100**.

Bản đọc (2026-12-28): open-silk (open-backend) `11b30202`, open-ketoan `ce335166`, open-kiot `1d40b75d`, open-cake `9bf17592`, open-crm `37fc17a4`, open-ba `05ea69c3`, bizcity-platform `aada9646`. Chỉ đọc, không sửa repo nào.

## 1. Quyết định của chủ (2026-12-28)

Chủ trả lời "đồng ý theo đề xuất" cho cả năm câu; ghi ở [05-DECISIONS](05-DECISIONS.md) Q009-22…Q009-26.

| # | Câu | Chọn |
|---|---|---|
| 1 | Host H3 | **open-kiot** cho M2 (đã ở lõi 0.9.17, pnpm, `opensilk.lock.json`). open-cake thành host thứ tư ở M3 sau khi nâng 0.9.7 → 0.9.17. open-crm (PHP) chỉ nối qua REST/webhook. Lệch đặc tả ("H3 = Open Cake / CRM TS") có chủ duyệt. |
| 2 | Phạm vi P0 | Phiếu mua draft → submit → approve → cancel; khi duyệt **phát yêu cầu ghi sổ (intake) qua outbox**, không ghi sổ trực tiếp. |
| 3 | Ký gói module | Hai nấc: M1–M2 gói preview có sha256 + SBOM + biên nhận `bizcity_verification_run@1`, không ký, nhãn preview; từ M3 / stable bắt buộc ký ssh như lõi (namespace `opensilk-release`, chủ ký tay). Gói để ở GitHub Release của repo nguồn. Không registry riêng. |
| 4 | Bảng điểm + lane | CER là các dòng trong scoreboard PHASE-009 (§12 UIU-09), không bảng thứ hai. Lane theo §5. |
| 5 | Mốc open-kiot | Dời baseline `5b77327e` → `1d40b75d` (nâng lõi 0.9.17, open-kiot #168). |

## 2. Lõi (open-backend) — có gì, thiếu gì

**Có:** `defineModule` / `bizcity_module@1`; vòng đời install / upgrade / enable / disable / gỡ mềm; `planModules` (thiếu phụ thuộc, lệch phiên bản, vòng, trùng); `hashModuleDir` + `MODULE_IMMUTABLE`; port lúc chạy (`definePort` / `providePort` / `hasPort`); gói phát hành ký ssh + `SHA256SUMS` + SBOM cho 8 gói lõi; `bizcity upgrade plan/apply`; sổ bằng chứng `bizcity_verification_run@1`.

**Thiếu cho CER:**
- Không có đường build / ký / cài **module tgz**: phát hành chỉ gồm 8 gói lõi; production chỉ nạp module biên dịch sẵn trong app.
- Manifest thiếu: digest artifact, `owns.paths`, `ports.provides/requires`, degradation, source commit.
- `ModuleDef` thiếu `dir` (UIU-08 bị từ chối "thiếu băm").
- `upgrade-apply` không cập nhật lockfile; gate migration ứng viên chỉ chạy npm (kiot, cake dùng pnpm).
- Cổng consumer (`api-surface.json`, `ma-tran-ung-dung.json`, `release.yml`) chưa có open-kiot.
- Không có kiểm đường sở hữu (diff so với CLAIMS / `owns.paths`) và kiểm import-boundary của module.
- `bizcity_release_manifest@1` chưa có tài liệu chuẩn; `bizcity_verification_run@1` không ký, không có trường reviewer.

## 3. Mua hàng trong open-ketoan (H1)

- `modules/mua-hang/domain` (`@bizcity/mua-hang-domain` 0.1.0): thuần, chỉ phụ thuộc `@ketoan/contracts`; không test, không manifest → **dùng lại nguyên**.
- `apps/api/src/phan-he/mua-hang`: 63 tệp, ~14.400 dòng, 104 action; manifest v0.1.0 nằm ở đây, **không** ở `modules/mua-hang` (đã kiểm).
- Chặn chính:
  1. Ghi sổ đồng bộ trong approve, vượt `ledger-port`: 5 tệp gọi `postDocumentIn` thẳng từ `@ketoan/kernel`, 0 tệp dùng `ledger-port` (đã kiểm).
  2. 52 tệp import `db/client` dùng chung (đã kiểm), SQL thô trên bảng lõi.
  3. 15 import vào `apps/api/src/modules/*`.
  4. Ghi bảng của chủ khác: `dimensions`, `stock_purposes`, `document_versions`, `document_links`.
  5. Workflow khai ở module `phan-quyen`.
  6. 5 bảng được ghi nhưng thiếu trong `data.tables`.
- Không có golden / parity test cho mua hàng; ~151 tệp test cần PostgreSQL; ca "25 tình huống" là nghiệm thu nghiệp vụ sẵn có.
- 5 module lệch phiên bản package so với manifest; chưa luật nào bắt khớp.
- Silk `purchasing.purchase-policy` v0.2.0 chưa xác minh; LOI-DA-GAP chưa có mục mua hàng.

## 4. Host

| Host | Lõi | Cài module tgz? | Việc phải làm |
|---|---|---|---|
| H1 open-ketoan | 0.9.17 | (nguồn) | §3 |
| H2 reference host | 0.9.17 (repo này) | Có (CER-A5, `bizcity module install` / `installArtifact`) | `examples/h2-reference-host/`: cổng mẫu `accounting.intake` (chỉ ghi nhận yêu cầu, không phải thẩm quyền kế toán) + `masterdata.read` (bảng gieo sẵn) + cầu outbox → intake |
| H3 open-kiot | 0.9.17, pnpm 9.15.9, `opensilk.lock.json` | Có, phải sửa mã | thêm vào `MODULES` (`apps/api/src/modules.ts`), migration (`migrate.ts`), lock sửa tay (ADR-0003); nối UI web-shell |
| H4 open-cake (M3) | **0.9.7** | Chưa | nâng lõi 0.9.17 trước; route tự khai (không `mountActions`); không CI |
| open-crm | PHP / WordPress | Không | REST / webhook; connector open-kiot mới khai báo, chưa có mã |

## 5. Lane (chủ duyệt 2026-12-28)

Người cụ thể trong lane nhận việc bằng một dòng CLAIMS trước khi code. Chưa có dòng = chưa ai nhận.

| Lane CER | Việc | Lane repo |
|---|---|---|
| CER-L1 | Contract: `bizcity_module@1` 1.x additive (§7), port `accounting.intake`, `masterdata.read`, sự kiện `mua-hang.purchase.approved@1`; đẩy upstream bizcity-platform | T |
| CER-L2 | Lõi: `bizcity module pack/verify`, nạp production từ tgz có digest, kiểm port lúc plan, gate consumer pnpm, kiểm đường sở hữu + import-boundary | T |
| CER-L3 | Tách Mua hàng trong open-ketoan theo P0 | người làm nghiệp vụ open-ketoan |
| CER-L4 | Host open-kiot (và open-cake ở M3) | người phụ trách open-kiot |
| CER-L5 | Bằng chứng, biên nhận, dòng scoreboard PHASE-009 | R |
| CER-L6 | Phát hành, ký | R (chủ ký) |

## 6. Ca nghiệm thu — trạng thái W0

Nguyên văn yêu cầu theo CER-SCOREBOARD của chủ. OBSERVED = có thấy cơ chế liên quan, chưa có lượt chạy chứng minh; không ca nào PASS.

| Ca | Yêu cầu (tóm tắt) | W0 |
|---|---|---|
| CER-01A | Kiểm kê module, owned paths / data / API / UI / port, version, dependency map cho Purchase + consumer | OBSERVED |
| CER-01B | Manifest / package / SDK đọc cùng nguồn identity; negative: key trùng, manifest lệch, thiếu capability | OBSERVED |
| CER-02A | Conformance chặn import nội bộ, vòng phụ thuộc, ghi DB ngoài ownership (negative / mutation) | OBSERVED |
| CER-02B | Purchase gọi port công khai; RLS tenant / workspace, ghi trái quyền, Store Day, idempotency | NOT_RUN |
| CER-03A | SemVer, contract ổn định, checksum migration, chặn cùng phiên bản khác nội dung | OBSERVED |
| CER-03B | Artifact bất biến, SHA256 / source commit, cài từ tgz, không chứa bản sao lõi | OBSERVED (CER-A5: gói dạng Mua hàng, cùng D ở pack / sổ / lock / thư mục trên H2; Mua hàng thật chưa) |
| CER-04A | Khoá phụ thuộc bắt buộc / tuỳ chọn, core range; `planModules` chặn trên ca thật | OBSERVED |
| CER-04B | Degradation contract cho phụ thuộc tuỳ chọn; đồ thị phụ thuộc chọn test bị ảnh hưởng | NOT_RUN |
| CER-05A | Build / test Purchase từ package sạch, fixture độc lập, PostgreSQL thật | NOT_RUN |
| CER-05B | Chọn hồi quy theo ảnh hưởng + test tích hợp chéo module, phát hiện lỗi cài cắm | OBSERVED |
| CER-06A | Cài trên DB sạch, nâng N-1 → N có dữ liệu, vòng đời idempotent, backup + khôi phục | OBSERVED (CER-06A: gói module thử trên H2, vai `oc_app`; Mua hàng thật chưa) |
| CER-06B | Host chạy khi Kế toán offline: outbox / replay / dedup, fail-closed với sổ cái và quyền | OBSERVED (CER-A5: outbox giao một lần, phát lại / giao lại ⇒ một biên nhận intake; ca Kế toán offline, sổ cái, quyền chưa chạy) |
| CER-07A | API surface + tương thích ứng viên, npm / pnpm, migration + test trên Kế toán, Kiot, Cake (không SKIP) | OBSERVED |
| CER-07B | Upgrade plan/apply, lock / artifact / authz / AGENTS đúng, từ chối drift, rollback | OBSERVED |
| CER-08A | Claim path, chủ module, worktree / DB test riêng, cổng reviewer; negative ngoài phạm vi | OBSERVED |
| CER-08B | ≥ 5 worktree / agent làm 5 việc, thống kê diff / xung đột / test, merge 0 xung đột | NOT_RUN |
| CER-09A | H1 + H2 cùng artifact SHA256, parity draft → approval, intake kế toán công khai | NOT_RUN |
| CER-09B | H3 cài đúng SHA256 như H1, API / UI / DB thật, chỉ wiring ở host | NOT_RUN |
| CER-10A | Một lỗi thật của pilot: ca tái hiện, đỏ-trước / xanh-sau, gắn Trust Silk + run_id | NOT_RUN |
| CER-10B | Open BA index đúng nguồn / phiên bản, agent consumer khám phá → dùng lại → test thật | NOT_RUN |

<!-- [2026-12-28 08:21 PM Johnny Chu - Chu Hoàng Anh] CER-A5 -->
> **CER-A5 (2026-12-28, lane T):** H2 có trong repo (`examples/h2-reference-host/`, chỉ gói lõi công khai). Bằng chứng `packages/cli/test/cer-a5-h2-host.test.mjs` (Postgres thật): đóng MỘT gói dạng Mua hàng (băm D) · host thiếu `accounting.intake` từ chối cùng D theo host dẫn xuất, không ghi gì · H2 cài cùng D (`module_registry.build_hash` = lock = băm thư mục = D) · duyệt ⇒ `mua-hang.purchase.approved@1` giao một lần ⇒ một biên nhận intake · gửi lặp / duyệt lại cùng phiên bản / giao lại / mất dấu đã xử lý / cài lại ⇒ không có biên nhận thứ hai (intake trả `duplicate`). Chỉ hai dòng trên lên OBSERVED; CER-09A / CER-09B giữ NOT_RUN (cần H1 open-ketoan, H3 open-kiot — còn là yêu cầu), CER-05A giữ NOT_RUN (module thử, không phải Mua hàng thật). Cầu outbox → intake nằm ở host vì `SubscriberContext` chưa có `ctx.port` (yêu cầu gửi OB-L3).

## 7. Kế hoạch contract (CER-L1)

1. `bizcity_module@1` → 1.x, chỉ thêm trường tuỳ chọn: `artifact { file, sha256, integrity, sourceCommit }`, `owns.paths[]`, `ports { provides[], requires[] }`, `degradation { <port>: block | hide | readonly }`, `requires.core` trong manifest. Chuẩn gốc ở bizcity-platform `BIZCITY-MODULE-v1`; schema + SC-MOD ở open-ketoan đồng bộ sau.
2. `ModuleDef.dir?` trong module-sdk.
3. Tài liệu chuẩn cho `bizcity_release_manifest@1` (đang chỉ có mã) và phần module của nó.
4. Port `accounting.intake` (nhận yêu cầu ghi sổ, không ghi sổ) và `masterdata.read` (partner / product / branch).
5. Sự kiện `mua-hang.purchase.approved@1` (dedupeKey = docKey `mh:<id>` + version).
6. Silk cần có: idempotency, accounting-intake (chưa tồn tại).

<!-- [2026-12-28 07:39 PM Johnny Chu - Chu Hoàng Anh] CER-L1 -->
> **Trạng thái (2026-12-28, lane T):** mục 1–2 đã merge (CER-A1 #1056, bizcity-platform #328). Mục 4–5 có trong lõi: `ACCOUNTING_INTAKE_PORT` (`request` = yêu cầu ghi sổ có khoá idempotency, không có hàm ghi sổ), `MASTERDATA_READ_PORT` (`partner` / `product` / `branch`, chỉ đọc), `PURCHASE_APPROVED_EVENT` + `purchaseApprovedV1Schema` (chỉ mã và số) + `purchaseApprovedDedupeKey` (`mh:<id>@<phiên bản>`) trong `@bizcity/contracts`, xuất lại qua `@bizcity/module-sdk`. Cài Mua hàng lên host chưa gắn `accounting.intake` bị từ chối theo host dẫn xuất (CER-A4); `degradation` chỉ cứu phần manifest khai. Bằng chứng: `packages/platform/test/cer-l1-purchase-contract.test.mjs` (Postgres; đỏ-trước trên main 0/4). Còn mở: mục 3 (tài liệu `bizcity_release_manifest@1`), mục 6 (Silk), host kế toán gắn cổng thật (CER-L3, open-ketoan) — lõi chỉ gửi yêu cầu.

<!-- [2026-12-28 11:34 PM Johnny Chu - Chu Hoàng Anh] CER-L1 mục 3, 6 -->
> **Mục 3 và 6 (2026-12-28, lane T; phần open-backend merge sau đóng băng 0.9.18, chữ chuẩn #329 GIỮ chờ chủ duyệt vì đổi chuẩn đã chấp nhận):**
> - **Mục 3:** chữ chuẩn ở bizcity-platform #329, `bizcity_release@1` 1.1.0 §5b. Nội dung: `bizcity_release_manifest@1` (bản phát hành lõi, trước đây chỉ có mã), biên nhận gói module `bizcity_module_artifact@1` (digest D = băm thư mục mã = `build_hash`), khai báo cài đọc từ manifest theo host dẫn xuất (`requires.core`, năng lực / cổng, thư viện, `degradation`), khoá `bizcity_module_artifacts@1`, luật R-REL-MOD-1…6. Không thêm khuôn mới. Bản phát hành lõi **không** có phần liệt kê module: module phát hành riêng bằng biên nhận.
> - **Mục 6:** hai Silk **nháp, chưa kiểm chứng** (`verification: none`) ở `64-cer-silk-drafts/` (đã xoá, xem dòng dưới), soạn đúng theo điều A2–A5 đã chạy: `cer.accounting-intake` (module xin ghi sổ, không ghi sổ) và `cer.purchase-approval-idempotency` (một lần duyệt ⇒ một biên nhận intake; khác `trust.idempotency`). Chưa đặt vào `docs/silk/` (lane OB-L3): đặt bằng `silk.mjs new`; đã ghim theo main sau khi #1089 merge (`29fee9c6`). <!-- [2026-12-29 01:46 AM Johnny Chu - Chu Hoàng Anh] CER-L1 mục 6 — ghim lại theo main sau khi #1089 merge -->
> - **Mục 6 — đã đặt:** OB-L3 đặt hai Silk vào `docs/silk/` (#1111): [cer.accounting-intake](../../silk/cer.accounting-intake.silk.md), [cer.purchase-approval-idempotency](../../silk/cer.purchase-approval-idempotency.silk.md). Bản nháp ở `64-cer-silk-drafts/` đã xoá; nguồn duy nhất là `docs/silk/`. <!-- [2026-12-29 02:39 AM Johnny Chu - Chu Hoàng Anh] CER-L1 mục 6 -->
> - **Bước sau:** OB-L3 đang thêm `ctx.port` vào `SubscriberContext`. Khi có, một bước CER sau dời lời gọi outbox → intake từ host H2 vào subscriber của module rồi chạy lại các ca chống trùng.
> - **Đã làm (CER-A5b, lane T):** lời gọi outbox → intake nay nằm trong subscriber của CHÍNH module (`mua-hang.accounting-intake`, gọi `subscriberPort(ctx, ACCOUNTING_INTAKE_PORT)`, #1102); host H2 chỉ CẤP hai cổng. Ca 5a–5f + phiên bản 2 chạy lại trên Postgres thật bằng vai `oc_app` (RLS đóng khi thiếu tenant): một lần duyệt ⇒ một biên nhận, phát lại ⇒ duplicate, tenant khác có biên nhận riêng, cùng digest D chỉ trên H2. <!-- [2026-12-29 02:12 AM Johnny Chu - Chu Hoàng Anh] CER-A5b -->

<!-- [2026-12-29 11:01 AM Johnny Chu - Chu Hoàng Anh] CER-06A -->
> **CER-06A (2026-12-29, lane T):** bằng chứng `packages/cli/test/cer-06a-h2-lifecycle.test.mjs` (Postgres thật, mỗi bước một tiến trình CLI riêng, vai `oc_app`): gói module có lược đồ riêng `mod_<khoá>` và migration có RLS · cài trên CSDL sạch · ghi dữ liệu cho hai đơn vị · cài lại cùng bản ⇒ `unchanged` · nâng 1.0.0 → 1.1.0 (migration thêm cột có mặc định) ⇒ `upgraded`, dữ liệu giữ nguyên, lock ghi `previous` · cài lại bản 1.0.0 ⇒ từ chối `MODULE_DOWNGRADE` (lỗi tìm thấy khi viết ca này, sửa ở #1127) · gỡ ⇒ `disabled`, gỡ lại ⇒ `unchanged`, cài lại 1.1.0 · sao lưu, khôi phục vào CSDL tạm, so sổ module, migration và dữ liệu từng đơn vị ⇒ khớp. Ghi nhận OBSERVED, không PASS: gói là module thử, không phải Mua hàng thật.
> - **Việc tiếp (chưa sửa):** `loadArtifactDir` (`packages/module-sdk/src/artifacts.ts`) nạp `module.mjs` theo đường dẫn cố định, nên trong MỘT tiến trình, thư mục đã bị thay bằng bản mới vẫn trả về module cũ (bộ nhớ đệm import của ESM). CLI không bị vì mỗi lệnh là một tiến trình; host chạy lâu mà nâng module tại chỗ thì sẽ dùng mã cũ tới khi khởi động lại. Ca 06A vì vậy chạy mỗi bước trong tiến trình riêng. Cách sửa đề xuất (chờ lane sở hữu module-sdk): nạp theo URL có băm của gói (`?sha=<D>`) hoặc ghi rõ "nâng module cần khởi động lại".


## 8. Lát P0 (CER-L3, theo quyết định 2)

`modules/mua-hang/bizcity.module.json` (kind `module`), một bảng `purchase_documents` do module migrate, 4 action (upsert, submit, approve, cancel), workflow draft / pending_approval / approved / cancelled, phát `mua-hang.purchase.approved@1` qua outbox, đọc master data qua port. Không đụng `@ketoan/kernel`, không ghi sổ trực tiếp.

Thay đổi lõi cần trước, xếp theo thứ tự additive nhỏ nhất (CER-L2): (1) trường manifest + `dir` · (2) `bizcity module pack | verify` · (3) nạp production từ tgz đã cài có digest · (4) kiểm port lúc plan · (5) gate consumer pnpm · (6) open-kiot vào cổng consumer · (7) kiểm đường sở hữu · (8) kiểm import-boundary · (9) biên nhận phát hành module.
