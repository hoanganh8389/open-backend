# LF-11 — M4 on one host: what proves it today

<!-- [2026-12-31 01:37 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 — matrix, slice 1 (OB-L0 2026-12-31) -->

LF-11 (P2, OB-L4) asks for **backup / restore / upgrade / fault / security / load on one host** (Lean, one app process + one PostgreSQL).

This page lists, for each area, the test that backs it and what it does not cover. A row says only what a test checks. It makes no claim about time or size unless the evidence file next to it measured it.

- **covered**: a test checks the behaviour end to end on real PostgreSQL. It passes in the board evidence (`docs/backend-maturity/evidence.json`) or in the PR that added it.
- **partial**: some of the area is tested and the rest is named below.
- **missing**: nothing tests it yet.

| Area | Status | Backed by | Not covered yet |
|---|---|---|---|
| Backup | covered | `packages/cli/test/backup-cli.test.mjs` (`instance backup / check / verify`, a tampered file ⇒ `UAR_BACKUP_INVALID`), `packages/server/test/lean05-restart-restore.test.mjs` (gate LEAN-05) | scheduled backups. RPO is an owner-approved target (one export every 24 h, [OB15-SLO-RTO-RPO.md](OB15-SLO-RTO-RPO.md)), not something the core runs |
| Restore | partial | `packages/platform/test/at20-drill-restore.test.mjs` (restore into an isolated database, fingerprints compared), `packages/server/test/lean05-restart-restore.test.mjs` (data **and** access rules after restore, server as the runtime role), `packages/server/test/ob15-r2-slo.test.mjs` (RTO / RPO over 3 runs, [ob15-slo-evidence.json](ob15-slo-evidence.json)) | the ~1 GB drill does not meet the 5 min RTO on this machine ([ob15-rto-size-1024mb.json](ob15-rto-size-1024mb.json)). The j4 run is pending |
| Upgrade | covered | `packages/cli/test/upgrade.test.mjs`, `packages/server/test/at33-tarball-app-upgrade.test.mjs` (the packed template app moves to a new core) | — |
| Fault: database connections drop | covered | `packages/server/test/lf11-db-fault.test.mjs` (this PR), `packages/platform/test/l202-mat-ket-noi.test.mjs` (platform level) | — |
| Fault: app process killed | covered | `packages/server/test/lf11-app-kill.test.mjs` (slice 2): SIGKILL while sign-ins are in flight, then a new process. Every sign-in answered 200 left its session row, a refresh token from before the kill still works, and the new process answers ready and takes writes. | — |
| Fault: PostgreSQL server restart | covered when Docker is present | <!-- [2026-12-31 02:38 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 3 --> `packages/server/test/lf11-pg-restart.test.mjs` (slice 3), on its own throwaway PostgreSQL container: while the server is stopped, readiness answers 503 (database check) and a write fails as 5xx; after it starts, readiness is 200 again, the postmaster start time changed, every session acknowledged before is still there, an old refresh token refreshes, and a new write works. | Without Docker, or without the local `postgres:16-alpine` image, it is SKIP, not PASS. <!-- [2026-12-31 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 --> In the board checks (OB15) since slice 4; without Docker the board marks it SKIPPED and OB15 NOT_RUN |
| Fault: PostgreSQL crash (SIGKILL) | covered when Docker is present | <!-- [2026-12-31 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 --> `packages/server/test/lf11-pg-crash.test.mjs` (slice 4), on its own throwaway PostgreSQL container: `docker kill -s KILL` while sign-ins are in flight and a transaction is open, then a start on the same data. PostgreSQL's own log shows it saw an unclean shutdown, ran automatic recovery and replayed WAL ("redo starts at"). Readiness is 503 while it is down and 200 after. Every committed probe row (500, written after the last checkpoint) is there with its committed value. Nothing from the open transaction (300 inserted rows and an update) appears. Every sign-in answered 200 left its session, and none appears beyond the sign-ins sent. `amcheck` passes on the indexes of `user_sessions` and the probe table. An old refresh token refreshes and a new write works. | Same SKIP rule as the restart row; in the board checks (OB15). One kill on one small database: no claim about recovery time or larger data. No disk-level fault (torn page on a real power cut, fsync lies): the container's storage survives the kill |
| Fault: database disk full | covered when Docker is present | <!-- [2026-12-31 03:04 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 --> `packages/server/test/lf11-disk-full.test.mjs` (slice 5), on its own throwaway PostgreSQL container with PGDATA on a 160 MB tmpfs (the host disk cannot fill). It fills the disk with an UNLOGGED table until PostgreSQL refuses (SQLSTATE 53100), then signs in until a write is refused. A refused write answers **503 `NOT_READY`** with `details.reason: DB_DISK_FULL`, a remedy and a request id, in about 100 ms (before L-317 it was a bare `500 INTERNAL_ERROR`). Reads (`GET /auth/me`) keep working, and the app does not crash. After the fill table is dropped, writes resume. Every sign-in answered 200 kept its session, refused ones left none, and rows committed before the fill are intact. | **Readiness stays 200 on a full disk**: it checks that the database answers, not free space, so a full disk shows on writes, not on readiness. Only the data files fill: the WAL keeps space (the test starts a fresh WAL segment first). A full WAL makes PostgreSQL stop (PANIC), which is the crash row above, not this one. Same SKIP rule (no Docker, no Linux engine for tmpfs, no local image); in the board checks (OB15) |
| Fault: PostgreSQL stops answering (frozen) | covered when Docker is present | <!-- [2026-12-31 04:23 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 --> `packages/server/test/lf11-pg-frozen.test.mjs` (slice 7): its own container is paused (`docker pause`: processes stopped, sockets open), with warm pool connections. Readiness answers 503, `database: fail`, reason `DB_TIMEOUT`, in about 5 s. A sign-in answers 503 `NOT_READY` `DB_TIMEOUT` in about 5 s. Unpaused: readiness 200 and sign-in 200 again, no crash. Red before the fix (readiness still waiting after 30 s), and red again with the limits off. Limits in env (L-324): `DB_CONNECT_TIMEOUT_MS` 5000, `DB_STATEMENT_TIMEOUT_MS` 60000, `DB_QUERY_TIMEOUT_MS` 0, `DB_READY_TIMEOUT_MS` 5000. | Same SKIP rule as the restart row. Measured on Docker Desktop (Windows): there, pausing also dropped the idle connections, so the first hang was a reconnect without a limit. A Linux freeze keeps them open. The checkout limit covers both, but only the warm-connection reset is bounded: a freeze in the middle of a long query after checkout waits until `DB_QUERY_TIMEOUT_MS` (off by default) or the OS gives up. `statement_timeout` does not help a server that is stopped. The paused connections stay checked out until the thaw, so under a long freeze new requests wait for a free slot and then answer `DB_TIMEOUT`. Not tested: a real network black hole, or `statement_timeout` cancelling a slow query (57014 is mapped and unit-tested only) |
| Fault: network black hole to PostgreSQL | covered when Docker is present | <!-- [2026-12-31 12:56 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slices 9–10 --> `packages/server/test/lf11-db-blackhole.test.mjs` (slice 10). A TCP relay in the test process sits between the app and its own throwaway PostgreSQL. In black-hole mode it stops moving bytes on every open and new socket and closes nothing (no RST, no FIN). With the defaults and warm pool connections held open, readiness answered 503 `DB_TIMEOUT` in about 5.0 s and a sign-in 503 `DB_TIMEOUT` in about 5.0 s. After the heal, readiness and sign-in returned 200 and the state READY. Red with the limits off (`DB_CONNECT_TIMEOUT_MS=0`): readiness still waiting after 30 s. This closes the slice 7 gap that Docker Desktop's pause also dropped idle connections. | A userland relay, not a kernel drop: a new connection's TCP handshake completes at the relay, so the wait is on the PostgreSQL startup reply, not on SYN (both are inside `DB_CONNECT_TIMEOUT_MS`). A hole in the middle of a long query after checkout is bounded only by `DB_QUERY_TIMEOUT_MS` (off by default). No iptables / tc test: the local postgres image has neither and the test does not pull images |
| Fault: app starts while PostgreSQL is down; a statement runs past its limit | covered when Docker is present | <!-- [2026-12-31 04:59 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 --> `packages/server/test/lf11-db-down-start.test.mjs` (slice 8), using its own container. (1) The database is stopped before the app is built: `createServer` resolved in about 1.3 s and `start()` in about 0.1 s (bound 20 s), state DEGRADED. Readiness was 503 with `database: fail`, liveness 200. After the database started, readiness went to 200, sign-in to 200, and the state to READY, with no app restart. Stopping the database again moves the state back to DEGRADED, and starting it moves it to READY. Found and fixed (L-329): the state did not follow readiness after start. (2) With `DB_STATEMENT_TIMEOUT_MS=1500`, a 3 s `pg_sleep` on a live database was cancelled by PostgreSQL (57014). The request answered 503 `NOT_READY` `DB_TIMEOUT` after about 1.5 s, and the next request worked. | Same SKIP rule as the restart row. No timing claim beyond the bounds. Since slice 11 the server also checks itself every `READY_TICK_MS` (L-345), so the state moves with no outside probe. Event and job runners are not started in this test (`events` off) |
| Fault: PostgreSQL stops and nobody asks for readiness | covered when Docker is present | <!-- [2026-12-31 02:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 --> `packages/server/test/lf11-ready-tick.test.mjs` (slice 11), own container, `READY_TICK_MS=1000`. After start nothing calls readiness. The database is stopped: the state went to DEGRADED after about 2.6 s. Started again: READY after about 5.6 s. An app readiness check that takes 2.5 ticks never ran twice at once. After `close()` no tick ran; with `READY_TICK_MS=0` no background check ran. Found and fixed (L-345): before, the state stayed READY for 20 s with the database down. | Same SKIP rule as the restart row. No timing claim beyond the bounds (DEGRADED within 20 s, READY within 30 s). Default 30000 ms means up to about 30 s + `DB_READY_TIMEOUT_MS` before the state changes; nothing else measured about load |
| Fault: other | partial | `packages/platform/test/stab-crash-durability.test.mjs` (SIGKILL of a child process, every ACK has its row) | — (disk full has its own row since slice 5) |
| Security | partial | `packages/server/test/at16-isolation.test.mjs`, `packages/platform/test/stab-si01-tenant-isolation.test.mjs`, `stab-si02-authorization.test.mjs`, `stab-si03-revocation.test.mjs`, `lean09-runtime-denial.test.mjs`, `packages/platform/test/ob15-rate-limit.test.mjs` (general rate limit, opt-in). Host profile of the Lean template, from its files: `packages/server/test/lf11-host-profile.test.mjs` (slice 2). The runtime image runs as a non-root user. Only the app publishes a port, bound to 127.0.0.1 unless `APP_BIND` says otherwise. PostgreSQL and setup publish nothing. No service is privileged, uses host networking or mounts the Docker socket. `packages/server/test/ob15-compose.test.mjs` checks the running stack, but needs Docker and is not a board check. | <!-- [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 6 --> Behind a TLS proxy (slice 6) see the next row. The host-profile test is in the board checks (OB15) since slice 4 <!-- [2026-12-31 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 --> |
| Load | partial | `packages/server/test/ob15-r2-slo.test.mjs` and the owner-approved latency SLO PS-01 (counts on the linux-ref machine only, see OB15-R2 on the board) | a load test on the Lean template app. Nothing measures throughput on one host yet |

| Security: behind a TLS reverse proxy | covered (needs openssl and the test database) | <!-- [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 6 --> `packages/server/test/lf11-tls-proxy.test.mjs` (slice 6): an in-process HTTPS proxy with a throwaway self-signed certificate (openssl, temp folder) forwards to the app on 127.0.0.1 and appends X-Forwarded-For / sets X-Forwarded-Proto, like nginx. The app is createServer with the template's options, and the proxy is listed through `BIZCITY_TRUSTED_PROXIES`, as the template passes it. Clients use other loopback addresses (127.0.5.5, …). Checked: over HTTPS (TLS 1.2/1.3) the refresh cookie and the console pass are `Secure`, `HttpOnly`, `SameSite=Strict`. The session record (`user_sessions.ip_prefix`) is the real client's prefix. A forged X-Forwarded-For sent straight to the app (from an unlisted address) or through the proxy does not change it. The IP rate limit counts each client behind the proxy on its own, and changing X-Forwarded-For per request does not reset it. A guard test: no code in the core reads X-Forwarded-Proto / X-Forwarded-Host or the request scheme, or turns on Fastify `trustProxy`. Template (L-320): compose now passes `BIZCITY_TRUSTED_PROXIES` to the app, and `.env.example` and the README explain it (`lf11-host-profile.test.mjs`). The app port stays on 127.0.0.1 (same test, slice 2). | TLS is terminated by the operator's proxy: certificates, protocols and ciphers are its job. The general rate limit is opt-in and the template does not turn it on (the login throttle is always on). <!-- [2026-12-31 12:56 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slices 9–10 --> The README's advice is now checked on a running stack (next row). `req.ip` is the masked prefix in sessions; the console's audit evidence (`core.evidence.list`) was not checked for an IP |
| Security: TLS proxy in front of the running compose stack | covered when Docker and openssl are present (not a board check: builds the image, about 2 min, like ob15-compose) | <!-- [2026-12-31 12:56 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slices 9–10 --> `packages/server/test/lf11-compose-proxy.test.mjs` (slice 9). It builds and starts the tarball template under its own compose project, with an in-process TLS proxy in front of the published 127.0.0.1 port. As shipped (`BIZCITY_TRUSTED_PROXIES` empty), two clients behind the proxy are both recorded as `192.168.224.*`, the compose network's gateway. The README's `docker network inspect …_default` command printed `192.168.224.1`. With that in `.env` and the app recreated, sessions record each client's own prefix (127.0.5.*, 127.0.6.*). The login throttle stops client A at 50 failed sign-ins (unknown e-mails, so no account lock) while client B behind the same proxy is not throttled. Teardown removes only its own project, volumes, image and temp folder (checked: nothing left). | Measured on Docker Desktop (Windows): the gateway address and how the published port reaches the app may differ on a Linux engine, so the README tells operators to check the session list. A host process that reaches the published port also counts as the proxy (README). TLS itself is the operator's proxy |

## Slice 6 <!-- [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 6 -->

- **TLS reverse proxy** (`lf11-tls-proxy.test.mjs`). No Docker and no load: a handful of requests. Without openssl or the test database it is SKIP with the reason.
- **Found (L-320):** the core was right, but the template was not. `compose.yaml` lists the app's environment one by one and did not pass `BIZCITY_TRUSTED_PROXIES`, and the README asked for a TLS proxy in front without saying how the app trusts it. As shipped, every client behind the proxy is the proxy:
  - one login throttle and one rate-limit budget for everyone, so one person could lock sign-in for all;
  - sessions record the proxy.
- **Fixed:** compose passes `BIZCITY_TRUSTED_PROXIES` (empty = off), `.env.example` has the line commented out, and the README has "Behind a reverse proxy (TLS)". The template's reuse receipt was rewritten.
- **Red checks:**
  - `BIZCITY_TRUSTED_PROXIES` empty in the test ⇒ the session and rate-limit tests fail (`127.0.0.*`; client D limited after 4);
  - a planted `req.protocol` read in `core/rate-limit.ts` ⇒ the guard fails;
  - the template check failed before the compose line existed (`actual: undefined`).

## Slice 5 <!-- [2026-12-31 03:04 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 -->

- **Disk full** (`lf11-disk-full.test.mjs`). The helper `fixtures/lf11-own-pg.mjs` takes `tmpfs: '<n>m'`: PGDATA is mounted as a tmpfs of that size inside the test's own container. The test checks `/proc/mounts` says so before it fills anything.
  - Fill: `pg_switch_wal()` and `CHECKPOINT` first, so the WAL has room. Then 640 kB of random bytes per statement into an UNLOGGED table, which writes no WAL, until PostgreSQL answers 53100.
  - In the recorded runs: 72 MB free before the fill, 13 sign-ins still fitted, and the refusal came in 99–103 ms.
- **Fix (L-317):** the HTTP error handler (`packages/platform/src/core/http.ts`) maps 53100 to 503 `NOT_READY`, reason `DB_DISK_FULL` (new in `ERROR_REASONS`, add-only), with a remedy and `context.step: db-disk`. `errorCodeOf` (traces) returns the same code. A Docker-free unit test in the same file checks the mapping and the catalog.
- **Red checks:**
  - before the fix, the test fails with `500 INTERNAL_ERROR`;
  - with the `errorCodeOf` line switched off in dist, the unit test fails;
  - with no `docker` on the PATH, the disk test is SKIP with the reason.

## Slice 4 <!-- [2026-12-31 02:49 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 -->

- **PostgreSQL crash** (`lf11-pg-crash.test.mjs`). The own-container code is now one helper, `packages/server/test/fixtures/lf11-own-pg.mjs`, shared with the restart test: same name, label, port and `ownCt()` rules, removed at the end.
  - Before the kill: 5 sign-ins (200), 500 probe rows committed in 5 transactions, then a transaction left open with 300 more rows and an update of the committed ones.
  - 40 sign-ins are sent 25 ms apart, and the server is killed once at least 2 of them were answered 200. In the recorded runs, 2 of 40 were answered 200 and `user_sessions` went from 5 to 7.
  - After `docker start`: the checks in the matrix row above.
- **Board checks.** The five LF-11 test files are in the OB15 checks of `docs/backend-maturity/rubric.json`: `lf11-db-fault`, `lf11-app-kill`, `lf11-host-profile`, `lf11-pg-restart`, `lf11-pg-crash`. On this machine all five pass (board: checks 100/100).
  - Without Docker the two PostgreSQL tests report SKIP. The board's own rule (`checkResult` of `tools/trust-scoreboard.mjs`) turns that into SKIPPED ("ca bỏ qua không tính là PASS"), so OB15 is NOT_RUN, never PASS. This was checked by feeding the real no-Docker TAP output to that function.
- **Red checks:**
  - `docker stop` instead of the kill ⇒ red ("PostgreSQL saw an unclean shutdown");
  - committing the open transaction before the kill ⇒ red (the probe rows);
  - no `docker` on the PATH ⇒ SKIP with the reason;
  - a first version killed after a fixed 120 ms, and 0 of 20 sign-ins had been answered, so the in-flight part checked nothing. The test now waits for 2 answers.

## Slice 3 <!-- [2026-12-31 02:38 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 3 -->

- **PostgreSQL server restart** (`lf11-pg-restart.test.mjs`):
  - the test starts its own container from `postgres:16-alpine`. It has a unique name (`oc-lf11-pgr-p<pid>-<hex>`), the label `oc.lf11-pg-restart`, and a free port on 127.0.0.1;
  - it builds a throwaway database there with the usual helper and runs `createServer({ profile: 'dev', auth: true })` on it as `oc_app`;
  - it makes 5 sign-ins (all answered 200) and counts `user_sessions`;
  - `docker stop`: readiness 503 with `checks.database: fail`, and a sign-in answers 5xx without hanging;
  - `docker start` on the same data: readiness 200 again, `pg_postmaster_start_time()` changed, the same session count, a refresh token from before the restart refreshes, a new sign-in works, and no `uncaughtException` / `unhandledRejection` was raised.
- **Guard:** every `docker stop / start / rm` goes through `ownCt()`, which accepts only the name this process generated (a test checks it refuses `ob-baseline-pg` and `oc-test-pg`). The container is removed in `after()` and on process exit, also when the test fails. The shared test server is never touched.
- **No Docker** (or no local image; the test does not pull): SKIP with the reason, e.g. `no Docker server here (docker version: ENOENT)`.
- **Red check:** with the pool error listener switched off in the built platform (`watchPoolErrors` a no-op), the test fails on `terminating connection due to administrator command` / `Connection terminated unexpectedly`.

## Slice 2 <!-- [2026-12-31 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 2 -->

- **App kill** (`lf11-app-kill.test.mjs`, child fixture `packages/server/test/fixtures/lf11-app.mjs`):
  - the test starts the server as a child process on its own throwaway database and signs in once (it keeps the refresh token);
  - it sends 30 sign-ins over about 0.5 s and kills the process with SIGKILL 150 ms in;
  - it counts only the sign-ins answered 200 and checks that `user_sessions` grew by at least that many;
  - it starts a new process: readiness 200, the old refresh token refreshes, a new sign-in is stored.

  The test kills only processes it spawned (a guard test checks this). It does not fault the database.
- **Host profile** (`lf11-host-profile.test.mjs`): reads `templates/tarball-app/Dockerfile` (last stage) and `compose.yaml` (parsed). It needs no Docker.
- **Red checks:**
  - `USER root` in the Dockerfile ⇒ red;
  - a published `5432:5432` on `db` ⇒ red;
  - deleting the session rows after the kill ⇒ red ("every acknowledged sign-in left its session row").

## The database-drop test (slice 1)

`packages/server/test/lf11-db-fault.test.mjs` starts a real `createServer({ profile: 'dev', auth: true })` on its own throwaway database. Then it does two things:

1. **Ends every session of that database** with `pg_terminate_backend`. Readiness is checked again until it answers 200, for at most 20 tries 250 ms apart.
2. **Refuses new connections** with `ALTER DATABASE … ALLOW_CONNECTIONS false` and ends the sessions again. While connections are refused:
   - `/api/v1/system/health/ready` answers 503 with `checks.database: fail`;
   - a sign-in (a write) answers 5xx and does not hang.

   Connections are then allowed again.

After that the test checks that:

- readiness comes back;
- a sign-in works;
- the owner written before the fault is still there;
- no `uncaughtException` or `unhandledRejection` was raised.

Guard: before every `pg_terminate_backend` and `ALTER DATABASE`, the target name must equal the database `csdlMoi` created for this process, `oc_t_lf11_db_fault_<worktree>_p<pid>_<hex>`. Anything else throws, and the first test of the file checks that. The shared PostgreSQL container is never restarted.

Red check: with the pool error listener switched off in the built platform (`watchPoolErrors` a no-op), the test fails on `terminating connection due to administrator command`.
