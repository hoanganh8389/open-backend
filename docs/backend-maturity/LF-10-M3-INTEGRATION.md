<!-- [2026-12-29 03:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 -->
# LF-10 — M3: files, SSE, jobs and notifications together

Work package LF-10 (lane OB-L3): the four M3 runtime services already pass their own tests (OB10–OB13). This item proves they work **together** on one Lean collection, and records what a Lean developer still has to wire by hand.

## Slice A — one journey (done)

[`packages/platform/test/lf10-m3-journey.test.mjs`](../../packages/platform/test/lf10-m3-journey.test.mjs) runs on a real Fastify server (listen + fetch), real PostgreSQL under the application role `oc_app` (RLS on), real sign-in (`POST /api/v1/auth/login`) and the real event runtime (`startEventRuntime`, the same 1-second dispatcher a server runs). The collection is [`examples/lean-notes`](../../examples/lean-notes/README.md); nothing in the core was changed.

| Step | Service | What the server must do | Denied |
|---|---|---|---|
| owner creates a note (`Idempotency-Key`) | API + outbox | `lean.note.changed {id, op:create}` written in the same transaction; a resend with the same key returns the same record | reader ⇒ 403, no event |
| domain stream | OB10 SSE | owner and reader (`documents:read`) receive the event with only the declared fields `id`, `op` | other tenant receives nothing |
| subscriber ⇒ job | OB12 jobs | only `op:create` enqueues `lf10.note-digest`, keyed by note id; the job runs **once**, writes inside its delivery transaction and emits `lf10.note.digested` | an update does not enqueue again |
| notification rule | OB13 | in-app notification to holders of `documents:write`, delivered on the SSE notification stream and in `GET /api/v1/notifications`; exactly one row | reader (no `documents:write`) and other tenant get none |
| file on the note | OB11 files | owner uploads (201), downloads through the signed link, revokes it ⇒ 410 | guest 401, reader 403, other tenant 404, nothing written |

**Red before.** No real failure turned up: all four services work together as they are. To show the assertions can fail, each was broken on purpose in a throw-away copy. These runs prove the assertions only; they are not fixes:

| Mutation | Fails at |
|---|---|
| rule addressed to `documents:read` | reader's `GET /api/v1/notifications` has 1 item, expected 0 |
| subscriber without the `op` filter and without the job key | the job ran twice (`['1:1','1:1']`), expected once |
| upload `authorize` that always returns true | other tenant's upload ⇒ 201, expected 404 |

The third mutation shows that the upload target check is the **app's** `authorize` callback. A callback that ignores the tenant does not leak across tenants: the attachment lands in the caller's own tenant, under the caller's RLS. It does create an orphan attachment there. The docs of `mountFileUploads` already make `authorize` required; nothing to change in the core.

## Audit — what a Lean app wires by hand today

`createServer` (`@bizcity/server`) mounts actions, auth, OpenAPI, the console and the event runtime (`events: true`). It has no option for the following, so a Lean app reaches them only through `extend` and `actions`:

| Service | Core piece | In `createServer` today |
|---|---|---|
| upload + revoke | `mountFileUploads`, `FILE_ACTIONS`, `mountFileLinks` | no option |
| notification stream | `mountNotificationStreamRoutes` | no option |
| domain-event stream | `mountDomainEventStreamRoutes` + `defineStreamEvent` | no option |
| in-app notification reads | `notifyMineAction`, `notifyReadAction`, prefs | no option |
| jobs, schedules, notification rules | module `subscribers` + `events: true` | yes |

## Slice B — opt-in flags (approved, waiting)

OB-L0 approved option (a) on 2026-12-29 as a cross-lane exception in `packages/server/src/index.ts` (an OB-L4 file): opt-in `files`, `streams` and `notifications`, all off by default.
- **Off:** routes and the OpenAPI document must stay byte-identical to today.
- **On:** the routes are mounted, and each stays denied to a reader and to another tenant.
- api-surface must show 0 breaking changes.

Slice B starts after OB-L4's #1169 fix is merged, rebased on it.
