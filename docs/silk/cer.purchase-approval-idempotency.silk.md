---
silk: bizcity_silk_thread@1
id: cer.purchase-approval-idempotency
title: One approval, one intake receipt
intent: Approving a document once, or repeating, replaying, redelivering or reinstalling, gives exactly one accounting intake request per document version.
keywords: [idempotency, idempotent, chống trùng, duyệt lại, replay, redelivery, giao lại, dedupe, outbox, Idempotency-Key, accounting intake, purchase, CER]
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
related: [cer.accounting-intake, trust.idempotency]
contributors: [gh:hoanganh8389]
---

<!-- sinh bằng silk.mjs new (việc CER-L1-6); trạng thái để mức thấp nhất, nâng khi có bằng chứng -->

# Silk — One approval, one intake receipt

## Intent

Approving a document once, or repeating, replaying, redelivering or reinstalling, gives exactly one accounting intake request per document version.

## Current rules

| ID | Rule | Source |
|---|---|---|
| R01 | Same Idempotency-Key on the approve action: the first result is replayed, nothing new is written | `packages/platform/src/core/actions.ts#runAction` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R02 | Re-approving the same version under a new key: the outbox drops the event (dedupe key docKey@version, emitEvent returns null) | `packages/platform/src/core/events.ts#emitEvent` · `packages/contracts/src/cer-purchase.ts#purchaseApprovedDedupeKey` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R03 | Redelivering an already processed delivery: the dispatcher counts duplicate and does not run the handler (consumed_at) | `packages/platform/src/core/events.ts#dispatchOnce` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R04 | If the processed mark is lost and the handler runs again, the intake key (docKey@version) returns duplicate, no second request | `examples/h2-reference-host/host.mjs#h2Intake` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R05 | Reinstalling the same packed module (same digest) gives unchanged and keeps the registry digest (no new events is not asserted yet) | `packages/cli/src/module-install-artifact.mjs#installArtifact` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R06 | A new document version is a new fact: new event, new request (idempotency never swallows real work) | `packages/cli/test/cer-a5-h2-host.test.mjs` |

## Credits

- gh:hoanganh8389 — authored the rules in hoanganh8389/open-backend#1089@29fee9c6, hoanganh8389/open-backend#1101@f80fce6f

## History

- 2026-12-29: recovered retrospectively from hoanganh8389/open-backend#1089@29fee9c6, hoanganh8389/open-backend#1101@f80fce6f; not native evidence (UIU-05b).

## Sources

- `packages/platform/src/core/actions.ts`
- `packages/cli/test/cer-a5-h2-host.test.mjs`
- `packages/platform/src/core/events.ts`
- `packages/contracts/src/cer-purchase.ts`
- `packages/platform/test/cer-l1-purchase-contract.test.mjs`
- `examples/h2-reference-host/host.mjs`
- `packages/cli/src/module-install-artifact.mjs`
