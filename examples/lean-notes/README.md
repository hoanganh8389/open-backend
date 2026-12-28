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

<!-- [2026-12-28 06:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB07 -->
## Calling it from a JS/TS client

`@bizcity/web-shell/api-client` is a small client with no React dependency. It reads the routes from the server's OpenAPI document (only the actions the caller may call), so you address actions by id:

```js
import { createClient, isApiError } from '@bizcity/web-shell/api-client';

const api = createClient({ base: 'http://127.0.0.1:3000' });
await api.login({ tenantCode: 'acme', email: 'me@acme.vn', password });
const note = await api.call('lean.note.create', { title: 'Hi' }, { idempotencyKey: 'note-0001' }); // resend the same key to retry safely
const page = await api.list('lean.note.list', { limit: 20 });                                    // { items, nextCursor }
for await (const n of api.listAll('lean.note.list', { limit: 50 })) console.log(n.title);
try { await api.call('lean.note.get', { id: '999' }); } catch (e) { if (isApiError(e, 'NOT_FOUND')) { /* e.status, e.requestId */ } }
await api.logout();
```

<!-- [2026-12-28 06:27 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 -->
Sessions refresh by themselves: `login` keeps the refresh token, an expired access token (or a 401) triggers one `core.auth.refresh` shared by every call in flight, and the call is retried with the same `Idempotency-Key`. Pass `onSession` to persist the new tokens, and `token` + `refreshToken` to resume a stored session. Outside this repo, install `@bizcity/web-shell` from the release tarball; React is only needed for the UI components.

The server must mount the OpenAPI document (`mountOpenApi`, or the server's `openapi` option). The same journey through the client, over real HTTP, runs in [`packages/platform/test/ob07-client-sdk.test.mjs`](../../packages/platform/test/ob07-client-sdk.test.mjs).
