# Users and roles in an app

<!-- [2026-12-31 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles -->

`createServer({ auth: true })` mounts the core's user administration and role actions. Turn them off with `userAdmin: false` if your app manages users itself. An app action with the same id always wins.

| What | Route | Permission |
|---|---|---|
| List / read users | `GET /api/v1/users`, `GET /api/v1/users/:id` | `users:read` |
| Add a user (temporary password, shown once) | `POST /api/v1/users` | `users:write` + your password (step-up) |
| Edit, lock, unlock, reset password, end sessions | `PATCH /api/v1/users/:id`, `POST /api/v1/users/:id/…` | `users:write` |
| Roles, rules, matrix, history | `/api/v1/roles…` | `users:write` |
| Give a role for a scope | `POST /api/v1/users/:id/roles` with `scope: { type: 'branch', id: '1' }` | `users:write` (+ step-up for high-risk roles) |

API keys, MCP and AI cannot call any of these actions.

A role scoped to a branch, warehouse or org unit only grants rights where the app can say what that id is. The app answers through the `masterdata` port. Without a provider, the assignment is still stored and listed, but the core does not guess what the id covers: it refuses rather than grant (fail closed). Core does not ship a unit tree for this yet.
