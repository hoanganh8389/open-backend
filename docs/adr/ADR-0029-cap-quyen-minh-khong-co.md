# ADR-0029 — Handing out permissions you do not hold

<!-- [2026-12-30 09:22 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A7 -->

**Status:** Proposed 2026-12-30. The owner decided that day that a system administrator must be able to set up everyone's permissions. The limits below are proposed *(owner to confirm by merging)*.

## Context

The core refuses to let anyone give a permission they do not hold (R-USER-4). A system administrator who runs accounts but does no business work therefore cannot set up a cashier or a chief accountant. The two ways around it are both bad: give the administrator every business permission, or share the owner's account.

## Decision

1. **One new core permission, `users:grant-any`,** high-risk. With `users:write`, its holder can create and change tenant roles, assign and revoke them, even with permissions they do not hold. It gives no business permission by itself.
2. **Nobody gets it by an upgrade,** except administrator roles, which hold every core permission. An app or an owner gives it to a role explicitly.
3. **What its holder still cannot do:**
   - hand out `users:grant-any` itself, directly or through a role that contains it;
   - assign, revoke or change the rights of an administrator role or of a person who holds one, in any scope, or of another holder of `users:grant-any`;
   - assign a role to themselves, or open a permission they lack in a role assigned to them (adding an Allow, removing a Deny, restoring an archived role).
4. **What stays the same:** the password check for high-risk permissions, the reason, the evidence record, the approval limit of a grantor who has one, and the rule for everyone without the new permission.

It is one more condition in the existing check of `role-actions.ts`; there is no second engine or policy store.

## Not changed

API keys, invitations, primary roles, managing accounts (locking, resetting a password) and `core.roles.release-permission` still require holding the permissions concerned. So a system administrator cannot reset the password of a person who holds more than they do.

## Remaining risk

A holder can create a new account, give it wide permissions, and sign in with it. The core cannot tell this from normal work. Every step is in the role history with the name of the grantor, and an owner can revoke the permission at any time with immediate effect. Give it to few people and review the role history regularly.

A holder without a personal approval limit can give an unlimited approval right.

## Alternatives not taken

- **Give the administrator every business permission.** They could then post and approve documents.
- **Drop the rule for `users:write`.** Every current holder would gain the power at the next upgrade without anyone deciding it.
