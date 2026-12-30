<!-- [2026-12-28 10:11 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — guide: container profile of the tarball app (Dockerfile + compose.yaml), how it is tested, and the service objectives that still need the owner's numbers. -->
# Run a Lean app in containers

`templates/tarball-app` ships with a `Dockerfile`, a `compose.yaml` and an `.env.example`. Together they run the app and PostgreSQL 16 on one host. How to use them is in the template README under "Run it in containers". This page covers what the profile guarantees, how it is tested, and what it does not cover yet.

## What the profile guarantees

| Property | How |
|---|---|
| No secret in the image | `.dockerignore` drops `.env`, `.owner-signin.txt`, `data/`, `node_modules/` and `test/`. `DATABASE_URL` and `JWT_SECRET` are set only on the running containers, from `.env`. |
| Non-root | The runtime stage runs as `node` (uid 1000) and has no pnpm or build cache. |
| Health | `HEALTHCHECK` calls `GET /api/v1/system/health/ready`, the core readiness route (database, schema, modules, role). |
| Not exposed by default | The app port is published as `${APP_BIND:-127.0.0.1}:${APP_PORT:-4100}`. Put a reverse proxy with TLS in front to serve beyond the host. |
| Migrations never at start | The one-shot `setup` service runs `migrate`, `install` and `bootstrap` with the migration role. `app` starts only when setup succeeded, and logs in as the runtime role with `APP_RUNTIME_PASSWORD` (an older `.env` without it: owner login + `DB_SET_ROLE`). <!-- [2026-12-30 11:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE --> |
| Data survives restarts | Three named volumes: `pgdata`, `appdata` (`DATA_DIR`) and `setup` (the one-time sign-in). `docker compose down` keeps them; `down -v` deletes them. |

## How it is tested

`packages/server/test/ob15-compose.test.mjs` runs against real Docker. It needs no `TEST_DATABASE_URL`, because Postgres is a compose service. Without Docker the test is **skipped**, and a skip is not a pass. The test:

1. packs the current core into the app's `vendor/` (`tools/dong-goi.mjs --goc file:/app/vendor/`);
2. copies the template outside the repository and writes a random `.env`;
3. runs `docker compose up -d --build` and waits for readiness 200 and for Docker to report `healthy`;
4. checks that the port is on 127.0.0.1 only, the image user is `node`, the image environment holds no secret, and `.env`, `vendor/` and the sign-in file are not in the image;
5. signs in as the first owner from the `setup` volume and changes the temporary password;
6. creates, reads, updates and archives `hello.note` records;
7. runs `docker compose down` (volumes kept) and then `up -d`. Bootstrap does not create a second owner, the new password still works, and the records are still there;
8. cleans up with `down -v` and removes the image.

## Not covered by this profile

- **One host, one database.** There is no replication, failover or managed backup. Back up with `pg_dump` or `bizcity instance backup` on a schedule you choose.
- **Login role.** setup logs in as the image's Postgres superuser. The app logs in as the runtime role with its own password (`APP_RUNTIME_PASSWORD`, release after 0.9.18), so the readiness `role` check is `pass`; an `.env` without that line keeps the owner login + `DB_SET_ROLE` and the check warns. `rtlogin-compose.test.mjs` (server package) runs both and the switch.
- **TLS and rate limits** belong to the reverse proxy in front of the app. The core's own rate limit is a separate item (OB15, lane OB-L3).

## Service objectives — TODO (owner approval needed)

None of these numbers have been decided. Do not quote any value until the owner approves it and a measurement backs it. Measurement method: [MEASURE-SLO.md](MEASURE-SLO.md).

| Objective | Target | Measured how | Status |
|---|---|---|---|
| Availability (SLO) | TODO | TODO | not decided |
| Readiness latency p95 | TODO | TODO | not decided |
| Recovery point objective (RPO) | TODO | TODO, depends on the backup schedule | not decided |
| Recovery time objective (RTO) | TODO | TODO, restore drill from backup | not decided |
| Time from `compose up` to healthy | TODO | `ob15-compose.test.mjs` prints the step times of each run | measured per run, no target |
