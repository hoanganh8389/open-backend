# Analysis: who can open the RLS "system scope" (`bizcity.tenant_scope = 'all'`)

<!-- [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L3 RLS-SCOPE — draft for the owner (OB-L0 asked 2026-12-31); no code change -->

Status: **draft, for the owner's decision.** Nothing here has been changed in code yet.

This came up while fixing backups (J08). A non-superuser owner can only dump every tenant's rows with `pg_dump --enable-row-security` if the session sets `bizcity.tenant_scope = 'all'` (backup option C). The same setting works for the runtime role. This note says what that means and what can be done about it.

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
