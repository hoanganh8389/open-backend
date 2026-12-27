# 61 · Portable Work — rà soát hiện trạng (P0)

<!-- [2026-12-27 10:06 AM Johnny Chu - Chu Hoàng Anh] PHASE-009 PW-0 — rà soát năng lực "kinh nghiệm truyền thừa được" trên open-silk, bizcity-platform, open-ba, opensilk-benchmarks, opensilk-growth, open-ketoan, open-kiot, open-pos; chỉ đo, không đổi canon -->

**Trạng thái: biên bản rà soát.** Không có quyết định canon nào ở đây; mục §5 là đề xuất chờ chủ dự án. Portable Work được hiểu là **thuộc tính truyền thừa** của tài sản đã có (Business Silk, Trust Silk, bằng chứng, hợp đồng), không phải loại tài sản mới (One Silk Rule).

Bản đọc: open-silk `e52271f7`, bizcity-platform `8a518e0`, open-ba `ebb5c3f`, opensilk-benchmarks `2e7f85d`, opensilk-growth `origin/main 2eaefb6`, open-ketoan `6de919e`, open-kiot `306a3e8`, open-pos `104b307`. Tài liệu không được tính là đã làm; IMPLEMENTED cần mã và test chạy được.

## 1. Kết luận ngắn

- **Không năng lực nào VERIFIED IN PRODUCTION.** Mọi biên nhận đã commit là lượt trên máy dev (`environment.type: local`). Không có bằng chứng từ cửa hàng thật.
- **Khung đã đủ để tích luỹ; vòng truyền thừa thì chưa khép.** Silk, chỉ mục, mức M1–M5, vòng học LL1–LL7, intake, sổ bằng chứng đều có mã và test. ~~Mọi Silk đang dưới M1 (61/61), LL4–LL7 = 0~~ — **đo lại chiều 27/12 (§4b): 14 Trust Silk của open-silk đạt M1; vòng học LL4 11 · LL5 11 · LL6 0 · LL7 0.** `proven_cross_repo` vẫn = 0 ở mọi repo.
- **Vì sao chưa khép:** đường đi từ "agent tìm thấy tri thức" tới "máy đếm được lần dùng lại" bị đứt ở ba chỗ. Hai chỗ đã sửa trong đợt này (§4); chỗ thứ ba là thiếu người duyệt Silk (M1) và thiếu việc thật đi qua.

## 2. Bảng phân loại

