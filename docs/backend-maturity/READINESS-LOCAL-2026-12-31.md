<!-- [2026-12-31 04:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 READINESS-LOCAL — J01–J08 on a local pack of main, read against the FR gates -->
# Readiness on main: J01–J08 on a local pack (2026-12-31)

> **Not evidence.** This note does not count toward any gate. The runs used
> `journey-run --local`, which packs the working tree. Every report says
> `valid:false`, and none was written under `docs/receipts`. The FR gates are still
> decided only by journey records of a published release (today v0.9.18). This
> note tells lane R what a release cut from this commit should pass, and what it
> will still fail.

- Commit: `da5f0823` (origin/main, clean tree, version field 0.9.18)
- Command: `node tools/journey-run.mjs --local --journeys J01,J02,J03,J04,J05,J06,J07,J08`
- Each journey ran in fresh Docker containers on the packed build.

## Journeys

| Journey | Main (local pack) | Published v0.9.18 | What changed |
|---|---|---|---|
| J01 install | PASS (7/7 steps) | PASS | — |
| J02 users and sign-in | PASS (6/6, console included) | FAIL: console step, no web-shell in that release | fixed in code |
| J03 data API | PASS (4/4) | PASS | — |
| J04 API keys | PASS (4/4) | FAIL: no `/api/v1/api-keys` | fixed in code |
| J05 roles and scopes | 1 PASS, 3 SKIP | FAIL: no `/roles`, no units | `protected-field-refused` passes; two-scopes / own-scope / other-scope-refused are skipped |
| J06 operate | PASS (3/3) | FAIL: stop-start | fixed in code |
| J07 template retrieve | PASS (4/4) | PASS | — |
| J08 backup and restore | FAIL: backup; restore and foreign-backup-refused blocked | FAIL: backup (`UAR_STATE`) | still fails, see below |

## FR gates

| Gate | Journeys | Main (local) | Why, if not PASS |
|---|---|---|---|
| FR01 | J01 | PASS | — |
| FR02 | G15 | not measured here | release-only: the README of the pinned release |
| FR03 | J02, J05 | J02 PASS, J05 SKIP | owner decision: org units (CLAIMS: OB-L1 J05 users-roles). A skip is not a pass. |
| FR04 | J03, J04, J05 | J03 PASS, J04 PASS, J05 SKIP | same owner decision as FR03 |
| FR05 | J02, J04 | PASS | — |
| FR06 | J06 | PASS | — |
| FR07 | J01, J04 | PASS | — |
| FR08 | G gate | not run | owner / release |
| FR09 | J07 | PASS | — |
| FR10 | G gate | not run | owner / release |

## J08: why backup still fails

The journey follows the template README: install the PostgreSQL client, then
`npx bizcity instance backup`. `pg_dump` exits 1:

```
… "action_requests"
HINT:  To disable the policy for the table's owner, use ALTER TABLE NO FORCE ROW LEVEL SECURITY.
```

`pg_dump` turns off `row_security` for the session. It then refuses any table
whose row-level security applies to the dumping role. The platform tables use
`FORCE ROW LEVEL SECURITY` (`packages/platform/db/migrations/0001_platform_nen_tang.sql`),
so RLS applies even to the owner role that the template runs as. The database tests
(`packages/server/test/backup-3c1.test.mjs`) most likely pass because they dump as
the test database's superuser, which bypasses RLS; not yet checked.

This is a code question, not a release-only one. It still needs a decision on
how the backup sees all rows: a role with `BYPASSRLS` for backup, or a backup
path that sets tenant visibility, or something else. Lane T (OB-L1) keeps it as
the next defect to reproduce with a red test. It is not fixed here.

## What a release from this commit would still miss

1. J05: three steps skip until the owner decides on org units.
2. J08: backup fails on FORCE RLS (code; above).
3. FR02 / FR08 / FR10: need the published release and owner G gates.
