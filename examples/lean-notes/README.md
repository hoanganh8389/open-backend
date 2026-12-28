<!-- [2026-12-28 05:30 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF03 — collection mẫu của hành trình Lean (LF-03) -->
# lean-notes — one collection, end to end

The smallest Lean "collection" an app declares on Open Backend: one `defineEntity` ([module.mjs](module.mjs)) plus the app's own table ([migrations/9201_lean_note.sql](migrations/9201_lean_note.sql), tenant RLS). No new engine: the core generates typed CRUD actions over HTTP (`/api/v1/lean/notes`), each with permission check, zod validation, Idempotency-Key, evidence and an event.

| Who | Read (`GET /api/v1/lean/notes`, `/:id`) | Write (`POST`, `PATCH /:id`, `POST /:id/archive`) |
|---|---|---|
| guest (no session) | 401 | 401 |
| signed-in `lean_reader` (holds `documents:read`) | yes | 403 |
| owner of the same tenant | yes | yes |
| any user of another tenant | empty list / 404 | 404 |

Per-record owner-only rules are not available yet (rubric OB03-R2, lane OB-L1).

The journey — sign in, create with `Idempotency-Key`, read, update, archive, every denial above, sign out, and the OpenAPI document as each caller sees it — runs on real PostgreSQL in [`packages/platform/test/lf03-lean-collection-journey.test.mjs`](../../packages/platform/test/lf03-lean-collection-journey.test.mjs):

```text
pnpm -r build
TEST_DATABASE_URL=postgres://<test server>/postgres node --test packages/platform/test/lf03-lean-collection-journey.test.mjs
```