| Năng lực | Loại | Bằng chứng | Khoảng trống |
|---|---|---|---|
| One Silk Rule (chỉ Business + Trust) | IMPLEMENTED | platform `tools/silk.mjs` `KINDS`/SILK-14, test OS-7…15 | chuẩn còn ghi "nháp chờ chủ duyệt" |
| Định dạng Silk `bizcity_silk_thread@1` | IMPLEMENTED | platform `tools/silk.mjs` SILK-1…14, `docs/standard/BIZCITY-SILK-THREAD-v1.md` | thiếu trường tiêu chí đánh giá, bằng chứng truyền thừa (§3) |
| Silk Index + tra cứu cho agent | IMPLEMENTED | `silk.mjs find/show/project/library`, `library/manifest.json` ký ed25519; Open BA bộ câu 12/12 | bộ câu nhỏ, do người giữ repo viết |
| Silk Maturity M1–M5 | IMPLEMENTED | platform `tools/lib/silk-maturity.mjs`, `silk-maturity-test.mjs` | 61/61 Silk dưới M1 (chưa có dòng `silk-review` của người) |
| Vòng học LL1–LL7 | IMPLEMENTED | platform `tools/lib/silk-loop.mjs` | 11 bài học dừng ở LL3: `NO_RUN_RECEIPT` |
| Failure Ledger | IMPLEMENTED | open-silk `tools/kiem-loi-da-gap.mjs`, `docs/LOI-DA-GAP.md` (227 dòng), test `kiem-loi-da-gap.test.mjs` | chưa dòng nào có nguyên nhân gốc được người xác nhận |
| Property testing | PARTIAL | open-silk `fl-tinh-chat-ba1.test.mjs`, `fl-tinh-chat-ngay-kinh-doanh.test.mjs`; open-ketoan `l233-…`, `d10-tinh-chat-mot-lan-thu.test.ts` | chưa có bộ sinh / thu nhỏ dùng chung |
| Trust Framework / trust-evidence | IMPLEMENTED (cổng chỉ ở phát hành) | open-silk `tools/trust-scoreboard.mjs` (băm từng tệp test + `codeHash`), `release.yml --gate` | `ci.yml` không chạy `--gate`; 2/23 tệp đã lệch băm sau 0.9.15 (`roles.test.mjs`, `inspect-repair.test.mjs`). ~~⇒ LL4 về 0~~ — sai nguyên nhân, xem §4b: LL4 đọc gói `docs/trust/bien-nhan`, không đọc `trust-evidence.json` |
| Conformance | IMPLEMENTED | open-silk `packages/testing/src/conformance/*` | khuôn chép từ open-ketoan `tests/conformance` |
| Reconciliation | IMPLEMENTED (đồng bộ) | open-silk `core/sync/reconcile.ts`; open-ketoan `inventory-reconcile.test.ts` | đối chiếu kho / kế toán chỉ ở open-ketoan |
| Adaptive Test Memory (ưu tiên, bóng, chọn) | IMPLEMENTED, tự bật | open-silk `packages/testing/src/runner/{priority,shadow,select}.ts` + test | `--select` chưa đạt 0 bỏ sót trên 20 thay đổi thật |
| Impact Cache | PARTIAL | `runner/impact.ts` chỉ nhớ trong một tiến trình | không lưu giữa các lượt |
| Evidence Cache (`--fingerprint`, `--reuse`) | IMPLEMENTED | `runner/reuse.ts` + test | tỉ lệ trúng trên chuỗi PR thật chưa đo |
| Sổ bằng chứng `bizcity_verification_run@1` | IMPLEMENTED | open-silk `evidence/record.ts`; platform `verification-run-check.mjs` | **ba nơi giữ bằng chứng cùng loại** (dưới) |
| Native Intake (start / report / gate) | IMPLEMENTED; **dùng thật: MISSING** | platform `silk-intake-record/gate/assets.mjs` | cohort UIU-05b BLOCKED, 0 biên nhận việc thật — xem §4 |
| `silk.gate` | PARTIAL | platform `tools/lib/silk-gate.mjs` | chỉ nhắc, chặn khi `--strict` |
| Dùng lại xuyên repo (M4) | PARTIAL | `silk-maturity.mjs` `proven_cross_repo` | = 0 mọi repo |
| Open BA scoreboard (kế thừa, liền mạch) | IMPLEMENTED | open-ba `tools/scoreboard.mjs`, `inheritance.mjs`, `seamless.mjs` + test | tổng kế thừa UNKNOWN (đo 50/100 trọng số) |
| Open Neuralese | IMPLEMENTED | platform `tools/neuralese.mjs` | chưa lượt so sánh nào (benchmarks "Blocked") |
| Đánh giá độc lập model | PARTIAL | benchmarks `results/schema.json` ghi `model`, `agent`, digest bộ tài sản | 1 model, 1 nhánh, 3 lượt; chưa task nào chạy trên ≥ 2 model; không ghi version Silk |
| Three Less | PARTIAL | Open BA trụ Three Less | 0/0 ⇒ UNKNOWN; chưa có mốc thời gian / token |
| Lint + CI | IMPLEMENTED | open-silk `ci.yml` (`pnpm test`, `kiem-lint`); platform `ci.yml` | CI chỉ kiểm khuôn; không chặn theo maturity / dùng lại |
| Đếm Silk | DUPLICATED | platform `silk-kpi.mjs` và growth `automation/lib/silk.mjs` `countSilks` + `automation/scoreboard/run.mjs` | growth tự đọc lại chữ Silk thay vì dùng chỉ mục / maturity của platform |
| Nơi giữ bằng chứng | DUPLICATED (một phần) | open-silk `docs/trust/trust-evidence.json`, `docs/trust/stability-evidence-latest.json`, `docs/trust/bien-nhan/` | ba nơi, mỗi nơi ghim băm riêng |
| Hướng dẫn riêng cho model tách khỏi tri thức | PARTIAL | `AGENTS.md` không nêu model; `CLAUDE.md` chỉ trỏ `AGENTS.md`; R-STD-SILK-7 cấm tên model trong Silk | không có nơi riêng cho mẹo theo model; `AGENTS.md` trộn luật bền với chữ quảng bá |

**Ghi model / agent:** benchmarks ghi `model` + `agent` mỗi lượt; báo cáo intake có `environment.agent` (mặc định `unknown`); quan sát `observe.mjs` đếm model theo phiên. Silk (R-STD-SILK-7), biên nhận agent (ADR-0005) và manifest lượt chạy (`provenance` đóng) **cố ý không** ghi model. Đây là chính sách, không phải thiếu sót — đổi phải do chủ quyết (§5 Q-PW-1).

