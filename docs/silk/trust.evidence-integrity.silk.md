---
silk: bizcity_silk_thread@1
kind: trust
property_refs: [FP-02]
id: trust.evidence-integrity
title: Bằng chứng hỏng không thành PASS
intent: bằng chứng thiếu, hỏng hay bị sửa không được nhận là PASS
keywords: [FP-02, bằng chứng, sổ bằng chứng, giả mạo, evidence, evidence ledger, tamper, log test đỏ, chẩn đoán]
version: 0.2.0
language: vi
repo: hoanganh8389/open-silk
commit: daca0d33b9d71b16c3a126b0f027a154ef21314e
updated: 2027-01-01
origin: retrospective
spec: proposed
implementation: partial
verification: reported
acceptance: not-recorded
sharing: repo
contributors: [Johnny Chu - Chu Hoàng Anh]
neuralese:
  schema: open_neuralese@1
  asset_type: trust-silk
  concepts: [evidence-integrity, evidence-ledger, tamper-detection]
  aliases: [báo đạt mà không có lượt chạy]
---

<!-- SINH TỰ ĐỘNG bởi tools/stability-silk.mjs từ docs/trust/stability-properties.json (FP-02, revision 1) — không sửa tay; sửa catalog rồi chạy lại -->

# Silk — Bằng chứng hỏng không thành PASS

## Ý định

bằng chứng thiếu, hỏng hay bị sửa không được nhận là PASS. Trust Silk gốc cho thuộc tính FP-02 (nhóm FP Failure Prevention, Trust T07, T08, T09). Chủ sở hữu kỹ thuật: packages/testing (evidence). Bất biến, phạm vi và oracle có thẩm quyền nằm ở catalog; tệp này là bản chiếu sinh máy.

## Quy tắc hiện hành

| ID | Quy tắc | Loại | Nguồn |
|---|---|---|---|
| R01 | Bằng chứng thiếu / hỏng / bị sửa không được nhận là PASS (FP-02, revision 1) | invariant | `docs/trust/stability-properties.json#FP-02` · `packages/testing/test/stab-fp02-evidence-integrity.test.mjs` |
| R02 | Máy kiểm chạy một bộ test con mà bộ đó đỏ, hết giờ hoặc chết tiến trình thì phải giữ trọn stdout, stderr, mã thoát hoặc tín hiệu và thời gian chạy ở một tệp ngoài cây repo và in đường dẫn; hết giờ là một kết cục riêng, không tính là test đỏ. Giữ bằng chứng không đổi kết luận: đỏ vẫn là đỏ | invariant | `docs/trust/stability-properties.json#FP-02` · `docs/LOI-DA-GAP.md` (L-388, L-391, L-395) · `packages/platform/test/db-suite-evidence.test.mjs` · `packages/platform/test/l391-web-shell-test-tap.test.mjs` |

## Phạm vi áp dụng

- Phạm vi đã kiểm: sổ bằng chứng cục bộ (@bizcity/testing/evidence) một lượt đã chốt
- Oracle độc lập: "nhận là PASS" = verifyRun ok + complete + manifest PASS (điều kiện bên dùng sổ), không đọc mã bộ kiểm
- R02: công cụ trong tools/ gọi node --test bằng tiến trình con; đã giữ ở kiem-uif (tools/lib/db-suite.mjs) và kiem-web-shell-test
- Bắt buộc ở cổng phát hành: chưa (chờ chủ duyệt) · phạm vi / oracle đã duyệt: chưa

## Cảnh báo

- Sổ cục bộ không ký: sửa manifest rồi ghi lại băm ở history.jsonl không bị phát hiện (ca known-limit). Ảnh chụp công khai cần chữ ký / CI độc lập trước khi tính mức evidence cao hơn LOCAL_REPORTED
- R02 không thuộc verifier của FP-02: PASS của verifier không chứng minh R02. Test của R02 có lượt chạy ghim hay chưa: đọc learningState (node tools/kiem-loi-da-gap.mjs --json)
- R02 CHƯA giữ được: trust-scoreboard --run chỉ ghi mã thoát, số đếm và thời gian nên nguyên nhân L-395 còn UNKNOWN; cùng lỗ hổng ở backend-maturity và app-tren-ban-phat-hanh; kiem-console-csdl chỉ in vài dòng, candidate-receipt chỉ giữ 6 dòng cuối
- R02 CHƯA giữ được: kiem-web-shell-test chưa ghi tín hiệu và chưa đặt trần thời gian
- Lỗi đã gặp `docs/LOI-DA-GAP.md#L-388` (QT · P2, đã sửa (nguyên nhân lần đỏ C14 còn mở: chờ tệp bằng chứng của lần đỏ kế))
- Lỗi đã gặp `docs/LOI-DA-GAP.md#L-391` (QT · P2, đã sửa)
- Lỗi đã gặp `docs/LOI-DA-GAP.md#L-395` (QT · P0, mở — flake chưa chứng minh, chờ lần đỏ kế có tệp bằng chứng)
- Kết quả PASS của verifier chỉ đúng trong phạm vi ở trên; không suy rộng, không chuyển sang repo khác. Độ trưởng thành và health đọc ở docs/trust/STABILITY-MATURITY.md (máy sinh), không ghi ở đây.

## Tests

- Verifier: `packages/testing/test/stab-fp02-evidence-integrity.test.mjs` (ca có tiền tố "STAB FP-02")
- R02: `packages/platform/test/db-suite-evidence.test.mjs`
- R02: `packages/platform/test/l391-web-shell-test-tap.test.mjs`
- Test nền liên quan: `packages/testing/test/el-ghi.test.mjs`

## Dùng lại

Repo khác: dẫn `hoanganh8389/open-silk:trust.evidence-integrity` kèm phiên bản và commit ghim; chạy verifier trên artifact lõi ghim với CSDL thử riêng của mình. PASS ở repo này không chứng minh repo khác.

## Nguồn

`docs/trust/stability-properties.json` · `docs/trust/STABILITY.md`
