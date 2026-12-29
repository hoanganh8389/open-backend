<!-- [2026-12-29 04:25 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SLO — operations targets only where a drill measures them; owner numbers stay open questions -->
# OB15-R2: SLO, RPO and RTO, measured

Open Backend states an operations target only where an existing drill can **measure** it. The numbers live in one record, [`ob15-slo-evidence.json`](ob15-slo-evidence.json), written by the measuring tool. They are not copied into this page, so they cannot drift.

| Target | What the drill measures | Drill | Status |
| --- | --- | --- | --- |
| **RTO** (time to recover) | from "restore starts" to "first ready": `restoreInstance` into an empty database + `migrate({ runtimeRole })` (grants the runtime role again) + first `readiness()` of a new server process. Each step runs in its own process, as the operator would run it. | the LEAN-05 drill steps (`packages/server/test/fixtures/lean05-probe.mjs`) | **approved 2026-12-29**: RTO ≤ 5 min for the measured (small) size; met on the small drill, **not** met at ~1 GB (see below) |
| **RPO** (data that can be lost) | a restore gives back exactly the export's snapshot: a write made before the export is kept, a write made after it is lost. So RPO = export cadence + export time. The drill measures the export time and proves the snapshot property on every run. | same drill | **approved 2026-12-29**: one export every 24 h ⇒ RPO ≤ 24 h + export time; hourly where the business needs it |
| **Latency SLO** | the PS-01 load the owner approved on 2026-12-18 (Q-STAB-2 A): p95 ≤ 50 ms, p99 ≤ 100 ms, error rate 0, 1 000 rounds × 4 workers on 10 000 seed rows. | `packages/server/test/fixtures/ob15-latency.mjs` (same steps as the PS-01 positive case, through `_stab-load.mjs`) | **approved**; it counts only on `linux-ref`. A run on another machine is recorded with `counts: false`. |

## Measure and record

```bash
pnpm run build
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --runs 3 --write
```

- Each metric has at least 3 runs. The record keeps every run, the nearest-rank median and the max (a value that was actually measured; no interpolation), and the machine profile: OS, CPU, cores, memory, Node, PostgreSQL, where `pg_dump` runs.
- A failed run stops the measurement. Nothing is written.
- The board check `packages/server/test/ob15-r2-slo.test.mjs` re-checks the record (stats recomputed from the runs, the latency SLO equal to PS-01's `approved_budget`, no target marked approved without `by` / `date` / `source`). It also runs one live restore drill that asserts the snapshot property.

## Size-scaled RTO drill (off the board)

<!-- [2026-12-29 05:07 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SIZE — size drill for Q-OB15-RTO -->
```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --size 1024 --runs 3 --write
```

- The drill grows tenant "main" to about the given dump size, in **real core tables**: one row in `business_documents` and its first `document_versions` snapshot per document, 8 lines each, written by bulk `INSERT … SELECT generate_series` as the login role (the deploy / import role). No table is made for the test.
- It seeds 100 000 documents, measures the compressed dump, and scales to the target. Then it runs the same RTO steps three times and records [`ob15-rto-size-1024mb.json`](ob15-rto-size-1024mb.json) (runs, median, max, machine profile, rows, database size).
- The large database and every dump are removed afterwards.
- The 1 GB run takes over an hour, so it is **not** part of the board check. The board check only verifies the record: at least 3 runs, stats recomputed, a dump of about 1 GB (0.75–1.5×), the restore point property, and the machine profile.

### Parallel restore (second record, measured 2026-12-29)

<!-- [2026-12-29 11:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — the serial 1 GB restore misses the approved 5 min (median 11.5 min): try pg_restore --jobs before the owner decides -->
```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --size 1024 --runs 3 --jobs 4 --dedicated-pg --precondition "…" --write
```

- `bizcity instance restore <file.dump> --jobs N` (and `restoreInstance({ jobs })`) runs `pg_restore --jobs=N` on the same custom-format export. The checks after the restore are the same. N is 1–16; a bad value is refused before the target database is touched.
- The parallel run is written to `ob15-rto-size-1024mb-j4.json`, next to the serial record, and does not overwrite it. `--dedicated-pg` and `--precondition "…"` (repeatable) write a `preconditions` block (container, host, port, own container or not, notes); a half-filled block is refused. The record carries `restoreJobs`, and every run shows that pg_restore ran with `--jobs=4`.
<!-- [2026-12-29 10:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — 1 GB parallel run measured on its own container; parallel restore was slower than serial on this machine -->
- **Measured** (`ob15-rto-size-1024mb-j4.json`, 3 runs, dump 1.07 GB, commit e4413f8a): restore median **942,853 ms** (15.7 min), max 1,184,864 ms; RTO median **954,053 ms**, max 1,205,635 ms. Approved 5 min: median and max missed.
- **Compared with serial** (`ob15-rto-size-1024mb.json`, unchanged): restore median 688,159 ms, RTO median 692,204 ms. With `--jobs=4`, restore was **slower** on this machine, not faster.
- **Preconditions** (in the record, `preconditions`): its own Postgres container `ob-l4-drill-pg` (127.0.0.1:55631), not `ob-baseline-pg`; other lanes' tests (and OB-L4's own tests and gate) ran on the same machine at the same time and shared its CPU and disk. The serial record ran on `ob-baseline-pg` with different load, so the two records are not a clean A/B.
- **Why it may not help here** (not proved): almost all of the 1 GB is in two tables (`business_documents`, `document_versions`). `pg_restore --jobs` runs whole tables and indexes in parallel, not parts of one table, so two big tables leave little to share out, and four connections compete for the same disk.
- **Not a fix for the 5-min RTO as measured.** Options for the owner: a size limit for the 5 min, a different method for large databases (physical backup or replica), or a quiet-machine rerun on linux-ref before deciding. The target is not changed here.

## What the numbers do not say

- The small drill uses the sample app (a few hundred kB dump). The size drill covers one larger size; restore time for other sizes is not measured.
- Synthetic rows are uniform (one document type, 8 lines each). Real data with more indexes or wider rows restores at a different speed.
- The export and restore run `pg_dump` / `pg_restore` inside a Docker container on the same machine. A remote backup target adds transfer time.
- A latency number from a developer machine moves with whatever else the machine is doing. Only `linux-ref` decides PS-01.

## Owner decisions

<!-- [2026-12-29 10:48 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-APPROVE — owner decision 2026-12-29 "đồng ý các đề xuất" (relayed by OB-L0) -->
The owner approved both proposals on 2026-12-29 ("đồng ý các đề xuất", relayed by OB-L0). The records copy the approval with who, when and source, and the board check refuses any other value (`APPROVED` in `packages/server/test/ob15-measure.mjs`).

| Id | Decision | What the records show |
| --- | --- | --- |
| Q-OB15-RTO | RTO ≤ 5 min from "restore starts" to "first ready", **for the database size measured by the small drill**. Larger sizes are decided on the size-scaled drill. | Small drill: met (`targets.rto.metOnThisMachine`). ~1 GB dump (2 028 122 documents, 5.8 GB database): **not met** on this machine; median and max are in [`ob15-rto-size-1024mb.json`](ob15-rto-size-1024mb.json) (`rtoVsApproved`). Almost all of it is `pg_restore`. |
| Q-OB15-RPO | One export every 24 h ⇒ RPO ≤ 24 h + export time; hourly exports where the business needs a tighter point. | `targets.rpo.boundMs` = 24 h + the slowest measured export. |

OB15-R2 stays **partial** on the board: the rubric line also needs CI back, which is billing-blocked and outside this page. A 10 GB size drill was not run: seeding 1 GB alone took 4.7 h on this shared developer machine, so 10 GB would take days.