## 3. Silk hôm nay so với 18 trường của Portable Silk

- **Đã có:** id + version + commit ghim; mục đích (intent); luật có loại (invariant, policy, decision…); lỗi đã biết (Known failures → Failure Ledger); bằng chứng (runs, acceptance_ref); test và property (Verification bindings, `property_refs`); chỗ cài đặt (`file#symbol`); phụ thuộc (`requires`, `extends`, `derived_from`…); nguồn gốc (origin, repo, commit, History).
- **Một phần:** bối cảnh nghiệp vụ (chỉ intent); hành vi kỳ vọng (Flow, ví dụ — tuỳ chọn); hợp đồng (mục chữ tự do); tương thích (tính từ ghim + `stale`, không khai); lịch sử dùng lại (tính ngoài Silk từ biên nhận); maturity (chỉ tính, không có trường — đúng thiết kế).
- **Chưa có:** tiêu chí đánh giá (ngoài các cổng M); bằng chứng truyền thừa (sang model / ngôn ngữ / repo khác — `proven_cross_repo` tính được nhưng = 0).

Hai trường thiếu nên là **kết quả tính** (như maturity), không phải chữ tự khai, để không ai tự nâng mức.

## 4. Đã sửa trong đợt này (trước → sau)

| Chỗ đứt | Trước | Sau | Bằng chứng |
|---|---|---|---|
| Agent không thấy tri thức repo khác | `intake start` chỉ tra thư viện khi repo **không** có sợi khớp ⇒ 6 biên nhận open-kiot không có `library.search` nào; R0-MONEY tự làm lại tiền dòng dù open-ketoan có `sales.pos-line-money` | luôn tra; `ALSO_IN_LIBRARY` | platform #320, #321; self-test G10 đỏ với điều kiện cũ |
| Không ghi được báo cáo intake vào sổ | `bizcity-evidence run` chỉ gắn JUnit + log; không lệnh nào tạo được lượt `acceptance` có `native-intake-report.json` | `run --attach <tệp>` | open-silk #1017; `g11-evidence-attach.test.mjs` 3 ca, đỏ khi bỏ sửa |
| Bản clone sạch không thấy sổ | M4 đọc `.bizcity/evidence` (không trong git) ⇒ scoreboard hằng ngày không bao giờ thấy lần dùng lại | Open BA truyền `docs/trust/bien-nhan` của nguồn và đích vào `maturity --evidence` | open-ba #18 |
| Scoreboard ra null | `--sources` tương đối ⇒ maturity / failure ledger / LL = null | đường dẫn tuyệt đối | open-ba #16 |
| "verified" tự khai | mục nghiệm thu ghi `verified` là được cộng | chỉ cộng khi có biên nhận máy PASS hợp lệ | open-ba #17 |
| Dùng lại xuyên repo không chứng minh được | G9: báo cáo bỏ version của REUSE xuyên repo | giữ version + quy tắc | platform #318 |

## 4b. Đo lại chiều 27/12: hai số trong §1 sai vì lỗi đo, không phải vì thiếu việc <!-- [2026-12-27 11:13 AM Johnny Chu - Chu Hoàng Anh] PHASE-009 G12 — đính chính §1 sau khi đo lại -->

| Số | Đã ghi sáng 27/12 | Thật | Vì sao sai | Sửa |
|---|---|---|---|---|
| Trust Silk đạt M1 | 0 / 31 | 14 / 31 | `symbolRegion` không nhận `"id": "SI-02"` trong JSON ⇒ vùng của `stability-properties.json#<mã>` kéo từ dòng 26 tới hết tệp (2853) ⇒ mọi sửa catalog đưa cả 30 sợi về `SOURCE_CHANGED`, chặn dòng `silk-review` chủ đã ký 26/12 | bizcity-platform #322 (G12, self-test đỏ trước khi sửa) |
| Vòng học LL4 | 0 | 11 | máy đo thiếu bản build `@bizcity/testing/evidence`; `kiem-loi-da-gap` chỉ báo stderr rồi đi tiếp không có biên nhận ⇒ `NO_RUN_RECEIPT` | open-ba #23 (thiếu bản build ⇒ UNKNOWN có lý do) |
| Vòng học LL5 | 0 | 11 | cùng gốc với dòng M1 (`SOURCE_CHANGED`) | platform #322 |

