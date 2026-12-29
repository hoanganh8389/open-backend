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

## Audit — what a Lean app had to wire by hand (before slice B)

`createServer` (`@bizcity/server`) mounts actions, auth, OpenAPI, the console and the event runtime (`events: true`). Before slice B it had no option for the following, so a Lean app reached them only through `extend` and `actions`:

| Service | Core piece | In `createServer` before slice B | After slice B (#1190) |
|---|---|---|---|
| upload + revoke | `mountFileUploads`, `FILE_ACTIONS`, `mountFileLinks` | no option | `files` |
| notification stream | `mountNotificationStreamRoutes` | no option | `streams` |
| domain-event stream | `mountDomainEventStreamRoutes` + `defineStreamEvent` | no option | `streams` |
| in-app notification reads | `notifyMineAction`, `notifyReadAction`, prefs | no option | `notifications` |
| jobs, schedules, notification rules | module `subscribers` + `events: true` | yes | unchanged |

<!-- [2026-12-29 03:24 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B -->
## Slice B — opt-in flags in createServer (done)

OB-L0 approved option (a) on 2026-12-29 as a cross-lane exception in `packages/server/src/index.ts` (an OB-L4 file). Three flags, all off by default, each made of the core pieces above:

| Flag | Mounts |
|---|---|
| `files: true \| { uploads, quotaBytes, linkTtlSec }` | `FILE_ACTIONS` (`POST /api/v1/files/link`), `mountFileLinks` (`GET /api/v1/files/dl`), `mountFileUploads` (`POST /api/v1/files/upload` for the declared targets, none ⇒ 404; `POST /api/v1/files/link/revoke`) |
| `streams: true \| { notifications, events, pollMs, … }` | `GET /api/v1/notifications/stream` and `GET /api/v1/events/stream`; `notifications: false` or `events: false` leaves one out |
| `notifications: true` | `core.notify.mine`, `read`, `prefs`, `prefs.set` (`/api/v1/notifications`, `/read`, `/prefs`); an app action with the same id wins |

Jobs, schedules and notification rules need no flag: they come with the module's `subscribers` and `events: true`.

Proof: [`packages/server/test/lf10-server-flags.test.mjs`](../../packages/server/test/lf10-server-flags.test.mjs), on real Fastify + PostgreSQL under `oc_app`.
- **Off:** with no flag, and with the three flags set to `false`, the route tree and the owner's OpenAPI document are byte-identical, and none of the ten new routes exists. The off-mode route tree and OpenAPI were also dumped from this branch and from `origin/main`: both give the same sha256 (`f5d3f51f9a528c90…`).
- **On:** all ten routes are mounted. A guest gets 401 on each. A reader with no permission gets 403 on upload, link, revoke, the domain stream and the notification reads. Another tenant gets 404 on upload, link and revoke, and nothing on either stream or in its notification list. The owner uploads, downloads, mints a link, revokes it (then 410), and receives the domain event and the notification.
- **Red before:** against `main`'s `createServer` the on-test finds 0 of the 10 routes.
- `tools/api-surface.mjs --check`: 0 breaking, 3 additive members.

<!-- [2026-12-29 08:49 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 close -->
## Status

LF-10 is closed (`merged`, #1187 and #1190). Its scope is files, SSE, jobs and notifications, integrated after M2. The audit table above has no in-scope gap left: each of the four services runs in one journey, and each can be turned on through `createServer`.

<!-- [2026-12-29 09:00 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 hardening -->
Follow-up outside the LF-10 scope, done: the upload target check no longer depends only on the app's `authorize` callback.
- When a target's `docType` is an entity registered with `defineEntity` / `defineCollection`, the core first reads that entity's table inside the caller's tenant (`tenant_id` filter + RLS). A missing id or another tenant's id gives 404 and writes nothing, whatever `authorize` returns. An archived record is still accepted.
- Any other `docType` (one the core does not know) keeps the old behaviour: `authorize` is the only check.
- Proof: [`packages/platform/test/ob11-upload-target-exists.test.mjs`](../../packages/platform/test/ob11-upload-target-exists.test.mjs). Red before: with an always-true `authorize`, a missing or other-tenant id gives 201.
- open-ketoan, open-kiot and open-cake (origin/main, read-only) do not call `mountFileUploads`, so nothing depends on the old behaviour.
