# Tarball app: an Open Backend app in its own repository

<!-- [2026-12-28 05:12 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — Open Backend (formerly OpenSilk) -->

<!-- [2026-12-07 12:40 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — reference app for the Universal App Runner (English: release-facing, Q-UAR-1) -->

This is the smallest app that runs on the **released** Open Backend core (formerly OpenSilk). The repository holds a manifest and modules, nothing else. The core comes from release tarballs listed in `package.json`. No core files are copied in, no checkout of Open Backend is needed, and there is no Fastify setup to write.

```
package.json          @bizcity/server + @bizcity/module-sdk (release tarballs)
main.mjs              createServer(...) and start: the whole bootstrap
ops.mjs               deploy-time operations: migrate, install modules
modules.mjs           the static module list + the app's migration folder
modules/hello/        one module: bizcity.module.json + module.mjs (imports only @bizcity/module-sdk)
migrations/           the app's own SQL migrations, numbered from 0100 (the runner sorts core 00xx and app files together by name)
```

<!-- [2026-12-28 10:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2 — the quick start a new developer follows; packages/cli/scripts/measure-quickstart.mjs runs exactly this block (timed) and checks it against what `bizcity init` prints -->
## Quick start: `bizcity init`, no core checkout

From nothing to a signed-in owner and a first record, on one host with PostgreSQL. You need Node.js 22.12 or newer (with npm), `curl`, and an empty PostgreSQL 16 database whose login role can create roles. Replace `0.9.18` with the release you want. Run it in a POSIX shell (on PowerShell set `$env:DATABASE_URL = '…'` before `init` and `Remove-Item Env:DATABASE_URL` before step 5).

<!-- bizcity:quickstart:start -->
```bash
# 1–2. Create the app with the CLI of the release, given the empty database for this one command (init copies it into .env; nothing is exported):
#      this folder, core pinned to the same release, .env with fresh secrets (mode 600)
DATABASE_URL=postgres://owner:pass@127.0.0.1:5432/myapp npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v0.9.19/bizcity-cli-0.9.19.tgz bizcity init myapp
cd myapp

# 3. Install the core from the release tarballs
npm install

# 4. Deploy-time steps, as the login role: migrations (core + app, creates the runtime role), record the modules, first tenant + owner
node --env-file=.env ops.mjs migrate
node --env-file=.env ops.mjs install
node --env-file=.env ops.mjs bootstrap

# 5. Start as the runtime role (its own login, from .env.run). An exported DATABASE_URL would win over .env.run (--env-file never overrides the
#    environment) and log in as the owner, so drop it first. Prints READY <state> <address> (PORT=0 picks a free port; the line says which). Leave it running; use a second terminal below
unset DATABASE_URL
node --env-file=.env --env-file=.env.run main.mjs

# 6. Ready, then sign in as the owner (tenant, email and temporary password are in .owner-signin.txt) and change the password
curl http://127.0.0.1:4100/api/v1/system/health/ready
curl -X POST http://127.0.0.1:4100/api/v1/auth/login -H "content-type: application/json" -d '{"tenantCode":"main","email":"owner@main.local","password":"<from .owner-signin.txt>"}'
curl -X POST http://127.0.0.1:4100/api/v1/auth/change-password -H "authorization: Bearer <accessToken>" -H "content-type: application/json" -d '{"currentPassword":"<from .owner-signin.txt>","newPassword":"<your own>"}'
curl -X POST http://127.0.0.1:4100/api/v1/auth/login -H "content-type: application/json" -d '{"tenantCode":"main","email":"owner@main.local","password":"<your own>"}'

# 7. First record of the sample collection, then read it back
curl -X POST http://127.0.0.1:4100/api/v1/hello/notes -H "authorization: Bearer <new accessToken>" -H "idempotency-key: first-note-0001" -H "content-type: application/json" -d '{"title":"first note"}'
curl http://127.0.0.1:4100/api/v1/hello/notes -H "authorization: Bearer <new accessToken>"
```
<!-- bizcity:quickstart:end -->

<!-- [2026-12-29 11:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF05 — the same steps 3–5 as package.json scripts -->
Short form of steps 3–5 (release after 0.9.18): `npm install && npm run setup` runs the three `ops.mjs` lines, and `npm start` starts the server with `.env` + `.env.run`; both read those files only if they exist, so variables you export still win. <!-- [2026-12-31 02:10 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER --> In particular an exported `DATABASE_URL` wins over the runtime login in `.env.run`; `.env.run` also sets `DB_SET_ROLE`, so requests still run as the runtime role, but the login is then the owner and readiness reports `role` warn (`READY DEGRADED`). Run `unset DATABASE_URL` before starting.

The temporary password only allows change-password, me and logout, so step 6 changes it before step 7. `DATABASE_URL` logged in as a superuser gives `READY DEGRADED` (see below). Measured times of this exact path, cold and warm npm cache: [docs/receipts/OB09-R2-quickstart.md](https://github.com/hoanganh8389/open-backend/blob/main/docs/receipts/OB09-R2-quickstart.md).

<!-- [2026-12-28 05:07 PM Johnny Chu - Chu Hoàng Anh] LF-01 — one documented path to a running Lean preview on one host; same steps as packages/server AT-01 (last stage) -->
## Lean preview: one path, one host, PostgreSQL

<!-- [2026-12-28 06:04 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-01b — step 6 also shows the OpenAPI document (main.mjs sets openapi: true) -->

<!-- [2026-12-28 10:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2 — the same instance without `bizcity init` -->
The same instance without the CLI's `init`: you take this folder from the source archive and set the variables yourself. It is a **local preview**, not a production deployment. It uses only what is already released: this folder, the core tarballs of a GitHub Release, and the `bizcity` CLI from the same release.

You need Node.js 22.12 or newer, pnpm (tested with 11.17), `curl` + `tar`, and a PostgreSQL 16 you can create a database in. Replace `0.9.19` with the release you want; the folder's `package.json` pins the same version.

```bash
# 1. Get this folder from the release source archive (about 19 MB; nothing else is kept)
curl -sSL -o open-backend.tgz https://github.com/hoanganh8389/open-backend/archive/refs/tags/v0.9.19.tar.gz
tar -xzf open-backend.tgz open-backend-0.9.19/templates/tarball-app
mv open-backend-0.9.19/templates/tarball-app myapp && cd myapp

# 2. Install the core + the CLI from the release tarballs (run it in this folder, not inside another pnpm workspace)
pnpm install

# 3. Configure (an empty database; the login role must be able to create roles)
export DATABASE_URL=postgres://owner:pass@127.0.0.1:5432/myapp
export JWT_SECRET=<at least 16 random characters>
export NODE_ENV=production

# 4. Migrate (core + app) and create the runtime role; record the modules
APP_RUNTIME_ROLE=myapp_runtime pnpm run migrate
pnpm run install-modules

# 5. First tenant + owner, once (core 0.9.18 or newer): the sign-in goes to .owner-signin.txt (mode 600, git-ignored)
pnpm run bootstrap

# 6. Start: bootstrap again (stops if a migration is not applied), doctor (stops on a ✗ line), then the server
export DB_SET_ROLE=myapp_runtime
pnpm run up           # prints READY <state> <address>
curl http://127.0.0.1:4100/api/v1/system/health/ready
curl http://127.0.0.1:4100/api/v1/hello/ping
curl http://127.0.0.1:4100/api/v1/openapi.json   # OpenAPI 3.1 of what you may call (core 0.9.18 or newer)

# 7. Sign in as the owner (values from .owner-signin.txt); the temporary password only allows change-password, me and logout
curl -X POST http://127.0.0.1:4100/api/v1/auth/login -H "content-type: application/json" \
  -d '{"tenantCode":"main","email":"owner@main.local","password":"<from .owner-signin.txt>"}'
curl -X POST http://127.0.0.1:4100/api/v1/auth/change-password -H "authorization: Bearer <accessToken>" -H "content-type: application/json" \
  -d '{"currentPassword":"<from .owner-signin.txt>","newPassword":"<your own>"}'
curl http://127.0.0.1:4100/api/v1/modules -H "authorization: Bearer <new accessToken>"
```

What you should see, and what it means:

<!-- [2026-12-28 06:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — steps 5–6: bootstrap (first tenant + owner, local sign-in file) and up (bootstrap, doctor, start); nothing migrates by itself -->
- `bootstrap` never migrates: with a migration not applied it stops with `UAR_SCHEMA_PENDING` and the command to run. On a database with no tenant it creates the first one (`main`, or `TENANT_CODE`) and its owner `owner@main.local` with a temporary password, changed at the first sign-in. Run again, it only says the owner exists. It runs as the login role, never as `DB_SET_ROLE`.
<!-- [2026-12-28 06:45 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04a — step 7: sign-in routes of the core (main.mjs sets auth: true) -->
- Sign-in (step 7) uses the core's own routes (`main.mjs` sets `auth: true`; core 0.9.18 or newer): login, refresh, logout, me, change-password, password reset and invites. Self-signup stays off unless the tenant setting `bizcity.auth.self_signup` turns it on.
- `doctor` ends with `0 fail`. Two warnings are expected on a fresh copy: the README has no `bizcity:core-version` block (add the line `doctor` prints), and the Failure Ledger needs an open-backend checkout (`--core <dir>`), which a standalone app does not have.
<!-- [2026-12-30 06:54 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 J01 — stopgap (OB-L0 2026-12-30): DEGRADED + role=warn is expected on this path; the old "non-superuser owner role gives a clean READY" did not hold -->
<!-- [2026-12-30 08:22 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN — owner 2026-12-30 option 3: separate migrate and runtime logins replace the stopgap from the release after 0.9.18 -->
- `health/ready` returns `"status":"ready"`. **Up to 0.9.18 the state is `DEGRADED` with `"role":"warn"`, and that is expected.** Why: `migrate` creates the runtime role, so the login role of `DATABASE_URL` needs `CREATEROLE`; the check treats a login role with `CREATEROLE` (or superuser, or `BYPASSRLS`) as privileged, because a connection that `DB_SET_ROLE` switched down to the runtime role can switch back up with `RESET ROLE`. The app still serves requests, and row-level security applies to the runtime role. **From the release after 0.9.18, migrate and start use separate logins:** `bizcity init` generates a second password (`APP_RUNTIME_PASSWORD` in `.env`), `ops.mjs migrate` gives the runtime role `LOGIN` with it, and `.env.run` holds the runtime login as `DATABASE_URL`, so the server logs in as the non-privileged role and the state is `READY` with `"role":"pass"`. An app created before keeps `DB_SET_ROLE` and the warning, and still starts; to switch, add `APP_RUNTIME_PASSWORD` (24–128 letters or digits) to `.env`, run migrate, then put `DATABASE_URL` with that user and password in `.env.run` and keep `DB_SET_ROLE` there (with the runtime login it is `SET ROLE` to itself, no change; if an exported `DATABASE_URL` wins over `.env.run`, requests still run as the runtime role). Without either, the check is `fail` in production.
- `start` never migrates. After you change a module or add a migration, run step 4 again before starting.

<!-- [2026-12-29 11:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — one database, many tenants; limited users from the command line (OB-L0 2026-12-29 Q1–Q3) -->
### More tenants and limited users (core newer than 0.9.18)

One database holds many tenants: row-level security keeps each tenant's rows apart. Both commands run with the migration role at deploy time, stop with `UAR_SCHEMA_PENDING` while a migration is not applied, and write one audit row each. Neither is an action, an HTTP route or an MCP tool.

```bash
# a second tenant and its owner; the sign-in goes to .owner-signin-shop-b.txt (mode 600 where the OS supports it, git-ignored); the same code again is refused
node --env-file=.env ops.mjs tenant add shop-b --name "Shop B" --owner-email owner@shop-b.example
# a user with a limited role (roles.mjs registers viewer = documents:read); the sign-in goes to .user-signin-main-<email>.txt
node --env-file=.env ops.mjs user add main clerk@main.example --role viewer
```

- The password is never printed: only the file path is. It is temporary and must be changed at the first sign-in.
- `user add` refuses `owner`, `admin` and any role holding `users:write` or `roles:write`. The owner invites administrators in the app.
- Add your own roles in `roles.mjs`. A site per tenant (one WordPress site per tenant, through the site provisioner) stays a separate option and is not what these commands do.

<!-- [2026-12-28 06:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — external JS / HTTP consumer through the OB07 client -->
### Call it from JavaScript

`modules/hello` has one sample collection, `hello.note` (`/api/v1/hello/notes`): a `defineEntity` plus the table in `migrations/0101_hello_note.sql`. The core generates list · get · create · update · archive, each with a permission check (`documents:read` / `documents:write`), input validation, `Idempotency-Key` and tenant isolation. Replace it with your own collection.

<!-- [2026-12-31 03:08 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 — hello.note.secret: a protected field -->
`hello.note` also has one protected field, `secret` (`sensitive: true`, table column added by `migrations/0102_hello_note_secret.sql`). A caller with `documents:write` (the owner, or an API key with `hello:write`) reads and writes it. A caller who can only read sees it masked in list and get, and a write to it answers 403. Mark any field of your own that way: the core does the masking, your module adds no code.

<!-- [2026-12-31 04:20 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — hello.note.unit: notes per org unit (access.place.orgUnit) -->
#### Notes per unit

Each note can sit at one **org unit** (`unit`, column added by `migrations/0103_hello_note_unit.sql`). A role given for a unit sees and writes only the notes of that unit and of the units under it; a role over the whole tenant (the owner) sees every note. A note with no unit, or with a unit id the tree does not know, is seen only by people whose right covers the whole tenant. This needs a core newer than 0.9.18; an older core ignores `unit` and every reader sees every note.

<!-- [2026-12-31 05:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — khuôn có cây đơn vị qua @bizcity/server/org-units -->
The unit ids come from a **unit tree**. The core asks the tree through its `masterdata` port. This template loads one: `modules.mjs` imports `orgUnits()` from `@bizcity/server/org-units` (the organization part of the common catalog, re-exported by the server package), adds its migrations (tables `cc_org_units` and the catalog core) to `migrations`, and `main.mjs` mounts its `catalog.org-unit.*` actions. The catalog records this install as the owner of its data under the install code `BIZCITY_INSTANCE` (default `tarball-app`); give each install its own code. On a core without that subpath (0.9.18 and older) the template runs without a tree: a person whose only right is a role given for a unit is refused (fail closed), and the owner keeps working. Units and unit roles:

```sh
# 1. units: a legal entity, then branches or departments under it (catalog.org-unit.create, permission catalog:write)
curl -s -X POST "$BASE/api/v1/catalog/org-unit" -H "authorization: Bearer $OWNER" -H 'content-type: application/json' \
  -H 'idempotency-key: unit-root-0001' -d '{"kind":"legal_entity","code":"CO","name":"Company"}'
curl -s -X POST "$BASE/api/v1/catalog/org-unit" -H "authorization: Bearer $OWNER" -H 'content-type: application/json' \
  -H 'idempotency-key: unit-a-0001' -d '{"kind":"branch","code":"A","name":"Branch A","parent_id":"<id of CO>"}'
# 2. a person whose main role is "member" (no rights of its own, roles.mjs), then "viewer" for branch A only
curl -s -X POST "$BASE/api/v1/users/<user id>/roles" -H "authorization: Bearer $OWNER" -H 'content-type: application/json' \
  -H 'idempotency-key: role-a-0001' -d '{"role":"viewer","scope":{"type":"org_unit","id":"<id of A>"},"reason":"reads the notes of branch A"}'
# 3. a note at branch A: that person lists and reads it; a note at another branch answers 403 (or 404) for them
curl -s -X POST "$BASE/api/v1/hello/notes" -H "authorization: Bearer $OWNER" -H 'content-type: application/json' \
  -H 'idempotency-key: note-a-0001' -d '{"title":"for A","unit":"<id of A>"}'
```

The core refuses a role for a unit id the tree does not have (404). The protected `secret` field keeps its rule: a person who can only read sees it masked.

Any program can use it over HTTP. With the JS / TS client of the release (`@bizcity/web-shell/api-client`, no React needed), which reads the routes from `/api/v1/openapi.json`:

```js
import { createClient, isApiError } from '@bizcity/web-shell/api-client';

const api = createClient({ base: 'http://127.0.0.1:4100' });
await api.login({ tenantCode: 'main', email: 'owner@main.local', password });   // after the first password change
const note = await api.call('hello.note.create', { title: 'Hi' }, { idempotencyKey: 'note-0001' }); // resend the same key to retry safely
const page = await api.list('hello.note.list', { limit: 20 });                                    // { items, nextCursor }
for await (const n of api.listAll('hello.note.list', { limit: 50 })) console.log(n.title);
await api.logout();
```

The same steps run as a script in the open-backend repository, `examples/lean-client/run.mjs` (`BASE`, `TENANT`, `EMAIL`, `PASSWORD` from the environment), and in its automated test against this template. Core newer than 0.9.18.

On Windows PowerShell, set the variables with `$env:NAME = 'value'` instead of `export`, and `APP_RUNTIME_ROLE=… pnpm run migrate` becomes two commands.

<!-- [2026-12-31 03:15 AM Johnny Chu - Chu Hoàng Anh] OB07-R2 — typed calls; the ob07-r2-client-types test of the server package runs this command against the template and type-checks a consumer -->
<!-- [2026-12-31 04:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-341 — stamp above names the test without its monorepo path (AT-01: a template never names core paths) -->
#### Typed calls from TypeScript (release after 0.9.18)

Write the types of your app's actions once from its OpenAPI document, then give them to the client: TypeScript then rejects an unknown action id, a missing or misspelt input field, and a wrong use of the output, before the program runs.

<!-- [2027-01-02 10:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — an app installed with pnpm install runs the CLI with pnpm exec: on Windows, npx of npm 11.21.3 does not find a pnpm-installed CLI -->
Installed with `npm install` (the quick start):

<!-- bizcity:client-types -->
```bash
# a session token (or BIZCITY_API_KEY) that can call the actions your program uses: the document lists only what its reader may call
export BIZCITY_TOKEN=<accessToken>
npx bizcity client types --url http://127.0.0.1:4100 --out actions.ts
unset BIZCITY_TOKEN
```

Installed with `pnpm install` (the source archive, Run it): the same with `pnpm exec bizcity`. On Windows, `npx` of npm 11.21.3 does not find a CLI that pnpm installed.

<!-- bizcity:client-types-pnpm -->
```bash
export BIZCITY_TOKEN=<accessToken>
pnpm exec bizcity client types --url http://127.0.0.1:4100 --out actions.ts
unset BIZCITY_TOKEN
```

```ts
import { createClient } from '@bizcity/web-shell/api-client';
import type { Actions } from './actions.js';

const api = createClient<Actions>({ base: 'http://127.0.0.1:4100' });
const note = await api.call('hello.note.create', { title: 'Hi' });   // { titel: 'Hi' } or 'hello.notes.create' does not compile
const page = await api.list('hello.note.list', { limit: 20 });       // page.items: rows of hello.note
```

The file holds types only (`Actions`: action id ⇒ `{ input; output }`), never the URL, the token or a key; commit it, and run the command again after the actions change. `--from openapi.json` reads a saved document instead. Without the type argument the client is untyped, as above.

<!-- [2026-12-31 12:30 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 (J04) — a program with a scoped API key, no password and no admin secret; the block below is run as is by the open-backend test fr05-api-key-guide -->
### Call it from a program with a scoped API key

A person signs in with a password; a program (a script, an import, another service) gets an **API key** instead. The key carries scopes, never more than the person who created it holds, and it can be revoked. `roles.mjs` registers one scope for the sample collection, `hello:write` (`documents:read` + `documents:write`, the permissions of `hello.note`). Core newer than 0.9.18.

Set `BASE` (for example `http://127.0.0.1:4100`), `EMAIL` and `PASSWORD` (the owner, after the first password change). `node` reads the JSON answers, so nothing else is needed:

<!-- bizcity:api-key-guide -->
```bash
# 1. the owner signs in and creates a key with the scope hello:write; the answer shows the key ONCE (store it in your secret store)
TOKEN=$(curl -s -X POST "$BASE/api/v1/auth/login" -H 'content-type: application/json' \
  -d "{\"tenantCode\":\"main\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken')
KEY=$(curl -s -X POST "$BASE/api/v1/api-keys" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -H "idempotency-key: notes-key-$(date +%s)" -d '{"name":"notes importer","scopes":["hello:write"]}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.key')
# 2. the program uses only the key (x-api-key): create a note, then list notes
curl -s -X POST "$BASE/api/v1/hello/notes" -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -H "idempotency-key: note-$(date +%s)" -d '{"title":"From a program"}'
curl -s "$BASE/api/v1/hello/notes?limit=20" -H "x-api-key: $KEY"
# 3. outside its scope is refused: a key cannot manage keys, users or roles (prints 403)
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/api/v1/api-keys" -H "x-api-key: $KEY"
```

- The server keeps only a hash and a short prefix of the key. The list (`GET /api/v1/api-keys`, signed in) never shows it again, and the server log masks the `x-api-key` header.
- Resend the same `idempotency-key` to retry a create safely.
- To rotate: create a new key, switch the program, then `DELETE /api/v1/api-keys/<id>` the old one. A revoked or expired key answers `401`.
- Add scopes for your own collections next to `hello:write` in `roles.mjs`. The full guide is `docs/guides/API-KEYS.md` in the open-backend repository.

<!-- [2026-12-28 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the console served by the server (main.mjs sets console: true) -->
### Open the console

<!-- [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: admin only, hidden for everyone else -->
With the server up, open `http://127.0.0.1:4100/signin/` and sign in as the owner; the owner is taken to `/console/`. Core newer than 0.9.18. Only a role with `devtools:read` gets the console (in this template: the owner). For anyone else `/console/` answers the same 404 as a server without a console, and the sign-in page shows nothing more. You can see:

- **Collections**: every `defineEntity` you may read. **Records** opens the list, form and detail of a collection that has a `defineScreen`; `hello.note` has one.
- **Schema** and **Rules** of each collection, read only. The schema is code plus a migration, so it is not edited in the browser.
- **Modules**: what the instance runs. An owner can switch a module off or on for the tenant and must give a reason.
- **Inspector** (Bàn soi) at the bottom: recent requests, their SQL and events. Development runs `INSPECTOR=dev`; in production `main.mjs` sets `INSPECTOR=sampled` (the core refuses `dev` there). Set `INSPECTOR=off` to turn it off.

The console is static files shipped inside `@bizcity/server`. It calls only the public API routes, with the session of the person signed in, and the server checks every call. It has no admin key and no service key. Each screen shows only what that person may see. `createServer({ console: { path: '/admin/' } })` serves it under another path, `signinPath` moves the sign-in page and `permission` picks the permission that opens it; leaving `console` out serves nothing.

## Start a business repository from it

<!-- [2026-12-13 02:41 AM Johnny Chu - Chu Hoàng Anh] BAS-09 — one INIT path: this folder is the runtime, the starter command adds the documents -->

This folder is the runtime half. The other half is a set of documents: canon, architecture, domain model, business spec, capability map, acceptance, contributing guide. They come from one command, `opensilk.mjs starter`, run by the [`opensilk-init`](https://github.com/hoanganh8389/opensilk-agent-kit) skill. It pins its sources and never overwrites a file you already have.

1. Copy this folder into the new repository.
2. Ask your coding agent to use `opensilk-init`, or run `fetch` then `starter` from a kit yourself.
3. Write `docs/BUSINESS-SPEC.md` with one worked example in numbers, then replace `modules/hello/`.

None of this needs an account, and the app runs without the documents.

## Run it

```bash
pnpm install
export DATABASE_URL=postgres://owner:pass@localhost:5432/myapp JWT_SECRET=<at least 16 random characters> NODE_ENV=production
node ops.mjs migrate     # core + app migrations, with the migration (owner) role
node ops.mjs install     # records each module's version and code hash in module_registry
node main.mjs            # GET /api/v1/hello/ping → { ok: true, module: "hello" }
```

The runner never migrates or installs at start. In production:

- it refuses to start when a module is not installed, or its code changed since install;
- it refuses module code that reaches outside the app folder (`root`, UAR-AT-05).

`pnpm-workspace.yaml` sets `blockExoticSubdeps: false`. The core packages on a GitHub Release depend on each other by release URL, and pnpm 11 blocks URL sub-dependencies by default, so without it `pnpm install` fails with `ERR_PNPM_EXOTIC_SUBDEP`. The setting applies to this app folder only. Verify the downloaded tarballs against the release's `SHA256SUMS`, or run `node tools/kiem-ban-phat-hanh.mjs <folder>` from an Open Backend checkout on a release folder.

<!-- [2026-12-26 02:00 PM Johnny Chu - Chu Hoàng Anh] VTP — tài liệu cho app ngoài (LANES §6 chủ → R · T, 2026-12-07) -->
Do not run `pnpm install --ignore-workspace` here. That flag also skips `pnpm-workspace.yaml`, so `blockExoticSubdeps: false` is not applied and the install fails with `ERR_PNPM_EXOTIC_SUBDEP` (seen with pnpm 11.17). If the app sits inside another pnpm workspace, move it out, or copy the setting into that workspace's `pnpm-workspace.yaml`.

The core writes run logs, attachments and evidence seals under `DATA_DIR` (default `./data`, relative to where you start the app). Keep it out of git: the folder's `.gitignore` lists `node_modules/`, `data/` and `.owner-signin.txt`. In production, set `DATA_DIR` to a folder that survives deploys and is backed up.

Add a module by creating `modules/<key>/`, adding one import line in `modules.mjs`, and running `node ops.mjs install` again.

<!-- [2026-12-28 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-05 -->
A module someone else packed (`bizcity module pack`) needs no import line. With a core 0.9.18 or newer:

```bash
pnpm exec bizcity module install ./greet-pack   # verified first, unpacked into modules/greet, recorded in module-artifacts.lock.json
```

`allModules()` in `modules.mjs` adds every packed module to the static list, and `main.mjs`, `ops.mjs install` and `bizcity doctor` use it. Before importing a packed module it checks that the folder still has the code digest recorded in the lock. A folder edited after install is not loaded: start prints one line naming the module, and `ops.mjs install` and doctor fail. Commit `module-artifacts.lock.json` and the unpacked folder together. With no lock file the app runs on its static list.

<!-- [2026-12-31 01:05 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 -->
On a core newer than 0.9.18 the console's Modules screen shows each module as static or packed (short digest and lock date), and lists the modules that are in the lock but were not loaded, with the reason and the reinstall command. `main.mjs` passes the skipped list to `createServer` (`skippedModules`) for that.

## Run it in containers (Docker Compose)

<!-- [2026-12-28 10:11 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 -->
`Dockerfile` and `compose.yaml` run the app and PostgreSQL 16 on one host.
<!-- [2026-12-30 11:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE -->

```bash
cp .env.example .env          # then replace every value; .env stays out of git
# a value still starting with replace-with stops setup and app when NODE_ENV=production (the image sets it)
docker compose up -d --build  # db → setup (migrate · install · bootstrap, once) → app
docker compose run --rm setup cat /run/setup/owner-signin.txt   # first owner's one-time sign-in
curl -s http://127.0.0.1:4100/api/v1/system/health/ready
```

- **Image.** Two stages. The runtime stage runs as the non-root `node` user and has no pnpm. Secrets are not baked in: `DATABASE_URL` and `JWT_SECRET` come from the environment at run time. `HEALTHCHECK` calls the core readiness route.
- **setup** is a one-shot service that uses the database owner (migration) role. It applies migrations, records the modules, and creates the first tenant and owner once. It writes the sign-in file to the `setup` volume. Running it again changes nothing.
- **app** (release after 0.9.18; the core of 0.9.18 and earlier ignores `APP_RUNTIME_PASSWORD`, so leave it out there) logs in as `APP_RUNTIME_ROLE`, the role migrate created, with its own password `APP_RUNTIME_PASSWORD` from `.env` (24–128 random letters or digits; the line ships commented out in `.env.example`, so uncomment it and set a value); setup's migrate gives the role that login. The app never receives the owner password, and the readiness `role` check is `pass`. <!-- [2026-12-30 11:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE --> An `.env` from before, without `APP_RUNTIME_PASSWORD`, still starts the old way: the owner login with `DB_SET_ROLE` = `APP_RUNTIME_ROLE`, and the `role` check warns. To switch, add the line and run `docker compose up -d`; setup runs migrate again and the app restarts with the runtime login. The app starts only after setup succeeds, and listens on `127.0.0.1:${APP_PORT}` of the host. To serve outside the host, put a reverse proxy with TLS in front rather than changing `APP_BIND`.
- <!-- [2026-12-31 03:28 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 6 --> **Behind a reverse proxy (TLS).** Serve the app to the outside through a proxy that terminates TLS (nginx, Caddy…) and sends to `127.0.0.1:${APP_PORT}`. Then tell the app the proxy's address with `BIZCITY_TRUSTED_PROXIES` in `.env` (compose passes it to the app). Without it every client looks like the proxy:
  - one login throttle and one rate-limit budget for all clients, so one person can lock sign-in for everyone;
  - the session list shows the proxy's address.

  It lists exact IPs, or IPv4 ranges of /8 or narrower (a "trust everyone" value is refused at start). X-Forwarded-For is believed only from those addresses; the app ignores X-Forwarded-Proto and X-Forwarded-Host. With Docker's default userland proxy, a proxy on the host that reaches the published port arrives at the app from the compose network's gateway, not from 127.0.0.1. Its address is `docker network inspect myapp_default --format '{{(index .IPAM.Config 0).Gateway}}'` (replace `myapp` with the compose project name, which is the folder name unless `COMPOSE_PROJECT_NAME` is set). Check it after a restart: the session list of a user in the console (Users, then one user) should show the client's address prefix, not the gateway's. Any process on the host that reaches the published port counts as the proxy. The refresh and console cookies are always `Secure`, so browsers keep them only over HTTPS (or on localhost).
- **Data** lives in named volumes: `pgdata` for the database, `appdata` for `DATA_DIR` (run logs and attachments), and `setup` for the sign-in file. `docker compose down` keeps them; `docker compose down -v` deletes them. Back up `pgdata` with `pg_dump` (or `bizcity instance backup`), not by copying the volume while it runs.
- **Upgrading.** Change the core version in `package.json`, then run `docker compose up -d --build`. setup runs again and applies the new migrations before the app starts.
- **Limits of this profile.** setup logs in as the Postgres superuser that the image creates; the app does not, once `APP_RUNTIME_PASSWORD` is set (without it the `role` check warns, as above). This profile is one host. It has no replication, and nothing here sets a service objective (see the TODO table in `docs/guides/COMPOSE.md` of Open Backend).

The real-stack test (`ob15-compose.test.mjs` in the server package of the Open Backend repository) checks this profile end to end:

1. Build the image and bring the stack up, then wait for healthy.
2. Check that the port is bound to 127.0.0.1 only, and that the image runs as a non-root user with no secrets inside.
3. Sign in as the first owner and change the temporary password.
4. Create, read, update and archive a note.
5. Run `down` and then `up`. The note and the new password are still there.

## Back up and restore

<!-- [2026-12-31 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L2 BACKUP-GUIDE — local install: instance backup / check / verify / restore with the prerequisite; compose: raw pg_dump stopgap (owner decision pending on a backup service). The three marked blocks are run as written by the open-backend test backup-guide -->
The CLI of the release backs up, checks and restores one app database. Run the commands from the app folder.

### Prerequisite: PostgreSQL client tools of the server's major version

`bizcity instance backup | verify | restore` call `pg_dump` and `pg_restore`, which are not part of Node.js. Without them a command stops
with `UAR_STATE … pg_dump failed` and the hint *Install the PostgreSQL client tools (same major version as the server)*; the
`node:24-bookworm` image, for example, has none. The tools must be the server's major version or newer (`bizcity doctor` prints the server
version on its *PostgreSQL reachable* line). On Debian or Ubuntu, from the PostgreSQL project's own packages (here for a PostgreSQL 16 server):

<!-- bizcity:pg-client-debian -->
```bash
sudo apt-get update && sudo apt-get install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt-get install -y postgresql-client-16
pg_dump --version
```

On macOS: `brew install postgresql@16` (then add its `bin` folder to `PATH`). On Windows: the EnterpriseDB installer with only
"Command Line Tools" selected. The distribution's default `postgresql-client` may be an older major than the server and then fails.

### Back up, check, verify

`.env` holds `DATABASE_URL` and `APP_RUNTIME_ROLE` (see Run it). `BACKUP_ADMIN_URL` is a login allowed to `CREATE DATABASE`, used only for
the scratch copy of `verify`; it can be the same as `DATABASE_URL` when that login may create databases.

<!-- [2027-01-02 10:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — an app installed with pnpm install runs the CLI with pnpm exec: on Windows, npx of npm 11.21.3 does not find a pnpm-installed CLI -->
The commands below are for an app installed with `npm install`. Installed with `pnpm install`: run each `npx bizcity …` line as `pnpm exec bizcity …` (on Windows, `npx` of npm 11.21.3 does not find a CLI that pnpm installed).

<!-- bizcity:backup-guide -->
```bash
set -a; . ./.env; set +a
# a dump of one snapshot (the app may keep writing) + .manifest.json: release, schema fingerprints, row counts, sha256; keeps the newest 14
npx bizcity instance backup
# no database needed: the manifest is readable, the dump is complete and its sha256 matches
npx bizcity instance check --latest
# restore the newest backup into a NEW scratch database, compare schema and row counts, then drop it; the running database is not touched
npx bizcity instance verify --latest --admin-url "$BACKUP_ADMIN_URL"
unset DATABASE_URL   # .env is exported above; an exported owner URL would win over .env.run when you start the server
```

- A dump changed after it was written fails `check`, `verify` and `restore`: its sha256 no longer matches the manifest. The manifest is not
  signed; keep backups where only you can write.
- `--dir`, `--keep` and `--prefix` (or `package.json` `"bizcity": { "backup": { … } }`) change the folder, how many are kept and the name.
  `"verify": "<command>"` there runs your own check on the scratch copy, with `DATABASE_URL` pointing at it.

### Restore into a new database

`restore` only writes into an **empty** database of the same release (otherwise `UAR_ARTIFACT_MISMATCH`; `--allow-other-artifact` overrides
it). It checks the sha256, restores without owners and grants of the old host, then compares schema and row counts with the manifest.
Afterwards `migrate` gives the runtime role its grants again; until then requests answer 503 `RUNTIME_ROLE_NO_GRANTS`.

<!-- [2027-01-02 10:05 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-436 — an app installed with pnpm install runs the CLI with pnpm exec: on Windows, npx of npm 11.21.3 does not find a pnpm-installed CLI -->
The commands below are for an app installed with `npm install`. Installed with `pnpm install`: run each `npx bizcity …` line as `pnpm exec bizcity …` (on Windows, `npx` of npm 11.21.3 does not find a CLI that pnpm installed).

<!-- bizcity:restore-guide -->
```bash
set -a; . ./.env; set +a
FILE=$(ls -t backups/*.dump | head -1)
OWNER=$(node -p 'new URL(process.env.DATABASE_URL).username')
psql "$BACKUP_ADMIN_URL" -c "CREATE DATABASE myapp_restored OWNER \"$OWNER\""
RESTORED_URL=$(node -p 'const u = new URL(process.env.DATABASE_URL); u.pathname = "/myapp_restored"; u.href')
DATABASE_URL="$RESTORED_URL" npx bizcity instance restore "$FILE"
DATABASE_URL="$RESTORED_URL" node ops.mjs migrate
unset DATABASE_URL   # .env is exported above; an exported owner URL would win over .env.run when you start the server
```

Point `DATABASE_URL` (and `.env.run`) at the restored database and start the app. `--jobs N` restores a large dump in parallel.

### In containers (Docker Compose): the `backup` service

<!-- [2026-12-31 07:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP (backup option B) — the same CLI flow as above, from a backup image of the release (the CLI + PostgreSQL client tools of the server's major); replaces the raw pg_dump stopgap. Both blocks are run as written by the open-backend test backup-guide -->

`compose.yaml` has a `backup` service in the `backup` profile, so `docker compose up` never starts it. Its image (the Dockerfile stage
`backup`) carries the CLI and the PostgreSQL client tools of the compose server's major version; the app image stays without them. It logs
in as the migration role, because a backup reads every tenant's rows, and keeps the backups in the named volume `backups`
(`down -v` deletes it). The first `run` builds the image.

<!-- bizcity:compose-backup-guide -->
```bash
# a dump of one snapshot + .manifest.json (release, schema fingerprints, row counts, sha256); keeps the newest 14
docker compose run --rm backup instance backup
# the dump is complete and its sha256 matches the manifest
docker compose run --rm backup instance check --latest
# restore the newest backup into a NEW scratch database, compare schema and row counts, then drop it
docker compose run --rm backup instance verify --latest
```

Keep a copy off the host, for example `docker compose run --rm --entrypoint sh backup -c 'tar -C backups -cf - .' > backups.tar`.
To restore, create an empty database, restore the newest backup into it, then run `migrate` on it so the runtime role gets its grants:

<!-- bizcity:compose-restore-guide -->
```bash
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" myapp_restored'
docker compose run --rm --entrypoint sh backup -c 'F=$(ls -t backups/*.dump | head -1); DATABASE_URL="${DATABASE_URL%/*}/myapp_restored" node_modules/.bin/bizcity instance restore "$F"'
docker compose run --rm setup sh -c 'DATABASE_URL="${DATABASE_URL%/*}/myapp_restored" node ops.mjs migrate'
```

Then point `POSTGRES_DB` in `.env` at `myapp_restored` and `docker compose up -d` again.

## Runtime role and idempotency

<!-- [2026-12-12 02:55 PM Johnny Chu - Chu Hoàng Anh] BAS-05 — pilot findings 9 and 10: the two role variables and the key length -->

Run the app as a database role that cannot bypass row-level security. Two variables carry the **same role name**, and both are needed:

| Variable | Read by | What it does |
|---|---|---|
| `APP_RUNTIME_ROLE` | `node ops.mjs migrate` | creates the runtime role and grants it what the app needs |
| `DB_SET_ROLE` | `node main.mjs` | switches each database connection to that role |

```bash
APP_RUNTIME_ROLE=myapp_runtime node ops.mjs migrate
DB_SET_ROLE=myapp_runtime node main.mjs
```

Setting only one of them leaves the app degraded or failing on the database. Without `DB_SET_ROLE` the app runs as the login role; if that role is a superuser, row-level security is bypassed.

When a write action asks for an `Idempotency-Key` header, the key must be **8 to 128 characters**. Use one key per intended operation and send the same key when you retry it.

## Optional: signed work receipts for AI agents

<!-- [2026-12-12 09:53 PM Johnny Chu - Chu Hoàng Anh] MAT-10c — optional open-agent bridge (PHASE-007 in bizcity-platform) -->

[open-agent](https://github.com/hoanganh8389/open-agent) lets the AI agent working on your app sign what it did. The app does not depend on it: nothing is added to `package.json`, nothing runs with the app, and there is no account or telemetry. It is experimental.

```bash
git clone https://github.com/hoanganh8389/open-agent ../open-agent
git -C ../open-agent checkout 51f5ed106edec4693ffc8a070454631a7a9ac7d2   # 0.1.1
node ../open-agent/bin/open-agent.mjs init      # find or create the agent of this machine
node ../open-agent/bin/open-agent.mjs doctor    # what works here, what is missing
```

To list your public repository in Bizcity Open Library, run `share on`, commit `.bizcity/open-agent.json` to the default branch and add the topic `opensilk`. If your `.gitignore` hides `.bizcity/`, `doctor` says so and shows the three lines that fix it.

## Tests

<!-- [2026-12-16 01:00 PM Johnny Chu - Chu Hoàng Anh] UIU-08 — the app's own test travels with the copy; the core's checks of this template stay in open-silk -->

`pnpm test` runs `test/`: one check with no database and no core import (each module folder has a manifest named after it and is listed in `modules.mjs`; app migrations start at 0100). Add your business tests there.

The core checks this template in the Open Backend repository, not in your copy (UAR acceptance AT-01, AT-33, AT-34): it packs the current core, installs this app outside the repository with `pnpm install --offline`, and runs every step above on an empty Postgres database.

## Languages

<!-- [2026-12-14 08:43 PM Johnny Chu - Chu Hoàng Anh] KHUNG-I18N-4 — pointer -->

Declare your own text in Vietnamese and English with the core's `defineMessages`; the framework text is already there. [How, and what is not translated yet](https://github.com/hoanganh8389/open-backend/blob/main/docs/guides/I18N.md).

## Lint

<!-- [2026-12-14 11:09 PM Johnny Chu - Chu Hoàng Anh] LINT-12 -->

This app starts with [Open Backend Lint](https://github.com/hoanganh8389/open-backend/blob/main/docs/guides/LINT.md): five rules, warnings only, no findings at the start. Keep [bizcity-platform](https://github.com/hoanganh8389/bizcity-platform) and an Open Backend checkout (after `pnpm install`) next to the app, then run this before each pull request:

```bash
node ../bizcity-platform/tools/lint.mjs check --repo . --changed origin/main
```

If you copied this folder by hand, set `repo` in `bizcity.lint.json` to your repository name.