Bảng sau khi đo lại: open-ba #22. Không ghim lại Silk nào (open-silk #1023 đóng, không merge): sửa ở gốc thì các ghim 24/12 vẫn đúng. LL6 = 0 vì chưa có lần dùng lại đã kiểm chứng (`NO_VERIFIED_REUSE`), đúng với §5 mục 1.

**Chạy trọn trên bản nháp open-kiot** (`306a3e8` + thay đổi giả): intake tìm ra `open-ketoan:accounting.posting-traceability` → lượt test PASS → báo cáo intake vào sổ bằng `--attach` → `silk.mjs maturity` của open-ketoan: **cổng M4 PASS, `proven_cross_repo` 1**. Đây là chứng minh đường đi, không phải số thật. Mẫu cho contributor: open-kiot `docs/silk/INTAKE-MAU.md` (#65).

## 5. Khoảng trống còn lại, xếp theo giá trị

| # | Việc | Ai / chờ gì |
|---|---|---|
| 1 | Việc thật đầu tiên đi hết mẫu intake: NI-AT-6 của open-kiot REUSE `accounting.posting-traceability` | phiên open-kiot; cần bản phát hành open-silk có `--attach` (hoặc gọi thẳng `bin/`) |
| 2 | Người duyệt Silk để qua M1 (`silk-review`) — chặn mọi mức cao hơn. Đã có 14 Trust Silk (§4b); còn 17 sợi open-silk và mọi Business Silk | chủ / người được giao duyệt |
| 3 | Chạy lại `trust-scoreboard --run` (2 tệp lệch băm) và đưa `--gate` vào PR CI. Không còn chặn LL4 (§4b) | open-silk lane I; CI đang khoá billing |
| 4 | Công bố `open-ketoan:sales.pos-store-day-realtime` vào thư viện (Store Day là việc kế của Kiot, hiện `NOT_FOUND`) | chủ ký thế hệ thư viện mới |
| 5 | Gộp ba nơi giữ bằng chứng về sổ `bizcity_verification_run@1` | thiết kế trước (R-FLOW §3) |
| 6 | Growth đọc chỉ mục / maturity của platform thay vì tự đếm | opensilk-growth |
| 7 | Đánh giá chéo model: cùng một task benchmark trên ≥ 2 model, ghi version Silk | benchmarks; cần lệnh và trần USD của chủ (mỗi lượt tốn tiền) |

**Câu hỏi cho chủ:**
- **Q-PW-1** — Có ghi model / agent vào bằng chứng không? Hiện Silk, biên nhận agent và manifest cố ý không ghi. Đề xuất: giữ nguyên trong Silk (tri thức độc lập model); chỉ cho phép ở kết quả benchmark (đã có) và một trường tuỳ chọn trong báo cáo intake (`environment.agent`, đã có). Không đổi schema manifest.
- **Q-PW-2** — Thêm hai kết quả tính vào maturity (tiêu chí đánh giá = các ca gắn quy tắc; bằng chứng truyền thừa = `proven_cross_repo` + benchmark chéo model) thay vì thêm trường vào `.silk.md`?
- **Q-PW-3** — Có cần `PORTABLE-WORK-CANON.md` riêng không? Đề xuất: không; ghi nguyên tắc "tài sản độc lập model" thành một dòng trong canon hiện có khi chủ duyệt, tránh thêm tài liệu canon trùng.

## 6. ERP 10.000 (thí điểm)

Thước đo nằm ở open-ketoan: `docs/audits/ERP10K-MATURITY-AUDIT-2026-12-24.md` (33/60, chưa sẵn sàng). Với từng mảng, open-ketoan đã có mã + test cho phần lớn (đăng sổ một cửa, cách ly đơn vị, phạm vi nơi làm việc, đối chiếu kho, giao dịch nội bộ, hợp nhất); Store Day và chốt ngày còn một phần (chưa bật mặc định). open-kiot mới có bán hàng, cách ly đơn vị, phạm vi quầy, chuyển đổi, tiền dòng; chưa có đăng sổ, Store Day, chốt ngày, đối chiếu. Chỉ một sợi Kiot nối tri thức Kế toán (`retail.line-money` → `sales.pos-line-money`). Việc NI-AT-5/6 nên đọc trước: Silk `sales.pos-store-day-realtime`, `accounting.posting-traceability`, `cash.one-collection-one-entry`; mã `document.service.ts` (`postDocumentIn`), `store-day/gate.ts`, `modules/pos/api/ghi-so.ts`; test `bl-30-cong-ghi-so`, `bh31-store-day-rt-b1/b3`, `l233-…`, `d10-…`.
