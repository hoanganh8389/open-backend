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
| Fault: PostgreSQL server restart | covered when Docker is present | <!-- [2026-12-31 02:38 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 3 --> `packages/server/test/lf11-pg-restart.test.mjs` (slice 3), on its own throwaway PostgreSQL container: while the server is stopped, readiness answers 503 (database check) and a write fails as 5xx; after it starts, readiness is 200 again, the postmaster start time changed, every session acknowledged before is still there, an old refresh token refreshes, and a new write works. | Without Docker, or without the local `postgres:16-alpine` image, it is SKIP, not PASS. Not in the board checks yet. A crash of PostgreSQL itself (kill -9, recovery from WAL) is not tested: `docker stop` is a clean fast shutdown |
| Fault: other | partial | `packages/platform/test/stab-crash-durability.test.mjs` (SIGKILL of a child process, every ACK has its row) | disk full |
| Security | partial | `packages/server/test/at16-isolation.test.mjs`, `packages/platform/test/stab-si01-tenant-isolation.test.mjs`, `stab-si02-authorization.test.mjs`, `stab-si03-revocation.test.mjs`, `lean09-runtime-denial.test.mjs`, `packages/platform/test/ob15-rate-limit.test.mjs` (general rate limit, opt-in). Host profile of the Lean template, from its files: `packages/server/test/lf11-host-profile.test.mjs` (slice 2). The runtime image runs as a non-root user. Only the app publishes a port, bound to 127.0.0.1 unless `APP_BIND` says otherwise. PostgreSQL and setup publish nothing. No service is privileged, uses host networking or mounts the Docker socket. `packages/server/test/ob15-compose.test.mjs` checks the running stack, but needs Docker and is not a board check. | TLS in front of the app (left to the operator's proxy, nothing tests it). The slice-2 tests are not in the board checks yet |
| Load | partial | `packages/server/test/ob15-r2-slo.test.mjs` and the owner-approved latency SLO PS-01 (counts on the linux-ref machine only, see OB15-R2 on the board) | a load test on the Lean template app. Nothing measures throughput on one host yet |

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
