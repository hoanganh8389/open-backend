# Users and roles in an app

<!-- [2026-12-31 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles -->

`createServer({ auth: true })` mounts the core's user administration and role actions. Turn them off with `userAdmin: false` if your app manages users itself. An app action with the same id always wins.

| What | Route | Permission |
|---|---|---|
| List / read users | `GET /api/v1/users`, `GET /api/v1/users/:id` | `users:read` |
| Add a user (temporary password, shown once) | `POST /api/v1/users` | `users:write` + your password (step-up) |
| Edit, lock, unlock, reset password, end sessions | `PATCH /api/v1/users/:id`, `POST /api/v1/users/:id/…` | `users:write` |
| Roles, rules, matrix, history | `/api/v1/roles…` | `users:write` |
| Give a role for a scope | `POST /api/v1/users/:id/roles` with `scope: { type: 'org_unit', id: '<unit id>' }` (`branch`, `warehouse` too; an id is a number or a ULID, letters, digits, `_`, `-`, at most 64) | `users:write` (+ step-up for high-risk roles) |

API keys, MCP and AI cannot call any of these actions.

A role scoped to a branch, warehouse or org unit only grants rights where the app can say what that id is. The app answers through the `masterdata` port. Without a provider, the assignment is still stored and listed, but the core does not guess what the id covers: it refuses rather than grant (fail closed). <!-- [2026-12-31 04:24 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS --> The common catalog ships one: load its organization part (`catalogModule({ parts: ['organization'] })` from `@bizcity/catalog`, add `'warehouse'` for warehouse scopes). It answers the port from `cc_org_units` / `cc_warehouses`, and a role for an id that is not a unit (or warehouse, or branch-kind unit) of that tenant is refused with 404. An app that already provides the port keeps its own. <!-- [2026-12-31 05:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 --> An app that only depends on `@bizcity/server` gets the same part from the subpath `@bizcity/server/org-units`: `orgUnits({ instance })` returns the `catalog.org-unit.*` actions (pass them as `createServer({ actions })`) and the migrations to add to yours; the tarball template does this.

## Rows that sit at a unit

<!-- [2026-12-31 04:24 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS -->
A collection says where a row sits with `access.place`: `branch`, `warehouse`, or `orgUnit` (a field holding a unit id). With `orgUnit`, the row is at that unit's path: a role for the unit or any unit above it sees and writes it; a role over the whole tenant sees every row. The list returns only rows whose unit is in the caller's subtrees, the same rows `get` allows. A row with no unit, or a unit the tree does not know, is seen only by people whose right covers the whole tenant. Without a provider, a person whose right comes only from a unit role is refused (`get` 403, list 503 `NOT_READY`), never shown everything.

A person can hold a collection's right only through a unit role: give them a main role with no rights (the tarball template has `member`) and the role for the unit. The collection's actions accept such a right and the row check limits it to the unit (core newer than 0.9.18). Export and background import still need the right over the whole tenant.

