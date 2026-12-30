# ADR-0028 — New module permissions start ungranted

<!-- [2026-12-29 11:05 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A4 -->

**Status:** Proposed 2026-12-29. The owner approved the principle that day ("quyền module mới luôn bắt đầu chưa cấp"). The points marked *(owner to confirm)* are new.

## Context

A module names the roles that get each of its permissions by default (`permissions[].roles`). The core reads that list from code. So when an upgrade added a permission, the named roles had it in every tenant at the next start. Nobody was asked, and nothing showed what had changed.

## Decision

1. **The installer records when a permission first appeared.** `installModules` writes `module_registry.permissions_seen` (core migration 0040) in the same statement as the module's version. `InstallReport.newPermissions` names the new ones, also with `dryRun`.
2. **A permission is held in a tenant** when it first appeared after the tenant was created and the tenant has not released it. Default roles, and the base roles of tenant roles, do not grant a held permission.
3. **There are two ways to grant it:** `core.roles.release-permission` gives it to the module's default roles in this tenant; an explicit Allow in a tenant role gives it to that role only. `core.roles.new-permissions` lists what is held and who would get it.
4. **Releasing follows the rules for changing roles:** `users:write`, the caller holds the permission, a reason, an evidence record, and a password check when the permission is high-risk.
5. **Administrator roles keep new permissions** *(owner to confirm)*. This departs from the literal wording "no role has it". Without it nobody could release a permission, because a caller can only give what they hold.
6. **What exists stays.** On the first install run after 0040, the permissions of modules already installed are the baseline and are never held.

There is no second engine or policy store: the flat permission set, the engine's roles and the role screens all use one function, `roleDefaults`.

## Consequences

- After an upgrade, staff do not see a new feature until an administrator releases its permission. Release notes of a module should name its new permissions.
- Installing a new module into an existing tenant holds all its permissions there, for the same reason.
- A tenant created after the permission appeared starts with the module's defaults.
- A permission renamed with `aliases` keeps the date of its old name.
- A permission implied by one the role already holds (`documents:write` and the finer document permissions) is not held: it splits a right people already have.
- Rolling back 0040 stops while any permission is still held, because older code would grant it at once.

## Not covered

- Permissions that arrive in the same install run that first records an installed module become part of the baseline.
- A permission that keeps its key but changes its meaning or its risk, or adds a default role.
- Apps that write `module_registry` themselves instead of calling `installModules`: nothing is recorded, so nothing is held.
- API keys, app keys and external (SSO) sessions: they carry permissions someone listed explicitly.
- A console screen for the list; the two actions are there for it.
