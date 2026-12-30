# Open Backend console: shots of the built screens (OB08-R2)

<!-- [2026-12-28 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — bằng chứng trình duyệt của màn ĐÃ DỰNG, đặt cạnh khung mockup đã duyệt (docs/ui/mockup-src/console.html, o1…o8) -->

These screenshots show the console as it is built. Compare each one with the mockup frame of the same number in `docs/ui/mockup-src/console.html`, which the owner approved on 2026-12-28 (PR #1092). The design document is `docs/ui/CONSOLE.md` in the same PR.

**How the shots were made.** `packages/server/test/fixtures/console-shots.mjs` builds a fresh test database with a sample app:

- `obc.note`, a collection with a screen;
- `obc.tag`, a collection without a screen;
- an owner, an owner who still has a temporary password, and a reader who has no permission.

The script then drives headless Edge through the DevTools protocol:

- sign-in goes through the real form, and no token is put in a URL;
- the desktop window is 1400 × 900;
- the phone screen is 390 × 820.

Run it again with:

```bash
TEST_DATABASE_URL=postgres://… node packages/server/test/fixtures/console-shots.mjs docs/ui/console-shots
```

<!-- [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — owner 2026-12-28: console + inspector for the highest role only; o7-2 / o7-3 now show what a non-admin gets -->

**Who sees the console (Q3, owner 2026-12-28).** Only a role with `devtools:read` (the owner role in the sample). The reader in the sample signs in and is not shown the console at all.

| Frame | Shot | What it shows | Automated check |
|---|---|---|---|
| o1 ① | `o1-1-sign-in.png` | web-shell `SignInScreen` on the neutral page `/signin/` (it does not name the console) | `ob08-console.test.mjs` signs in on real Postgres; "the sign-in page is neutral" |
| o1 ② | `o1-2-change-password.png` | temporary password ⇒ `ChangePasswordScreen` before anything else | me and change-password go to their fixed routes |
| o1 ③ | (no shot) | console off ⇒ nothing under `/console/` | test "console off" (401 / 404, no HTML) |
| o2 | `o2-collections.png` | collections from `GET /api/v1/meta/entities`. **Rows**: one read of the list route with `count=estimate&limit=1` (exact when small, `~N` planner estimate, `≥ N` capped; `—` when the list gives no count) <!-- [2026-12-29 02:35 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b --> . **Records** is locked with a reason when the collection has no screen | rows: `collectionRows`, `countCell` (model test) |
| o3 | `o3-records-new.png`, `o3-records-list.png` | web-shell `ScreenRenderer`: form sheet, then the list with the new record | create through `POST /api/v1/obc/notes` with an `Idempotency-Key` |
| o4 | `o4-schema.png` | fields and the actions with their routes, from `/api/v1/openapi.json`. Read only | `schemaRows`: a route you may not call shows as "not callable by you" |
| o5 | `o5-rules.png` | the permission each action needs, whether you hold it, and one column per active role from `GET /api/v1/roles/effective` (✓ granted · ✗ not held · ✗ + rule when a Deny rule blocks it; read only). Without that route only the You column shows, with the reason. Tenant isolation always on | `ruleRows`, `roleColumns` |
| o6 | `o6-modules.png` | `GET /api/v1/modules`: version, installed, state, on / off for this tenant, and **Disable…** with a reason | the server refuses a reason shorter than 3 characters |
| o7 | `o7-1-no-screen.png`, `o7-2-non-admin-signed-in.png`, `o7-3-non-admin-console-404.png` | collection with no screen · a non-admin signs in and sees nothing more · the same person opening `/console/` gets the core's 404, as with the console off | test "not shown": guest, non-admin, forged and stale pass, every console file, same answer as console off |
| o9 | `o9-inspector-bar.png` | the inspector bar (Bàn soi) at the bottom of the console, for the owner (`INSPECTOR=dev` in the shot) | test "inspector": owner reads `core.inspect.*`, non-admin 403, guest 401 |
| o8 | `o8-1-phone-collections.png`, `o8-2-phone-records.png` | phone: the menu becomes a row, tables become cards, buttons are 44 px | — |

## Still open

- **Language.** The web-shell words follow the console language (English by default, Vietnamese with the header button). A few labels come already worded from the server's screen metadata, in the caller's locale. Example: the "+ Thêm note" button, because the sample tenant has no locale set.
- **Not mounted on a Lean instance:** Settings. That screen says which core actions it needs. <!-- [2026-12-31 02:22 AM Johnny Chu - Chu Hoàng Anh] OB-L4 console Roles --> Roles is mounted too (the web-shell Roles screen on `core.roles.*`, step-up asked in a sheet); no screenshot of it yet.
- <!-- [2026-12-31 02:04 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users --> Users is mounted since LF-04 (the web-shell Users screen on `core.users.*`); no screenshot of it yet.
- **Not shown on screen:**
  - G2: a record count;
  - G3: the name of the row-level security policy.

  Both are left out, as in the mockup.
