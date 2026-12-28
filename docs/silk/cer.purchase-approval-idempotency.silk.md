---
silk: bizcity_silk_thread@1
id: cer.purchase-approval-idempotency
title: One approval, one intake receipt
intent: Approving a document once, or repeating, replaying, redelivering or reinstalling, gives exactly one accounting intake request per document version.
keywords: [idempotency, idempotent, chống trùng, duyệt lại, replay, redelivery, giao lại, dedupe, outbox, Idempotency-Key, accounting intake, purchase, CER]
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
related: [cer.accounting-intake, trust.idempotency]
contributors: [gh:hoanganh8389]
---

<!-- [2026-12-29 02:18 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — đặt bản nháp CER-L1 mục 6 (#1101) vào docs/silk bằng silk.new, ghim main (sau CER-A5b #1110); thêm cột Loại, khoảng trống, test, dùng lại từ bản nháp -->
<!-- sinh bằng silk.mjs new (việc CER-L1-6); trạng thái để mức thấp nhất, nâng khi có bằng chứng -->

# Silk — One approval, one intake receipt

## Intent

One business fact (document `mh:<id>` approved at version v) must reach accounting as one intake request. Four layers each stop a different repeat; the layers are not interchangeable. Distinct from `trust.idempotency` (TS-03), which covers retries of one in-process subscriber; this thread covers the chain from the action to the intake port. Out of scope: two different documents with the same content (that is a business duplicate, not a replay).

## Current rules

| ID | Rule | Type | Source |
|---|---|---|---|
| R01 | Same Idempotency-Key on the approve action ⇒ the first result is replayed, nothing new is written | invariant | `packages/platform/src/core/actions.ts#runAction` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R02 | Re-approving the same version under a new key ⇒ the outbox drops the event (dedupe key `docKey@version`, `emitEvent` returns `null`) | invariant | `packages/platform/src/core/events.ts#emitEvent` · `packages/contracts/src/cer-purchase.ts#purchaseApprovedDedupeKey` · `packages/platform/test/cer-l1-purchase-contract.test.mjs` |
| R03 | Redelivering an already processed delivery to the module's own subscriber (`mua-hang.accounting-intake`) ⇒ the dispatcher counts `duplicate` and does not run the handler (`consumed_at`) | invariant | `packages/platform/src/core/events.ts#dispatchOnce` · `packages/cli/test/cer-a5-h2-host.test.mjs` (as `oc_app`, step 6c) |
| R04 | If the processed mark is lost and the module's subscriber runs again, its call `subscriberPort(ctx, ACCOUNTING_INTAKE_PORT).request(…)` with the same key (`docKey@version`) gets `duplicate`, no second request. The call runs in the event's tenant: another tenant with the same key gets its own receipt | invariant | `packages/platform/src/core/events.ts#subscriberPort` · `examples/h2-reference-host/host.mjs#h2Intake` · `packages/cli/test/cer-a5-h2-host.test.mjs` (as `oc_app`, step 6d + tenant B) |
| R05 | Reinstalling the same packed module (same digest) ⇒ `unchanged`, registry digest kept, no new event in the outbox | invariant | `packages/cli/src/module-install-artifact.mjs#installArtifact` · `packages/cli/test/cer-a5-h2-host.test.mjs` |
| R06 | A new document version is a new fact ⇒ new event, new request (idempotency never swallows real work) | policy | `packages/cli/test/cer-a5-h2-host.test.mjs` |

## Known gaps

- Proven on one host (H2 reference) with a test module only. H1 (open-ketoan) and H3 (open-kiot) have not run it.
- Crash between intake and commit is covered for the dispatcher in general (`trust.data-durability`, `trust.restart-continuity`), not for this chain specifically.
- <!-- [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b --> Done: the intake call now sits in the module's own subscriber (`subscriberPort`, core #1102); R03–R04 were rerun there as `oc_app`.

## Tests

- `packages/cli/test/cer-a5-h2-host.test.mjs` (steps 5a–5f, and the version-2 case)
- `packages/platform/test/cer-l1-purchase-contract.test.mjs` (outbox dedupe per version)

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
- `docs/phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/62-COMPOSABLE-ERP-CER.md` §6 CER-06B · `docs/silk/trust.idempotency.silk.md`
