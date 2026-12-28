---
silk: bizcity_silk_thread@1
id: cer.accounting-intake
title: A module asks accounting to post; it never posts
intent: A business module hands an approved document to the accounting host as an idempotent intake request through the public accounting.intake port, and is refused at install on a host that cannot take it.
keywords: [accounting intake, ghi sổ, yêu cầu ghi sổ, intake, accounting.intake, masterdata.read, purchase approved, mua hàng, portable module, composable ERP, CER]
version: 0.1.0
language: en
repo: hoanganh8389/open-backend
commit: c64bda40619c1e1baf5ede20d7e2f9e472546f65
updated: 2026-12-29
origin: retrospective
spec: proposed
implementation: partial
verification: none
acceptance: not-recorded
sharing: repo
related: [cer.purchase-approval-idempotency, trust.idempotency]
contributors: [gh:hoanganh8389]
---

<!-- [2026-12-29 02:18 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — đặt bản nháp CER-L1 mục 6 (#1101) vào docs/silk bằng silk.new, ghim main (sau CER-A5b #1110); thêm cột Loại, khoảng trống, test, dùng lại từ bản nháp -->
<!-- sinh bằng silk.mjs new (việc CER-L1-6); trạng thái để mức thấp nhất, nâng khi có bằng chứng -->

# Silk — A module asks accounting to post; it never posts

## Intent

A business module (first case: Purchase, `mua-hang`) must not write ledger entries. When a document is approved, it emits a versioned event through the outbox. The accounting host turns the event into an intake **request** through the port `accounting.intake`. The accounting host decides whether and how to post. A host without that port refuses the module at install. Out of scope: how accounting posts (open-ketoan's authority), document lines (the event carries codes and numbers only), and money rounding.

## Current rules

| ID | Rule | Type | Source |
|---|---|---|---|
| R01 | `accounting.intake` has one function, `request`, and it returns a receipt `accepted` or `duplicate`. The port has no posting function | invariant | `packages/contracts/src/cer-purchase.ts#AccountingIntakePort` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R02 | The same idempotency key in the same tenant gives one request; a repeat returns `duplicate` with the first request id | invariant | `examples/h2-reference-host/host.mjs#h2Intake` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R03 | A key reused for a different document is a conflict, not a silent overwrite | policy | `examples/h2-reference-host/host.mjs#h2Intake` (no test for this path yet) |
| R04 | The approval event `mua-hang.purchase.approved@1` carries codes and numbers only (strict schema, unknown fields refused) | invariant | `packages/contracts/src/cer-purchase.ts#purchaseApprovedV1Schema` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R05 | The module's own subscriber sends the intake request through `subscriberPort`, keyed by the event dedupe key `mh:<id>@<version>`, in the event's tenant; the host only provides the port | decision | `packages/contracts/src/cer-purchase.ts#purchaseApprovedDedupeKey` · `packages/platform/src/core/events.ts#subscriberPort` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R06 | If the host has no `accounting.intake` (derived host: registered ports), installing the module is refused before anything is written. `degradation` rescues only a need it names | invariant | `packages/platform/src/core/module-plan.ts` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R07 | `masterdata.read` is read-only (`partner` / `product` / `branch` by code, unknown ⇒ `null`) | invariant | `packages/contracts/src/cer-purchase.ts#MasterdataReadPort` · `examples/h2-reference-host/host.mjs#h2Masterdata` |

## Known gaps

- <!-- [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b --> The step from the outbox to the intake now sits in the module's own subscriber (core #1102 `subscriberPort`); the H2 host only provides ports.
- The H2 intake is a **reference** that records requests only. A real accounting host (H1, open-ketoan, CER-L3) has not run this flow.
- R03 has code but no test.

## Tests

- `packages/platform/test/cer-l1-purchase-contract.test.mjs` (contract, refusal on a host without intake)
- `packages/cli/test/cer-a5-h2-host.test.mjs` (H2 end to end: one delivery, one receipt; host without intake refuses the same digest)

## Reuse

From another repo, cite `hoanganh8389/open-backend:cer.accounting-intake` with version and pinned commit, provide `accounting.intake` in your host, and run your own tests on your own database. A PASS here does not prove another host.

## Credits

- gh:hoanganh8389 — authored the rules in hoanganh8389/open-backend#1089@29fee9c6, hoanganh8389/open-backend#1101@f80fce6f

## History

- 2026-12-29: recovered retrospectively from hoanganh8389/open-backend#1089@29fee9c6, hoanganh8389/open-backend#1101@f80fce6f; not native evidence (UIU-05b).

## Sources

- `packages/contracts/src/cer-purchase.ts`
- `packages/platform/test/cer-l1-purchase-contract.test.mjs`
- `examples/h2-reference-host/host.mjs`
- `packages/cli/test/cer-a5-h2-host.test.mjs`
- `packages/platform/src/core/module-plan.ts`
- `docs/phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/62-COMPOSABLE-ERP-CER.md` §7 · `packages/contracts/src/cer-purchase.ts` · `examples/h2-reference-host/README.md`
