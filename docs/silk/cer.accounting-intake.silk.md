---
silk: bizcity_silk_thread@1
id: cer.accounting-intake
title: A module asks accounting to post; it never posts
intent: A business module hands an approved document to the accounting host as an idempotent intake request through the public accounting.intake port, and is refused at install on a host that cannot take it.
keywords: [accounting intake, ghi sổ, yêu cầu ghi sổ, intake, accounting.intake, masterdata.read, purchase approved, mua hàng, portable module, composable ERP, CER]
version: 0.1.0
language: en
repo: hoanganh8389/open-backend
commit: 99916cc793f862843907f56f94b66a0de8a92858
updated: 2026-12-29
origin: retrospective
spec: proposed
implementation: partial
verification: none
acceptance: not-recorded
sharing: repo
related: [trust.idempotency]
contributors: [gh:hoanganh8389]
---

<!-- sinh bằng silk.mjs new (việc CER-L1-6); trạng thái để mức thấp nhất, nâng khi có bằng chứng -->

# Silk — A module asks accounting to post; it never posts

## Intent

A business module hands an approved document to the accounting host as an idempotent intake request through the public accounting.intake port, and is refused at install on a host that cannot take it.

## Current rules

| ID | Rule | Source |
|---|---|---|
| R01 | accounting.intake has one function, request, and it returns a receipt accepted or duplicate. The port has no posting function | `packages/contracts/src/cer-purchase.ts#AccountingIntakePort` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R02 | The same idempotency key in the same tenant gives one request; a repeat returns duplicate with the first request id | `examples/h2-reference-host/host.mjs#h2Intake` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R03 | A key reused for a different document is a conflict, not a silent overwrite (no test for this path yet) | `examples/h2-reference-host/host.mjs#h2Intake` |
| R04 | The approval event mua-hang.purchase.approved@1 carries codes and numbers only (strict schema, unknown fields refused) | `packages/contracts/src/cer-purchase.ts#purchaseApprovedV1Schema` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R05 | The intake idempotency key is the event dedupe key mh:<id>@<version> | `packages/contracts/src/cer-purchase.ts#purchaseApprovedDedupeKey` · `examples/h2-reference-host/host.mjs#h2IntakeBridge` |
| R06 | If the host has no accounting.intake (derived host: registered ports), installing the module is refused before anything is written; degradation rescues only a need it names | `packages/platform/src/core/module-plan.ts` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R07 | masterdata.read is read-only (partner / product / branch by code, unknown gives null) | `packages/contracts/src/cer-purchase.ts#MasterdataReadPort` · `examples/h2-reference-host/host.mjs#h2Masterdata` |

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
