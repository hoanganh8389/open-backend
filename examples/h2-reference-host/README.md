<!-- [2026-12-28 08:21 PM Johnny Chu - Chu Hoàng Anh] CER-A5 — README của H2 reference host -->
# H2 reference host

A minimal host for proving that one packed module installs, by the same digest, on a host other than the one it was written in (PHASE-009 CER, APR100 A5).

**This is a reference host, not an accounting system.** Its `accounting.intake` only records the requests it receives. It posts nothing and has no ledger. The accounting authority is Open Kế toán (H1).

## What it provides

| Port | Reference implementation |
|---|---|
| `accounting.intake` | Checks the document with `ingestDocumentSchema`, then records one row per idempotency key in `h2_intake_request`. A repeat returns `duplicate` with the first request id. A key reused for another document is a conflict. |
| `masterdata.read` | Reads `partner` / `product` / `branch` by code from the seeded `h2_masterdata` table. Unknown code ⇒ `null`. |

<!-- [2026-12-29 01:57 AM Johnny Chu - Chu Hoàng Anh] CER-A5b -->
The host provides ports only. It registers no subscriber. The module's own subscriber (`mua-hang.accounting-intake` in the test module) takes `mua-hang.purchase.approved@1` from the outbox and calls `accounting.intake` through `subscriberPort(ctx, ACCOUNTING_INTAKE_PORT)`, in the event's tenant. It uses the event's dedupe key (`mh:<id>@<version>`) as the idempotency key.

## Files

| File | Purpose |
|---|---|
| `host.mjs` | `startH2({ intake, masterdata })` provides the ports (nothing else), and returns the derived host (`hostDescription()`) to pass to `installModules` / `installArtifact`. Also `H2_MIGRATIONS`, `seedMasterdata`, `h2Intake`, `h2Masterdata`. |
| `migrations/9301_h2_reference_host.sql` | The host's two tables, with tenant RLS. |
| `core.mjs` | Finds the core checkout (same file as the other examples). |

The host uses only the built core packages: `@bizcity/platform`, `@bizcity/contracts`. It imports no business code.

## Proof

`packages/cli/test/cer-a5-h2-host.test.mjs` runs on real PostgreSQL (`TEST_DATABASE_URL`):

1. A Purchase-shaped test module is packed once ⇒ digest D.
2. A host without `accounting.intake` refuses the same D. Nothing is written.
3. H2 installs the same D. Registry `build_hash`, the lock file and the installed folder all hash to D.
4. Approving a purchase delivers `mua-hang.purchase.approved@1` once to the module's subscriber ⇒ one intake receipt. The test runs as the app role `oc_app`: row-level security is closed without a tenant, so the subscriber must run in the event's tenant. A second tenant approving the same purchase number gets its own receipt.
5. Repeat, re-approve, redeliver, reinstall ⇒ no second receipt (`duplicate`).

Without `TEST_DATABASE_URL` the test is skipped, and a skipped test is not a pass. The evidence covers H2 only. Installing the same digest on H1 (open-ketoan) and H3 (open-kiot) is still open.
