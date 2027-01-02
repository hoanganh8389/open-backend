# Upgrading from 0.9.18 to the next release (DRAFT)

<!-- [2026-12-31 01:25 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES — draft upgrade notes for the release after 0.9.18, for lane R (OB-L0 2026-12-31); facts taken from the merged PRs and their CHANGELOG entries -->

> **Draft for lane R.** The version number, the tag and the final wording belong to lane R. This page covers what is on `main` after the
> 0.9.18 tag (`v0.9.18`, commit 61c9c79c), from the `[Chưa phát hành]` section of [CHANGELOG.md](../CHANGELOG.md) and the merged PRs named
> in each row. If a change is reverted or more land before the release, update this page with them.

It lists only changes that alter behaviour for someone upgrading an app from 0.9.18. New features that do nothing until you turn them on
are listed briefly at the end. Run `node tools/api-surface.mjs --check` (0 breaking exports at the time of writing) and the migrations on a
copy of production before you switch.

## Checklist

1. Replace every `replace-with…` value in your `.env` before starting in production (§1).
2. Run `migrate` before you start the new server, or writes are refused until you do (§2).
2b. <!-- [2026-12-31 09:42 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 --> Multi-site apps with `migrateExtras`: pass `migratePending` too, or every `site migrate` run takes every site through backup and the upgrading window (§2b).
3. Add a `-- bizcity:destructive-reviewed <reason>` line to any pending migration that drops data (§3).
3a. <!-- [2026-12-31 07:52 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 --> A module migration that runs `SET ROLE` / `RESET ROLE` / `SET SESSION AUTHORIZATION` / `set_config('role', …)` is refused with `MODULE_MIGRATION_ROLE_SWITCH`: move that step out of the module (§3a).
4. Check administrators and approvers under the new authorization rules (§4–§6).
5. Clients that keep the refresh token themselves: drop it when a refresh answer has none (§8).
6. Optional but recommended: give the runtime role its own login (§10).
7. Before relying on `instance backup`, install the PostgreSQL client tools of the server's major version where it runs (§14).
8. With sign-in on, check who holds `users:read` / `users:write`: user administration and roles are now mounted (§15).
9. If a client validates OpenAPI or MCP output schemas strictly, re-generate or re-check it: collection fields and list rows now carry their JSON type (§16).
10. If your app imports an installed module but does not pass it to `createServer`, rebuild `bizcity.lock.json` once, or production refuses to start with `UAR_LOCK_DRIFT` (§9, Security fixes L-318). <!-- [2026-12-31 03:57 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES L-318 placement -->

11. <!-- [2026-12-31 04:23 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 --> Long database work in a request or a job handler: the runtime pool now has time limits. A statement over 60 s is cancelled unless the handler sets `timeoutMs` or you raise `DB_STATEMENT_TIMEOUT_MS` (§9, L-324).

12. <!-- [2026-12-31 04:22 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS --> Plan a maintenance window for core migration 0043 on large `user_role_assignments` / `entity_tasks` tables, and, **before** taking this core, release your app with casts wherever its SQL compares `scope_id` or `seat_scope_id` with a bigint — on a fresh install core 0043 runs before your migrations (§9a; open-ketoan has seven spots listed there).

13. <!-- [2027-01-02 08:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-432 (owner approved (a) 2027-01-02) --> Collections with `access` (console-created ones included): people who work from their sign-in role alone, with no assignment, are now refused on row actions as on the list; opt in with `definePrimarySeatPolicy(() => 'tenant')` if your tenants work without assignments (§9b).

## Breaking: what can stop working

### 1. Placeholder secrets are refused in production (#1274)

With `NODE_ENV=production`, the server, `migrate` and every other entry point refuse to start while `JWT_SECRET`, `APP_RUNTIME_PASSWORD`,
`BIZCITY_SECRETS_KEY`, or the password inside `DATABASE_URL` / `CONTROL_DATABASE_URL` still starts with `replace-with` (the
`.env.example` placeholders, including the template's `POSTGRES_PASSWORD`). The error is `UAR_CONFIG_MISSING` and names the variables,
never the values. Other environments print one warning line. The container image sets `NODE_ENV=production`, so this covers setup and app.

**What to do:** set real random values. Nothing to do if you already did.

### 2. Writes are held while a migration is pending (#1279, #1287)

A server started with a migration not applied answers every write with 503 `NOT_READY`, `reason: UAR_SCHEMA_PENDING`. Reads and health
still answer; readiness is 503 with the same reason; `status().notReady` names it; the templates print `NOT READY UAR_SCHEMA_PENDING`
instead of `READY`. Start still never migrates. The next readiness after `migrate` lifts the hold.

These POST routes still go through, each with its own checks: `/api/v1/auth/login`, `refresh`, `logout`, `change-password`,
`/api/v1/signin/next`, `/api/v1/signin/end`, `/api/v1/migrations/draft`, `/api/v1/migrations/apply`.

**What to do:** run `migrate` (`node ops.mjs migrate`, `npm run setup`, or `bizcity migrate apply`) before starting the new version. A
deploy that started the server first and migrated later now refuses writes in between.

### 3. Migrations that drop data need a review marker (#1178, #1182)

Before applying the first file, `runMigrations` and `runModuleMigrations` check every file of the run. `DROP TABLE`, `DROP SCHEMA`,
`DROP DATABASE`, `TRUNCATE` or `ALTER TABLE … DROP [COLUMN]` without a line `-- bizcity:destructive-reviewed <reason>` (reason of at least
10 characters) in the same file stops the run with `MIGRATION_DESTRUCTIVE_UNREVIEWED`, naming file, line and statement; no file of the run
is applied. There is no flag or variable that skips it. Files already applied are not checked again. Dropping policies, triggers, indexes,
constraints, defaults, or a temporary table created in the same file is not counted. `bizcity migrate plan` lists what would be refused;
`migrate apply --dry-run` now exits 1 when the real apply would.

**What to do:** run `bizcity migrate plan` against your pending files and add the marker where the drop is intended.

### 2b. Multi-site: `site migrate` runs every site until the app passes `extraPending` (L-381)

<!-- [2026-12-31 09:42 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 (module case) -->
> **Breaking for every multi-site app that passes `migrateExtras` / `extra`.** Until you add the probe, **each** `site migrate` run takes **every** site through backup, the upgrading window (503 `SITE_UPGRADING` for the drain time) and your `extra` step, even when nothing is pending.

- **Why.** `migrateSites` used to call a site up to date when its newest applied core file had the newest file's name. A module migration your app added (core unchanged) never ran on any site, and a core file numbered below the newest one was skipped too, without a word.
- **Now.** Each site's own database is asked what is pending. For core files that needs nothing from you. For module files, core cannot see inside `extra`, so without a probe it treats them as unknown: the site result carries `reason: 'MODULE_PENDING_UNKNOWN'` and the report has `notes: [{ code: 'MODULE_PENDING_UNKNOWN', hint }]` (the CLI prints it).
- **What to do.** Pass the probe next to the step: `runSiteCli(argv, { migrateExtras, migratePending })`, or `migrateSites({ extra, extraPending })`. `migratePending(url)` returns the module files still pending on that database; build it from `pendingModuleMigrations(key, dir, { connectionString: url })` (read-only, same names and order as `runModuleMigrations`) for each module your `extra` runs.
- **Also.** Number a new migration above the newest file of its folder on main; the gate (`kiem-so-migration`) refuses a lower number.
- Test: `packages/platform/test/l381-site-late-migration.test.mjs`.

### 3a. A module migration may not switch role (L-344)

<!-- [2026-12-31 07:52 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — module migration role switch refused (owner 2026-12-31) -->
`runModuleMigrations` applies a module's files as `mod_<key>_owner`. Before applying the first pending file it now refuses the run with
`MODULE_MIGRATION_ROLE_SWITCH` when a pending file of the module has `SET [LOCAL|SESSION] ROLE`, `RESET ROLE`, `SET | RESET SESSION AUTHORIZATION`,
or `set_config('role' | 'session_authorization', …)`, naming file, line and statement; no file of the run is applied. Such a statement took the
session back to the installer's role (the database owner) and out of the module's permission bounds. Statements inside `DO` blocks and
function bodies count, and so do the string literals after `EXECUTE`; comments, string literals and a column named `role`
(`UPDATE … SET role = …`) do not. There is no marker, flag or variable that skips it. Core and app migrations (`runMigrations`) are not affected.
`kiem:truoc-merge` runs the same check over the repo's module, example and template migrations (`tools/kiem-module-doi-vai.mjs`).

**What to do:** nothing for the modules known today. A check of open-backend, open-ketoan, open-kiot and open-cake `origin/main` found no such
statement in a migration (only comments, and `UPDATE users SET role = …` in an app migration, which is not a role switch). A module that needs
rights outside its schema moves that step to a core or app migration.

### 4. A tenant deny now applies to every session, administrators and SSO included (#1209)

Before, an SSO session ignored the tenant's denies and an admin role was exempt from all of them.

**What to do before upgrading:** list administrators under a tenant-wide deny; they lose the denied permissions at the next request. The
query is in the CHANGELOG entry (`a tenant deny now applies to every session`). Recovery: a deny never removes `users:write` from an admin
role holder, so an administrator can still remove the deny with `core.roles.update` (audited, with a password check for high-risk
permissions).

### 5. Approval limits are enforced; `creator: 'branch'` is refused (#1206)

An `amountMax` on an assignment applied only when the permission declared `operation: 'approve'`. Now an undeclared operation is read as
`approve` when the action part of the key contains `approve` or `duyet` (not when it starts with `view`, `read`, `list` or `xem`); a declared
`operation` always wins. A rule condition `creator: 'branch'` is refused instead of meaning "everyone" (no stored rule uses it today).

**What to do:** only assignments with `amount_max` set are affected. Commands that call `requireDocument` for such a permission must pass
the document's `amount`, or the capped person is refused.

### 6. A permission a module adds is no longer granted by the upgrade (#1214, core migration 0040)

In tenants that already exist, a new module permission stays with administrator roles until one of them releases it
(`GET /api/v1/roles/new-permissions`, `POST /api/v1/roles/new-permissions/release`, or an explicit Allow in a tenant role). Permissions of
modules installed before this version, and tenants created later, keep the defaults. `installModules` reports them in `newPermissions`.
Rolling back 0040 stops while such a permission is held.

**What to do:** after installing a module that adds permissions, release them per tenant.

### 7. Adding a high-risk permission to a role needs a fresh password (#1163)

`core.roles.update` refuses with `FORBIDDEN` · `AUTH_STEP_UP_REQUIRED` when the change grants a high-risk permission (or removes a deny that
blocked one), unless the session re-entered its password in the last 10 minutes (`POST /api/v1/auth/step-up`). The input is unchanged.

**What to do:** clients that edit roles must handle the step-up answer, as they already do for `core.roles.assign`.

### 8. Refresh tokens: a short grace period (#1098)

For 30 s a just-replaced refresh token can still be exchanged, but only for one short access token, with no new refresh token. Two tabs
refreshing together no longer sign the user out. `core.auth.logout` and `core.users.sessions.revoke` with a `sessionId` now end the whole
login. No migration.

**What to do:** a client using `refreshTransport: 'body'` must drop its stored refresh token when a refresh answer has no `refreshToken`.
`createClient` of `@bizcity/web-shell` already does.

### 9. Smaller behaviour changes

| Change | PR | What to do |
|---|---|---|
| `count=exact` on a generated list counts at most 100 000 rows within 2 s; above that `meta.totalCapped: true`, on timeout the estimate (`meta.totalExact` says which). New `count=estimate`. Default is still no count. | #1104 | read `meta.totalExact` if you show totals |
| "Run now" (`core.jobs.run`) on a schedule not registered in the process refuses with `NOT_READY` / `JOB_NOT_REGISTERED` instead of answering 200. | #1234 | register the schedule (`registerJobs`) |
| `createServer({ auth: true })` registers `core.auth-cleanup` itself; calling `registerJobs(AUTH_JOBS)` too is harmless. | #1239 | nothing |
| <!-- [2026-12-31 03:04 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 --> A write on a full database disk (SQLSTATE 53100) answers 503 `NOT_READY` `DB_DISK_FULL` with a remedy instead of 500 `INTERNAL_ERROR`. | #1309 | free or grow the PostgreSQL disk; a client may retry (`NOT_READY` is retryable) |
| After `instance restore` and before `migrate apply`, requests answer 503 `NOT_READY` `RUNTIME_ROLE_NO_GRANTS` instead of 422 `POSTING_FAILED`. | #1142 | run `bizcity migrate apply` with `APP_RUNTIME_ROLE` |
| A placed deny (branch / warehouse / unit) now also counts for a tenant-wide holder, behind the tenant setting `bizcity.authz.placed_deny`, **default `shadow`** (answer unchanged, differences counted). | #1202 | review `GET /api/v1/system/authz-shadow`, then set `on` |
| <!-- [2026-12-31 03:57 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES L-318 placement --> The lock digest leaves out an installed module that the app imports but does not pass to `createServer` (L-318). Only that case changes `bizcity.lock.json`, once; production then refuses to start with `UAR_LOCK_DRIFT` until the lock is rebuilt. Every other single-server app keeps a byte-identical digest. | #1322 | rebuild the lock once from reviewed sources and commit it (Security fixes, L-318) |
| <!-- [2026-12-31 04:23 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 --> The runtime pool has time limits, each set in env (0 = off): `DB_CONNECT_TIMEOUT_MS` **5000** (connect a new connection or wait for a free one, plus the per-checkout RLS reset), `DB_STATEMENT_TIMEOUT_MS` **60000** (PostgreSQL `statement_timeout` on every runtime connection), `DB_QUERY_TIMEOUT_MS` **0** (client-side cap per query, opt-in), `DB_READY_TIMEOUT_MS` **5000** (readiness). Past a limit, a request answers 503 `NOT_READY` `DB_TIMEOUT`, and so does a statement cancelled by `statement_timeout` (57014, was 500). Before, a database that stopped answering made requests and `/system/health/ready` wait forever (L-324). A subscriber or job with `timeoutMs` keeps its own limit (up to 15 min). | #1327 | a handler that runs SQL longer than 60 s: set `timeoutMs` on it, or raise `DB_STATEMENT_TIMEOUT_MS`; under heavy load with a small pool, raise `DB_CONNECT_TIMEOUT_MS` |
| <!-- [2026-12-31 04:59 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 --> `server.status().state` and readiness `data.state` now follow each readiness check, READY ⇄ DEGRADED as the contract says. Before, they kept the result of the check made at start: an app started during a database outage reported DEGRADED for life, and one that lost its database later reported READY (L-329). | #1334 | if you alert on DEGRADED, expect it to clear on its own |
| <!-- [2026-12-31 02:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 --> The server checks its own readiness in the background every `READY_TICK_MS` (default **30000** ms, `0` = off), so `server.status().state` follows the database (READY ⇄ DEGRADED) even when nothing polls `/system/health/ready`. Each tick runs the same bounded check (up to `DB_READY_TIMEOUT_MS`) and the app's `readinessChecks`; ticks never overlap and stop on `close()` (L-345). | this PR | an app with expensive `readinessChecks` or many idle instances: raise `READY_TICK_MS`, or set `0` to keep the old behaviour |
| <!-- [2026-12-31 06:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 --> When PostgreSQL has no free connection slot (SQLSTATE 53300 `too_many_connections`), a request answers 503 `NOT_READY` with reason `DB_TOO_MANY_CONNECTIONS` and a remedy instead of 500 `INTERNAL_ERROR` (L-380). Readiness answers 503 `database: fail` as before. | this PR | a client or monitor that treated 500 as "database full of connections": read 503 `DB_TOO_MANY_CONNECTIONS`; a retry is safe |
| <!-- [2026-12-31 08:08 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 --> Sign-in, token, forgot-password and register throttles, the failure counters and locks of sign-in and step-up, and the revoke of a reused refresh family run on a small per-site side pool (`sideDb`, 2 connections, same login, wait bounded by `DB_CONNECT_TIMEOUT_MS` or 5 s when it is 0) instead of a second connection of the runtime pool. About as many sign-ins at once as the pool has connections no longer starve it on a healthy database (L-382). A pool wait past the limit now always answers 503 `DB_TIMEOUT`, never a bare 500 (L-383). | this PR | <!-- [2026-12-31 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — connection budget --> each instance opens up to 2 more PostgreSQL connections per site; count them in `max_connections`. Budget per instance: runtime pool 10 + side 2 + system 2 (system only when the runtime login is not a member of the system role, H1) = 14. Per site in multi-site mode: `SITE_POOL_MAX` 4 + side 2 + system 2, so the worst case is sites × 8 + 14 (plus the control pool, 4). Side connections close after 10 s idle (`application_name` `bizcity-side`), so a quiet site holds 0 of them. No free side connection ⇒ sign-in answers 503 `DB_TIMEOUT` (retry) and is never let through uncounted |
| Stored rule conditions are read: an invalid one makes that allow rule grant nothing (a deny still denies), with a warning. Today only `{}` can be stored. | #1134 | nothing |


### 9b. A collection with `access`: row actions follow the list's seat rule (L-432, breaking)

<!-- [2027-01-02 08:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-432 (owner approved (a) 2027-01-02) -->

- **What changes.** On a collection that declares `access`, get, activities, note, update and archive of a stored row now also run the
  list's seat filter. A person whose rights come only from the sign-in role of a non-administrator, with no assignment, got an empty list
  but could open every row; now the row actions refuse too (`FORBIDDEN`, reason `OUT_OF_SCOPE`), and nothing is written.
- **Who is affected.** Apps with collections that declare `access`, **including every collection created from a draft in the migration
  console** (it always writes an `access` block), and people who work from their sign-in role alone. Administrators, people with a
  role assignment (tenant-wide or at a place) and API keys are not affected. open-ketoan, open-kiot and open-cake declare no such
  collection at the time of writing.
- **Opt in** if your tenants work without assignments, once at start-up (for example next to `registerRoles`):
  `import { definePrimarySeatPolicy } from '@bizcity/server'; definePrimarySeatPolicy(() => 'tenant');` — ADR-0024 amendment 6.
  The tarball template does this in `roles.mjs`.
- **The console reminds you.** <!-- [2027-01-02 09:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 console-notes --> While the app keeps the default policy, the
  migration console's plan and draft show one note about it, and the generated `<table>.collection.mjs` carries it under its header.
  Nothing changes in what people can see; the note goes away once the app calls `definePrimarySeatPolicy`.

### 9a. Role scope ids and seat scope ids are text; a collection with `access` takes rights held at a place (core migration 0043, OB-L4 ORG-UNITS)

<!-- [2026-12-31 07:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — renumbered 0041 ⇒ 0043 -->
> **Number:** this file was drafted as 0041 and lands as **0043**, after H1's 0042, because a database built from main already has 0042. In multi-site mode, a file numbered below the newest applied one would be skipped without a word (L-381). Proof: `packages/platform/test/ob-l4-0043-after-0042.test.mjs` (`migrate apply` and `migrateSites` both apply exactly 0043 to a main database).

<!-- [2026-12-31 04:22 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS -->
Owner decision 2026-12-31 (org units for role scopes, (a1) and (b)).

- **Column type.** `user_role_assignments.scope_id` and `entity_tasks.seat_scope_id` change from `bigint` to `text`, so a role or a seat can
  be given for an org unit of the catalog tree, whose ids are ULIDs. Existing values come out as the same digits (`5` stays `'5'`). A new
  check allows only `^[A-Za-z0-9_-]{1,64}$` (or NULL for a tenant-wide assignment). The unique index of open assignments is rebuilt with
  `COALESCE(scope_id, '')`; the guard that refuses changing `scope_id` keeps working.
- **Lock and time.** `ALTER COLUMN … TYPE` rewrites both tables under an `ACCESS EXCLUSIVE` lock: reads and writes of role assignments and
  tasks wait until it finishes. On a large table, run `migrate` in a maintenance window.
- **⚠ YOUR OWN SQL BREAKS — FIX IT BEFORE YOU TAKE A CORE WITH 0043.** <!-- [2026-12-31 05:06 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — mục phá vỡ nói rõ chỗ app phải sửa trước khi nâng lõi -->
  Any SQL that compares `user_role_assignments.scope_id` or `entity_tasks.seat_scope_id` with a bigint column or a `::bigint` parameter
  fails after 0043 with `operator does not exist: bigint = text` (or `text = bigint`). Postgres does not cast between them on its own.
  **On a fresh install, core 0043 runs before every app migration**, so an app migration or trigger written against the bigint column
  fails the install itself, not only a later request. Add the casts in the app first, release it, then take the new core.

  The cast to use:

  | Where | Before | After |
  |---|---|---|
  | join to a bigint id column | `b.id = a.scope_id` | `b.id::text = a.scope_id` |
  | list of ids | `a.scope_id = ANY(${ids}::bigint[])` | `a.scope_id = ANY(${ids}::text[])` (pass the ids as strings) |
  | one id parameter | `scope_id IS NOT DISTINCT FROM ${id}::bigint` | `scope_id IS NOT DISTINCT FROM ${id}::text` |
  | trigger on a bigint row id | `a.scope_id = OLD.id` | `a.scope_id = OLD.id::text` |
  | write a bigint id | `SET scope_id = b.id` | `SET scope_id = b.id::text` |

  Cast the **bigint side to text**, never `scope_id::bigint`: that fails on the first ULID id of the unit tree. Use `scope_id::bigint`
  only in a query that already filters to a scope type whose ids are known to be numbers, and say so in a comment.

  **open-ketoan** (checked on its `origin/main` at c854ec70e) has these spots, each needing the cast above:

  - `apps/api/src/modules/access/quyen-chi-nhanh.ts:762-763`: `b.id = a.scope_id`, `w.id = a.scope_id`.
  - `apps/api/src/modules/co-cau/anh-huong-doi-cap.ts:94-108`: `n.id = a.scope_id`, `a.scope_id = ANY(${nut}::bigint[])`,
    `b.id = t.seat_scope_id`, `t.seat_scope_id = ANY(${ids}::bigint[])`.
  - `apps/api/src/modules/access/role-assignment.service.ts:131`: `scope_id IS NOT DISTINCT FROM ${scopeId}::bigint`.
  - Migration `db/migrations/0150_pham_vi_so_do_to_chuc.sql:36` and `0174_bo_cay_cu.sql:158`: triggers with `a.scope_id = OLD.id`.
  - Migration `db/migrations/0174_bo_cay_cu.sql:140`: `SET scope_id = b.id … b.org_mirror_id = a.scope_id`. On a fresh install this runs
    after core 0043 and fails; an already-applied 0174 is not run again, but its triggers are (they fire on every delete of a unit).

  Search your app with `rg -n "scope_id|seat_scope_id"` and check every hit that is not already `::text` (L-347).
- **Going back.** The down file converts back to `bigint` and refuses, naming the counts, while any id is not a number (an org-unit ULID).
- **Ids accepted.** `POST /api/v1/users/:id/roles` `scope.id`, the role history filter `scopeId`, a task's seat `scope.id` and a duty hand-over
  `to` accept the same text shape instead of digits only.
- **Collections with `access`.** Their list, get, activities, note, create, update and archive are now seat `'optional'` actions: a person whose
  right comes only from a role given for a branch, warehouse or org unit can call them, and the row check (`requireDocument` per row,
  `collectionWhere` for the list) limits them to their places. Before, the gate asked for the right over the whole tenant, so such a person was
  refused everything (L-346). A person with no seat that carries the right gets 403 with the seat-gate message (`WS-NO-SEAT` /
  `WS-NOT-ALLOWED`) instead of the "missing permission" sentence. Export and import keep the tenant-wide gate.

**What to do:** schedule the migration; search your SQL for `scope_id` and `seat_scope_id`; nothing to do for collections.

## Not breaking, but you probably want to act

### 10. Separate migrate and runtime logins (#1269, #1274)

The server can now log in as the non-privileged runtime role instead of switching down with `DB_SET_ROLE`, so readiness reports
`"role":"pass"` instead of `DEGRADED` / `warn`. `migrate` with `APP_RUNTIME_PASSWORD` (24–128 letters or digits) gives `APP_RUNTIME_ROLE`
a login (sent as a SCRAM verifier; migrating with a new password rotates it). Apps without it keep `DB_SET_ROLE` and the warning, and still start.

**What to do:** add `APP_RUNTIME_PASSWORD` to `.env`, run `migrate`, then run the server with `DATABASE_URL` = that role and password, and
keep `DB_SET_ROLE` = the runtime role (SET ROLE to itself: no change). `bizcity init` does this for new apps (`.env.run`).
<!-- [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER (OB-L3 J01, regression from #1269) -->
An exported `DATABASE_URL` wins over `.env.run` (`--env-file` never overrides the environment): unset it before starting. If you don't, the
server logs in as the owner; `DB_SET_ROLE` in `.env.run` still runs requests as the runtime role (`READY DEGRADED`, `role` warn).
Without `DB_SET_ROLE` (what `init` wrote on main between #1269 and this fix; no release shipped it), it gives readiness `role` fail and 503 in production. The quick start
now passes `DATABASE_URL` on the `init` line only and runs `unset DATABASE_URL` before step 5. In the container template, uncomment the line in `.env.example`
and run `docker compose up -d`.

### 11. API key routes are mounted by default (#1257) and the template has a `hello:write` scope (#1290)

`createServer({ auth: true })` now mounts `GET` / `POST /api/v1/api-keys` and `DELETE /api/v1/api-keys/:id` (`users:write`; closed to keys,
MCP and AI). `apiKeys: false` leaves them out; an app that mounts its own copy keeps it. `@bizcity/server` exports `registerApiScopes`; the
tarball template registers `hello:write` (`documents:read` + `documents:write`) in `roles.mjs` and documents the flow in its README. Guide:
[docs/guides/API-KEYS.md](guides/API-KEYS.md).

**What to do:** if your app must not offer API keys, pass `apiKeys: false`. To use keys, register scopes for your collections.

### 12. Tarball template: `npm run setup` and `npm start` (#1215)

`npm run setup` runs migrate → install → bootstrap; `npm start` runs the server with `.env` + `.env.run`. Both load those files with
`--env-file-if-exists`, so exported variables still win. The container path (`node main.mjs`, compose env) is unchanged.

**What to do:** nothing; an app created from the template can use the two scripts.

### 13. Console migration routes (#1252)

The console's migration actions answer at `/api/v1/migrations/plan | draft | apply` (built once per process, bound per server). They were
added after 0.9.18 (#1244), so no 0.9.18 app called an older path. They exist only with `console` on, for `devtools:*` holders, and write
only in the `dev` profile.

**What to do:** nothing.

### 14. Back up and restore: install the PostgreSQL client tools first (OB-L2 BACKUP-GUIDE)

<!-- [2026-12-31 01:49 AM Johnny Chu - Chu Hoàng Anh] OB-L2 BACKUP-GUIDE — backup prerequisite + compose known gap (OB-L3 J08) -->
`bizcity instance backup | verify | restore` run `pg_dump` / `pg_restore` from PATH. The `node:24` Debian image and most app hosts do not
have them, and the command then fails with `UAR_STATE pg_dump failed (exit -1)` (`spawn pg_dump ENOENT`). The tarball template README now
has a **Back up and restore** section: the exact install commands for the client tools of the server's major version, then backup, check,
verify and restore, copy-tested in a clean `node:24` bookworm container (`packages/server/test/backup-guide.test.mjs`).

**Compose: the `backup` service (OB-L2 COMPOSE-BACKUP).**
<!-- [2026-12-31 07:18 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP — the compose known gap is closed by a backup service (backup option B) -->
The template now has a `backup` service in the `backup` profile, built from a new Dockerfile stage `backup` (the CLI plus the PostgreSQL
client tools of the compose server's major, `ARG PG_MAJOR`). `docker compose run --rm backup instance backup | check | verify` gives the
full flow (manifest, sha256 check, restore + reconciliation) with no tools on the host; backups live in the named volume `backups`. The raw
`pg_dump` stopgap is gone. The README blocks are run as written against a real compose stack by `packages/server/test/backup-guide.test.mjs`.

**What to do:** on a host, install the client tools where backups run. Apps made from an older template that run in compose: copy the
`backup` stage of `Dockerfile`, the `backup` service and `backups` volume of `compose.yaml`, and add `backups/` to `.gitignore` and
`.dockerignore`. Keep `PG_MAJOR` equal to the major of the `db` image.

### 15. User administration and roles are mounted with sign-in (#1293); console Users and Roles screens (#1298, #1300)

<!-- [2026-12-31 03:03 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES — users/roles section from #1293, #1298, #1300 (OB-L0 2026-12-31) -->
On 0.9.18 an app with `auth: true` had no way to add a user or give one a role: `POST /api/v1/users` and `GET /api/v1/roles` answered 404.
`createServer({ auth: true })` now mounts the core's user administration and role actions by default:

| What | Route | Permission |
|---|---|---|
| List / read users | `GET /api/v1/users`, `GET /api/v1/users/:id` | `users:read` |
| Add a user (temporary password, shown once, changed at first sign-in) | `POST /api/v1/users` | `users:write` + your password again |
| Edit, lock, unlock, reset password, end sessions | `PATCH /api/v1/users/:id`, `POST /api/v1/users/:id/…` | `users:write`; lock and reset also ask for your password again |
| Roles, rules, matrix, history | `/api/v1/roles…` | `users:write` |
| Give a role for a scope | `POST /api/v1/users/:id/roles` | `users:write` (+ your password for a high-risk role, §7) |

"Your password again" means the call answers `AUTH_STEP_UP_REQUIRED` until the caller confirms with `core.auth.step-up`. API keys, MCP and AI
cannot call any of these actions. They appear in the OpenAPI document of a server with sign-in on.

With `console: true` (#1100), the console now has a **Users** screen (#1298: list, one person, add with a temporary password, lock and unlock,
reset) and a **Roles** screen (#1300: roles, permission matrix, rule edits with a reason). Both run on these actions with the signed-in admin's
token, show in the menu only for `users:write`, and open a password sheet when the core asks for step-up. Before, the console showed
"Not on this instance" for Users.

Not yet: a role scoped to a branch, warehouse or org unit grants rights only where the app can say what that id covers (the `masterdata` port).
No provider ships yet, so such a grant is stored and listed but grants nothing (fail closed), and the console offers whole-tenant roles only.

**What to do:**
- Check who holds `users:read` / `users:write` in your roles: those users can now see and manage users from the API and the console.
- An app that manages users itself passes `userAdmin: false`. An app action with the same id as a core one is kept instead of the core's.
- Guide: [docs/guides/USERS-ROLES.md](guides/USERS-ROLES.md).

### 16. OpenAPI and MCP describe collection fields and list rows with their JSON type (OB07-R2b)

<!-- [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB07-R2b -->
Before, a `defineEntity` collection published every field of its get / create / update / archive output as "any value", and a generated list
action published its rows as an open record. Now:

- **Entity output.** Each field has its JSON type: text, code, ref and date ⇒ `string`; number and money ⇒ `number`; bool ⇒ `boolean`;
  enum ⇒ `string` with its values. A field is `null`-able when it is optional without a default, and a sensitive number, money or bool field
  is `null`-able too (masking turns it into `null`). A sensitive enum is a plain `string` (the mask is not one of the values).
- **List rows.** `data` items are an object with `id` (`string`) and every listed column with its type; derived keys such as
  `<ref>__display` stay open. Columns of a hand-written `defineListAction` are `null`-able unless the column says `nullable: false` (new
  optional `ListColumn` field).
- **Same shapes in MCP** `outputSchema` (it is built from the same output schema).
- **No behaviour change.** Responses are the same; the types are documentation (`z.unknown().meta(…)`), so the runtime and the test-time
  output check accept what they accepted before.

**What to do:** nothing for most hosts. A client that validates responses against the document strictly will now check these types: if your
database holds `NULL` in a column the collection declares required or with a default (for example rows written by hand-written SQL),
such a client will reject the row; fix the data or declare the field optional. Re-run `bizcity client types` to get typed rows
(`createClient<Actions>()`).

### 17. Migration drafts: quoted keyword fields and index names over 63 bytes (#1355, L-337 · L-338)

<!-- [2026-12-31 06:42 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 L-338 -->
`bizcity migrate draft` changed in two places. Neither changes a migration that has already run.

- **Keyword field names are quoted (L-337).** A field named `order`, `user`, `group`, `check`, `limit` (any Postgres keyword that is
  not "unreserved") is now written in double quotes. Before, the draft for such a field failed with a syntax error, so nothing of it ran.
- **Long index names (L-338).** Postgres keeps only the first 63 bytes of a name. An index name `<table>_<field>_key` / `_idx` of
  63 bytes or fewer is unchanged, byte for byte. A longer one is now written as a prefix, 8 hex characters of a sha256 of
  `<table>_<field>`, and the suffix, so it fits, stays the same on every run and differs per field. Before, two fields with the same
  long prefix were cut to the same name and `CREATE UNIQUE INDEX IF NOT EXISTS` silently skipped the second one: that field had no
  unique index.

**How to tell whether an old draft ran under a truncated name:** run `bizcity migrate draft` again. For each such index the draft writes
the `CREATE INDEX` under the new name and a note: `index <old name> was created under a name Postgres truncated (draft before L-338)`.
Check which column the old index covers: `SELECT indexdef FROM pg_indexes WHERE indexname = '<old name>'`. Keep the new one; when the
old one covers the same column, drop it in a reviewed migration (`DROP INDEX <old name>`). When two fields share the old name, only one of
them had an index; the new draft creates both.

### 18. List links: a backslash right before a comma in `in` / `nin` values (L-339)

<!-- [2026-12-31 07:22 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-339 -->
A list filter `f.<column>.in=…` / `.nin=…` separates values with `,` and writes a comma inside a value as `\,`. A value ending in a
backslash, followed by another value, did not survive the trip: `['a\\', 'b']` came back as `['a,b']`. Exports re-read the saved query this
way, so an export could filter differently from the screen.

The rule now applies to a run of backslashes **directly before a comma** only: an odd run of *n* is (n−1)/2 backslashes and a comma inside the
value, an even run of *n* is n/2 backslashes and a separator. `formatListQuery` writes values that way, and every value round-trips.

**Old links:** a link made before this change parses exactly as before unless a list value had a backslash directly before a comma (a value
such as `a\,b` with a literal backslash-comma, or a value ending in a backslash). Those were the values the old format could not carry or
carried ambiguously. Backslashes anywhere else (for example `C:\x\y`) mean what they meant. Nothing to do unless you stored such links;
re-save them from the screen.

### 19. web-shell keeps the last API errors of the tab; `CallError.traceId` (S006-I6-MTC)

<!-- [2026-12-31 08:39 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B1 -->
`createHttpCall` (and `createApiClient`, which uses it) now records every error response in `khoMaTraCuu` of `@bizcity/web-shell/ma-tra-cuu-model`: the last 5 errors of the tab, codes only (no server message, no request body), in memory. The Bàn soi error badge reads it. `CallError` gains an optional `traceId` (the error envelope always had it; the client dropped it), so a caught error can open its trace. Nothing to change in an app. An app that keeps its own recent-error store (open-ketoan `lib/maTraCuu.ts`) can switch to the core one after the release that ships the badge.

### 20. Apps that load modules in `extend`: installed modules stay on (L-393)

<!-- [2027-01-01 02:48 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 extend-modules-off -->
Since L-318 / L-323 a server treated a module installed in `module_registry` that it did not load itself as off: its screens, menu and entities were hidden and its actions answered 403 `MODULE_DISABLED`. An app that loads its own modules inside `createServer({ extend })` (open-ketoan's phân hệ) was hit on every request. A server with `extend` no longer does that, as in 0.9.18. Still off: a module you passed in `modules` that could not load (not installed, hash mismatch), and a module only another `createServer` in the same process loaded. Nothing to change in an app. A server without `extend` keeps the L-318 rule: an installed module whose code you import but do not pass to `createServer` is off.

<!-- [2027-01-01 02:54 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 — khoảng hở còn lại (OB-L0) -->
**Remaining gap.** With `extend`, a module that is installed but that your app does not load is no longer reported off: if its code is imported, its screens and entities may still show, and its actions are not refused as `MODULE_DISABLED`. If you use `extend`, load every installed module or uninstall it (`bizcity module uninstall <key>`). Open follow-up: `extend` apps tell the core which modules they loaded, so the core can switch the rest off again.

### 21. Sync pull no longer waits on transactions of other databases on the same server (L-390)

<!-- [2026-12-31 10:16 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-390 -->
The pull feed (`/api/v1/sync/:axis`, `pullAxis`) sends only change-log rows that can no longer be overtaken. It used to decide that with the
snapshot xmin, which PostgreSQL computes over the **whole server**: an open transaction in any other database (another site of a multi-site
install, a migration, a forgotten `psql` session) held every site's feed, and the change-log clean-up, until it ended. Nothing was lost; sync
just stood still.

The feed now uses a floor per database (`SETTLED_FLOOR_SQL` in `core/sync/pull.ts`): the oldest transaction still running in the
statement's snapshot, ignoring transactions that a session of another database holds. A transaction of this database still holds the feed,
exactly as before, so no row can be skipped.

**Nothing to change.** The floor reads `pg_locks`, `pg_stat_activity.datname` and `pg_prepared_xacts`, which every role can read in
a default PostgreSQL. If your server hides them (custom `REVOKE` on those views), the other databases' transactions are not recognised and the
feed simply waits for them, as it did before this change.

### 22. Bàn soi error badge replaces the floating lookup-code tray (S006-I6-MTC)

<!-- [2026-12-31 09:56 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC PR B -->
Nothing to change if the app renders `OpenSilkFooter`: the badge and the tray come with it. An app that drew its own floating lookup-code tray (open-ketoan `MaTraCuu.tsx`) shows two of them until it removes its own; open-ketoan does that after the release (S006-I6-MTC B7). To add a row action such as "Bàn điều tra" (shown only to people with `devtools:read`), call once at start-up:

```js
import { datHanhDongMaTraCuu } from '@bizcity/web-shell/error-badge';
datHanhDongMaTraCuu([{ label: 'Bàn điều tra', onClick: (e) => openInvestigation(e.requestId), when: (e) => e.status >= 500 }]);
```

<!-- [2026-12-31 10:11 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 -->
Actions are keyed by `label`: calling it again with the same label replaces that action (no duplicate button). The call returns a function that removes the actions it added, unless a later call replaced them; `datHanhDongMaTraCuu(undefined)` removes all.

## Security fixes

<!-- [2026-12-31 02:51 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-315 registry-per-server -->
- **MCP is scoped to the server that mounted the action (L-315).** In a process that runs two `createServer` instances, one server's `/mcp` could list and run MCP tools that only the other server mounted. Each server now lists and runs only the actions it mounted itself.
  - If you call `mountMcpRoutes(app)` on a Fastify app where nothing was mounted with `mountActions`, `/mcp` now offers no tool and logs `MCP_NO_MOUNTED_ACTIONS`. Mount your actions with `mountActions(app, …)` first; `createServer` already does this.
  - A host with one server per process sees no change.
  <!-- [2026-12-31 03:10 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES — completed from #1307 and its CHANGELOG line (OB-L0 2026-12-31) -->
  - **What was exposed (#1307, e42c50ee).** The action registry (`registerActions` / `listActions`) is shared by the whole process. HTTP
    routes were never affected: they belong to each Fastify app. MCP (`tools/list`, `tools/call`, `/api/v1/mcp/approve`) on server B listed
    and ran every `mcp: true` action mounted by any server in the process, including modules B never loaded. The action's own permission
    check and the write confirmation still applied, and both servers used the one process database: a scope bypass, not a tenant-data leak.
    B's OpenAPI also documented A's routes (documentation only).
  - **Now.** `mountActions(app, defs)` records the actions on the app (child contexts inherit them). MCP reads only that list and fails
    closed; OpenAPI reads it too, falling back to the process list on an app with nothing recorded, because it only documents. New exports:
    `mountedActions(app)` (the recorded actions, or `undefined`) and `actionsOf(app)` (the recorded actions, else the process list).
  <!-- [2026-12-31 03:35 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES L-316 -->
  - **Debt left by #1307, closed by L-316 (#1317, 84fe0cf3).** `callAction`, the registry index and `registrySnapshot().digest` (the
    module lock) read the process-wide registry until #1317; see the next entry. On a release that has #1307 but not #1317, do not rely on
    them to tell two servers of one process apart; one server per process avoids it.
  <!-- [2026-12-31 03:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server -->
- **The rest of the per-server scope (L-316, #1317, 84fe0cf3).**
  - Inside a request (an HTTP route of `mountActions`, or an MCP tool), `callAction(id)` only reaches actions mounted on the serving server. A
    call to an action that only another `createServer` mounted answers `NOT_FOUND`. Outside a request (jobs, CLI, boot) it behaves as before.
  - `core.meta.registry` lists the serving server's actions, and `createServer` computes the lock digest (`server.status().registry`) and the
    registry findings over the actions mounted on its own app.
  - The per-app record is now kept per HTTP server, so actions mounted inside a child plugin context (for example in `extend`) belong to the
    server: MCP lists them and the digest covers them. Before, they were recorded only on the child context.
  - `/system/capabilities` was listed as debt by mistake: the core has no such route.
  - New exports: `servingActions()` (the serving server's actions inside a request, else `undefined`) and `runWithActions(defs, fn)`.
    The type `RegistryScope` is exported too. `registrySnapshot`, `describeRegistry` and `checkRegistry` take an optional `actions` list.
  - **What to do:** nothing for one server per process: every action is mounted on that server, so the digest is unchanged and an existing
    `bizcity.lock.json` does not drift. The digest's non-action entries (entities, screens, permissions, roles, hooks, jobs, ports) are scoped
    to the server by L-318, below. <!-- [2026-12-31 03:52 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318: no longer open -->
  - Tests: `packages/platform/test/l315-registry-per-server.test.mjs` (MCP) and `packages/platform/test/l316-registry-per-server.test.mjs`
    (`callAction`, registry index, child-context mount), three Fastify apps in one process, Postgres as `oc_app`.

<!-- [2026-12-31 03:29 AM Johnny Chu - Chu Hoàng Anh] OB-L3 POOL-STATE-RESET (H0, L-319) -->
- **Every pool checkout writes the RLS state from scratch (L-319).**
  - *What was exposed:* the checkout of `db` never reset `bizcity.tenant_scope`, and it re-set `bizcity.tenant_id` only when its cached key changed. A session-level `set_config(…, false)` left on a pooled connection therefore survived into the next request on that connection. That request could belong to another tenant, so it would see every tenant (`tenant_scope = 'all'`) or the wrong one. Reaching it needs SQL run on the runtime connection: an injection or a module's own SQL. No core code path did it.
  - *Now:* one statement per checkout sets `tenant_scope` to `''`, sets `tenant_id` and the working branch to this request's values, and sets the role again when `DB_SET_ROLE` is set. `withSystemScope` and migrations are unchanged.
  - *Cost:* one more database round trip on checkouts that used to hit the cache, about +1 ms per checkout on a Windows host talking to Docker (median of 2000 checkouts). Nothing to change in your app.
  - The wider question, whether the runtime role should be able to open system scope at all, is settled by L-331, below. <!-- [2026-12-31 04:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1: no longer open -->
  - Test: `packages/platform/test/pool-state-reset.test.mjs`.

<!-- [2026-12-31 04:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 RLS-SYSTEM-ROLE (L-331) -->
- **Only members of the system role can open system scope (L-331, core migration 0042).**
  - *What was exposed:* `bizcity.tenant_scope` is a user setting, so any login could run `set_config('bizcity.tenant_scope', 'all', …)` and read or write every tenant. The runtime role (`oc_app`, or the runtime login of §10) was one of them. Reaching it needs SQL run on the runtime connection: an injection or a module's own SQL. L-319 cleared the setting on every checkout but could not stop it being set.
  - *Now:* migration 0042 gives each database its own system role (`bizcity_sys_<12 hex>`, no login, no table rights; its name comes from `bizcity_system_role()``). Row security honours `'all'` only when the current role is a member. The migrating login and superusers are members. The runtime role never is: setting `'all'` there shows its own tenant and the system rows, nothing else.
  - `withSystemScope` keeps working in each mode:
    - with `DB_SET_ROLE` from the owner login, it switches to that login for its own queries inside the transaction, then switches back;
    - with a separate runtime login (§10), it runs on a second small pool (2 connections) as `<runtime role>_sys`. `migrate` creates that login when it runs with `APP_RUNTIME_ROLE` and `APP_RUNTIME_PASSWORD`; its password is derived from the runtime password. Or set `DB_SYSTEM_URL` to a login that is a member of the system role;
    - multi-site: the site provisioner and the per-site migrate create the role and the `_sys` login of each site.
  - **What to do:**
    - Run `migrate` with the owner login, as for every upgrade. <!-- [2026-12-31 04:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1: privileges, lifecycle, name length (OB-L0) -->
    - **Privileges.** 0042 runs as the migrating owner. It creates the role, so the owner needs `CREATEROLE`, as it already does for `APP_RUNTIME_ROLE`. Some hosted PostgreSQL services do not give `CREATEROLE` to the app owner. There, 0042 stops with `BIZCITY_SYSTEM_ROLE_CREATE: <owner> cannot create the system role <name> (needs CREATEROLE)`, with a hint. The whole file rolls back: the policy stays as it was, 0042 stays pending (writes held, §2), and nothing is half done. **Remedy:** a superuser or a login with `CREATEROLE` runs `CREATE ROLE <name> NOLOGIN; GRANT <name> TO <owner> WITH ADMIN OPTION;` once, then `migrate` again. `<name>` is printed in the message. If the role exists but the owner cannot make itself a member, the migration stops with `BIZCITY_SYSTEM_ROLE_GRANT`, with the same `GRANT … WITH ADMIN OPTION` remedy. `migrate`'s own `ensureSystemRole` stops with the same code if the role disappears later.
    - **Lifecycle.** PostgreSQL roles belong to the whole server, not to one database. So the role must leave with its database:
      - the down migration of 0042 drops it;
      - a site purge (`sweepSites`) drops the site's `_sys` login and every system role that login belongs to;
      - the test helpers drop it with each test database.
      If you drop a database by hand, first read its role with `SELECT public.bizcity_system_role();`, then drop that role after the database. If the role is gone while 0042 is applied (a restore onto another server, or a role dropped by hand), system scope fails loudly with `NOT_READY` / `SYSTEM_SCOPE_NOT_MEMBER` and never returns 0 rows. `migrate` creates the role again.
    - **Name.** The name is `bizcity_sys_` + the first 12 hex digits of md5(`bizcity-system@1:<database name>`): always 24 characters, well under PostgreSQL's 63-byte limit, however long the database name is. The same database name gives the same name, so migrating again gives the same schema. `bizcity_system_role()` computes it from the current database name, so it is the same function in every install. A site cloned from the template gets its own role, and a dump restored under another name uses that name's role. If you rename a database by hand, run `migrate` afterwards to create the role for the new name. Until then, system scope answers `SYSTEM_SCOPE_NOT_MEMBER`. <!-- [2026-12-31 05:21 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1: name from the current database name (AT-30) --> The system login is `<runtime role>_sys`; a runtime role longer than 59 characters is refused (`RUNTIME_ROLE_INVALID`).
    - Separate runtime login (§10): keep `APP_RUNTIME_PASSWORD` in the `.env` that `migrate` reads. Without it, `migrate` cannot create `<runtime role>_sys`, and every system-scope path answers `503 NOT_READY` / `SYSTEM_SCOPE_NOT_MEMBER`: sign-in refresh, API keys, event delivery and the clock. The message names both ways out.
    - Your own SQL that sets `bizcity.tenant_scope = 'all'` under the runtime role now sees one tenant. Use `withSystemScope(conn, reason, fn)` with a registered reason instead.
  - *Limit:* with `DB_SET_ROLE` from the owner login, the runtime connection is still the owner's session, so injected SQL can `RESET ROLE` back to the owner. Only a separate runtime login closes that, as §10 already says.
  - *Note:* with a separate runtime login, the scoped work runs in its own transaction on the system login, not inside the caller's transaction. Core callers either only read there (key, token and session lookups by hash, metrics) or do all their writes inside `fn` (dispatcher, clock, peer delivery, secrets rotation). An `app:` reason that writes through `fn` and expects the caller's transaction to roll back with it must do that work inside `fn`.
  - Tests: `packages/platform/test/rls-system-role.test.mjs` (Postgres as `oc_app`, a separate runtime login, its `_sys` login, role missing) and `packages/platform/test/rls-system-role-lifecycle.test.mjs` (owner without `CREATEROLE`, a 63-byte database name, drop / down / purge leave 0 roles).

<!-- [2026-12-31 06:21 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C (L-333) -->
- **Instance backup reads every tenant under FORCE row security, and proves its own counts (L-333).**
  - *What broke:* core tables have `FORCE ROW LEVEL SECURITY`, so the README's migrate login (an owner, not a superuser) is under row security too. `bizcity instance backup` stopped at the first such table ("query would be affected by row-level security policy"). A tool set that turned row security on without the scope wrote a backup with the system rows only, and its manifest counted the same few rows, so nothing noticed.
  - *Now:* `pg_dump` runs with `--enable-row-security` and `bizcity.tenant_scope = all`. The scope is set only in the environment (`PGOPTIONS`) of that one `pg_dump` child, never logged and never in a shared environment. Per-table row counts are taken in system scope, as the connecting login, on the same snapshot as the dump. The rows inside the dump file are then counted (`pg_restore --data-only`) and compared table by table. Any difference refuses the backup with `UAR_BACKUP_INVALID BACKUP_ROW_COUNT` and the dump is deleted. That includes a dump with 0 tenant rows when the database has some. Restore counts again in system scope after the restore. On the target it creates the database's system role (0042) when the login is not a superuser.
  - **Who may back up now:** the database owner, or another login that is a member of the database's system role (`SELECT public.bizcity_system_role();`). `migrate` makes the owner a member. Any other login stops before the dump with `UAR_STATE BACKUP_SYSTEM_SCOPE` and the `GRANT` to run. A superuser or `BYPASSRLS` login reads every row and is not checked. Restore and `instance verify` need a login with `CREATEROLE` (or a superuser), because the system role belongs to each database name.
  - **Custom pg tools** (`tools` / `toolsModule`): give `pg_dump` the same two settings, and add `dumpRows(file)`. A tool set without `dumpRows` can back up only as a superuser / `BYPASSRLS` login; otherwise the backup stops with `UAR_BACKUP_INVALID BACKUP_COUNT_UNPROVEN`.
  - `instance verify` drops the scratch database's system role with the scratch database.
  - Not changed: site backups (`site-backup`, multi-site) keep their own tools; they are not part of this fix.
  - Test: `packages/server/test/backup-rls-owner.test.mjs` (Postgres, the README owner with `CREATEROLE`, two tenants). It is red on main at the silent-loss case (a dump with 0 tenant rows was written as a backup) and green after.

  <!-- [2026-12-31 03:43 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server -->
- **The lock covers only the modules this server runs (L-318, #1322, 45ed0e4c).**
  - `createServer` now records which modules it loaded. Its lock digest (`server.status().registry`), `core.meta.registry` and the registry
    findings leave out the entries (module, entity, screen, permission, role, hook, job, port…) of a module this server did not load:
    one that another server in the same process loaded, or one that is installed in the database but was not passed to this server.
  - Two servers in one process: each lock now describes its own modules, and it is the same whichever server starts first.
  - **One case changes `bizcity.lock.json` once:** a single server whose app imports the code of an installed module (it is in
    `module_registry`) but does not pass that module to `createServer`. Before, the lock listed that module's entities and screens although
    the module was not running. Now they are left out, so the `registry` value of the lock changes once and stays the same after that.
    In production the server refuses to start with `UAR_LOCK_DRIFT` until the lock is rebuilt.
  - **What to do in that case:** rebuild the lock once from reviewed sources (`computeLock({ registry: server.status().registry })`, as for
    any lock change) and commit it. The removed entries described code that was not running, so nothing that ran is lost.
  - **Every other single-server app:** the digest is byte-identical, so the existing lock does not drift. The test checks this against the
    process-wide digest (the algorithm before this change).
  - New exports: `recordServerModules(app, loaded, unloaded, installed)` and `releaseServerModules(app)` (createServer calls both),
    `servingServer()`, `runWithActions(defs, fn, app?)`, and an optional `server` on `registrySnapshot` / `describeRegistry` / `checkRegistry`.
  - The screens, menus and entity metadata follow the same per-server set since L-323, below. <!-- [2026-12-31 04:00 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-323 modules-off-per-server: was "still process-wide" -->
  - Test: `packages/server/test/registry-two-servers.test.mjs` (real `createServer` in child processes, Postgres as `oc_app`).
  <!-- [2026-12-31 04:00 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-323 modules-off-per-server -->
- **Screens, menus and entity metadata follow the modules of the serving server (L-323).**
  - The set of modules a server planned but could not load (`markModulesUnloaded`, L-179) was one per process, so a second `createServer`
    replaced the first one's set. The first server's screens, menu and entity metadata then showed again a module it could not load, and
    also showed the other server's modules.
  - Now, inside a request, `unloadedModules()`, `disabledGatedModules()` and `assertModuleKeyEnabled()` read the serving server's own
    set. It covers modules planned but not loaded, installed but not passed to this server, and loaded only by another server. Without a
    record (no `createServer`, CLI, boot code), they read the process-wide set as before.
  - The per-tenant on/off switches stay in the database: two servers on one database share them, as designed.
  - Unchanged: code that is imported but was never planned by any server nor installed still shows, as it does with a single server.
    Hiding it would make a server's boot lock depend on which server starts first. <!-- [2026-12-31 04:01 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-323 -->
  - One server: no change, except the L-318 edge case (an installed module whose code is imported but not passed to `createServer`). Its
    screens and entities are now hidden too, like its lock entries.
  - New exports: `serverOffModules(server)` and `servingScope` (`core/serving-scope`). `recordServerModules` / `releaseServerModules` now
    live in `module-registry` and are still exported from `registry-index`.
  - Test: `packages/server/test/modules-off-two-servers.test.mjs` (child processes, Postgres as `oc_app`).

## New and off by default

Console (`createServer({ console: true })`, admins only, #1100), general rate limit (`rateLimit`, #1088), client address behind a proxy
(`trustedProxies` / `BIZCITY_TRUSTED_PROXIES`, #1098), `users:grant-any` (only administrator roles get it on upgrade, #1263),
`node ops.mjs tenant add` / `user add` in the template (#1225), per-operation and per-row access for `defineCollection` (OB03-R2), <!-- [2026-12-31 04:22 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS --> `access.place.orgUnit` (a row sits at an org unit; roles for that unit or a parent see it) and the catalog's organization part providing the `masterdata` port and checking role scope ids (OB-L4 ORG-UNITS, see [USERS-ROLES](guides/USERS-ROLES.md); <!-- [2026-12-31 05:30 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 --> apps that depend only on `@bizcity/server` load it from `@bizcity/server/org-units`, as the tarball template does),
parallel restore (`--jobs N`), cron schedules, domain-event SSE (experimental). See CHANGELOG.

## Not in this draft yet

- Nothing open from L-315…L-318. <!-- [2026-12-31 03:57 AM Johnny Chu - Chu Hoàng Anh] OB-L2 UPGRADE-NOTES L-318 placement -->
