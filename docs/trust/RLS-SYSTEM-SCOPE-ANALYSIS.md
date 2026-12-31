# Decision record: who can open the RLS "system scope" (`bizcity.tenant_scope = 'all'`)

<!-- [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L3 RLS-SCOPE — draft for the owner (OB-L0 asked 2026-12-31); no code change -->


This came up while fixing backups (J08). A non-superuser owner can only dump every tenant's rows with `pg_dump --enable-row-security` if the session sets `bizcity.tenant_scope = 'all'` (backup option C). The same setting works for the runtime role. This note says what that means and what can be done about it.

Status: **decided 2026-12-31: H0 and H1.** <!-- [2026-12-31 04:52 PM Johnny Chu - Chu Hoàng Anh] OB-L3 RLS-SCOPE — decision record (owner approved H1, OB-L0 2026-12-31) -->
- H0 shipped in #1315 (L-319).
- H1 shipped in #1351 (L-331, merge 986e5eb2). <!-- [2026-12-31 06:28 PM Johnny Chu - Chu Hoàng Anh] OB-L3 RLS-SCOPE — H1 merged; backup C follows -->
- Backup option C builds on H1 and shipped in #1361 (L-333, merge d2f50ee1): instance backup dumps in system scope as a member of the system role and proves its row counts. <!-- [2026-12-31 10:44 PM Johnny Chu - Chu Hoàng Anh] OB-L3 RLS-SCOPE — backup C merged -->
- H2–H4 were not chosen.
- §§1–5 below keep the analysis as it stood when the decision was made.

## 0. Decision

**Chosen: H1.** Only members of the database's system role can open `bizcity.tenant_scope = 'all'`. The runtime role is never a member: when it sets `'all'`, it still sees only its own tenant and the system rows.

**How it is built** (#1351, core migration 0042):

| Part | What |
|---|---|
| The role | One per database. The name is `bizcity_sys_` followed by the first 12 hex digits of md5(`bizcity-system@1:<database name>`). `bizcity_system_role()` computes it from the current database name, so the core objects are the same in every install (AT-30). A database renamed by hand needs `migrate` to create the role for its new name; until then the error is loud. The role has no login and no table rights. The policy honours `'all'` only for its members |
| Who is a member | The migrating owner (granted by 0042; on PG16 with `SET TRUE`), superusers, and the system login `<runtime role>_sys` that `migrate` creates next to the runtime login. That login's password is derived from the runtime password with HMAC, so no second secret is stored |
| `withSystemScope` | It decides in the same single statement as before. **member**: as before. **switch**: under `DB_SET_ROLE` from the owner login, a `SET LOCAL ROLE` back to the session login for the scoped queries. **none**: with a separate runtime login, the work runs on a 2-connection pool as `<role>_sys`. **missing**: 0042 is applied but the role is gone. With no usable way it fails with `NOT_READY` / `SYSTEM_SCOPE_NOT_MEMBER`, never with a silent 0 rows |
| Multi-site | The provisioner gives each new site its own role (not the template's) and `_sys` login. `site-migrate` does the same for existing sites. A site purge drops both |

**Answers to the three questions OB-L0 asked:**

1. **Privileges.** 0042 runs as the migrating owner and needs `CREATEROLE`, as `APP_RUNTIME_ROLE` already does. Without it, 0042 stops with `BIZCITY_SYSTEM_ROLE_CREATE` and a remedy: a superuser runs `CREATE ROLE <name> NOLOGIN; GRANT <name> TO <owner> WITH ADMIN OPTION;` once. The whole file rolls back: the policy is unchanged, the migration stays pending and writes are held. It never skips the role and leaves `'all'` open with 0042 applied. `ensureSystemRole` stops the same way. Test: `rls-system-role-lifecycle.test.mjs` (1).
2. **Lifecycle.** Roles belong to the whole server, so the role leaves with its database. The down migration drops it, a site purge drops it (`dropSystemAccess`), and the test helpers drop it with each test database. If it disappears while 0042 is applied, the error is loud and `migrate` recreates it. A hand-dropped database leaves its role behind; UPGRADING says how to drop it. Test: `rls-system-role-lifecycle.test.mjs` (2). While testing we found and dropped 250 orphans left by the first test runs.
3. **Name length.** The name is always 24 characters, whatever the database name (63 bytes at most). It is deterministic, so migrating again gives the same schema (AT-28 B4). Test: a 63-byte database name in `rls-system-role-lifecycle.test.mjs` (2).

**What H1 does not close.** With `DB_SET_ROLE` from the owner login, the runtime connection is the owner's session, so injected SQL can still `RESET ROLE` back to the owner. Only a separate runtime login (UPGRADING §10) removes that. H1 stops a plain `set_config('bizcity.tenant_scope','all')` in every mode.

**Effect on backup option C** (§5): the backup login must be a member of the system role. The owner already is, so C runs as the owner with `PGOPTIONS='-c bizcity.tenant_scope=all'` and `--enable-row-security`. It is built on top of H1 (branch `fix/backup-rls-owner`).

## 1. Who can set it

`bizcity.tenant_scope` is a custom setting with no extension behind it, so PostgreSQL treats it as a user setting (`USERSET`). Any role that can log in can set it for its own session or transaction:

- the runtime role,
- the owner,
- any other login.

`ALTER ROLE … SET`, `REVOKE` and grants do not change this.

Measured on 2026-12-31, with a core migrated as the README's owner and two tenants of data:

| Session | `count(*)` of `audit_logs` (20 rows across 2 tenants) |
|---|---|
| runtime role (`SET ROLE`), no tenant set | 0 |
| same session after `SET bizcity.tenant_scope = 'all'` | 20 |

The policy function (migration 0039) is:

`COALESCE(current_setting('bizcity.tenant_scope', true) = 'all', false) OR row_tenant IS NULL OR <tenant_id matches>`

In other words, row-level security trusts the session's own word that it is in system scope.

## 2. Code paths that set it today

| Where | How | Reach from a request |
|---|---|---|
| `withSystemScope` (`packages/platform/src/core/security/system-scope.ts`) | `set_config(…, 'all', true)`, transaction-local, then reset to `''` | Reasons are a closed set (core list + `app:` reasons registered at load); every call has a fixed query and no input-built SQL. Callers: api-key lookup, refresh token and one-time token lookup by hash (`auth.*`), event dispatch / clock / metrics / peer delivery, sync inbox, module uninstall count, secrets rotation. A request can *trigger* some of these (login, refresh, API key), but it cannot choose the query or keep the scope open. |
| `migrate` (`packages/platform/src/db/migrate.ts`) and `migrateModule` (`packages/platform/src/db/module-db.ts`) | `set_config(…, 'all', false)`, session level | Runs on its own connection as the owner, at deploy time; not reachable from a request |
| `rls-guard` self-test | sets it to `''` | — |

No request input reaches `set_config` with a chosen name or value. The only `sql.raw` uses on request paths are in `core/list.ts`, and they splice developer-declared column and table definitions, not request values. Every other `set_config` call passes parameters.

## 3. What an attacker needs

To abuse this, an attacker must be able to run SQL on a runtime connection:

- an SQL injection anywhere a value reaches SQL unparameterised, or
- a module (app code) that runs its own SQL.

A stacked statement is not needed. `set_config` is a function, so injection into any expression is enough. With that foothold the attacker reads every tenant, because RLS no longer separates them.

Two aggravating details:

- **The pool keeps session-level settings.** `set_config(…, false)` survives on the pooled connection. The pool's checkout (`db/client.ts`) re-sets `bizcity.tenant_id` only when its cached key changes, and never resets `bizcity.tenant_scope`. One injected call can therefore leave a pooled connection in system scope for later requests from other tenants. The same applies to an injected `bizcity.tenant_id`.
- **Fail-closed RLS (OB-B1) assumes honest code.** It protects against code that *forgets* to set a tenant. It does not protect against code that *chooses* system scope.

Without SQL execution there is no known way in. This finding does not open a new hole on its own: it measures how much RLS adds once SQL injection already exists.

## 4. Hardening options

| # | Option | What it stops | Cost |
|---|---|---|---|
| H0 | Pool checkout always resets `bizcity.tenant_scope = ''` and re-sets `bizcity.tenant_id`, with no "unchanged key" shortcut | The **persistence** across requests: an injected session-level scope or tenant no longer outlives its own request | Very low: the same statement plus one `set_config`, and one extra statement per checkout instead of only on change. Does not stop the in-request read |
| H1 | Policy honours `'all'` only when `pg_has_role(current_user, '<system role>', 'MEMBER')`. The runtime role is not a member, and system-scope work uses a second login or pool that is a member | The runtime connection can set the scope and gets nothing | Medium. A second runtime login and pool for system paths: auth lookups, dispatcher, clock, peer, sync, plus every `app:` reason. Init, README and migrate must create and grant the role, and existing installs need a migration. Also an authority change: a new role with cross-tenant read |
| H2 | `SECURITY DEFINER` function `bizcity_enter_system_scope(reason)` that checks the reason and records a marker the policy checks (for example a row keyed by `txid_current()` in a table only the owner can write) | Gives an **audit trail** of every entry with its reason | Medium. **It does not stop injection:** injected SQL can call the function with a valid reason. Within one role, anything the app can do, injected SQL can do too |
| H3 | Drop `'all'` from the policy. Each system path becomes a narrow `SECURITY DEFINER` function that does exactly one job (find an API key by hash, claim due deliveries, …) | Cross-tenant reads become only what those functions return. An attacker gets "look up by hash" and similar, not "read everything" | High. About 15 call sites move into SQL functions, `app:` reasons need their own functions and a review, and the functions are owned and versioned by migrations |
| H4 | A tiny C extension that defines `bizcity.tenant_scope` as superuser-only (`SUSET`) | The setting can no longer be set by the runtime role | Needs `shared_preload_libraries` and a compiled extension on every host, against the self-host and Lean goals. Managed PostgreSQL often refuses it |

Suggested order:

1. **H0 now.** It is cheap and closes the cross-request persistence.
2. **H1 as the real fix, if the owner wants RLS to hold against SQL injection.** It is the only option above that separates privilege at the database level, apart from H4.
3. **H3 later, where a system path is hot or sensitive.** For example the auth lookups, which would also suit a narrow function under H1.
4. **H2 only as an audit add-on.**

## 5. Effect on backup option C

Option C is `pg_dump --enable-row-security` with `PGOPTIONS='-c bizcity.tenant_scope=all'`, run as the owner. Measured: all 58 tables match superuser counts. Plain `--enable-row-security` silently dropped every tenant row.

| Option | Backup C |
|---|---|
| H0 | Unaffected. pg_dump uses its own connection and sets the scope for that session |
| H1 | Works only if the backup login is a member of the system role. The owner can be made one, since migrate already runs as the owner with system scope. Otherwise the backup needs that grant explicitly |
| H2 | Works if the backup calls the function first. pg_dump cannot run a statement before dumping, but `PGOPTIONS` can set a value the function would also have to accept, so C would need a different entry |
| H3 | **Breaks C.** With no `'all'` in the policy, a non-superuser owner cannot see other tenants' rows. The backup then needs a role with `BYPASSRLS` or a superuser (an authority change), or a dedicated backup policy clause tied to a backup role (which is H1 again, for backups only) |
| H4 | C works only if the backup login is a superuser (`SUSET`), so it needs superuser |

Whatever is chosen, the backup fix keeps one rule: `instance backup` and `verify` refuse a dump whose row counts are lower than the counts the same login sees in system scope. A backup that is missing rows must fail, not pass.
