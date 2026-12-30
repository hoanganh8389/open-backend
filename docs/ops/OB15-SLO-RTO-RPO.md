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

### Where the time goes (third record, measured 2026-12-29)

<!-- [2026-12-30 12:19 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-P — OB-L0: split one serial 1 GB restore into phases and try restore-side settings alone, same export format -->
```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-restore-phases.mjs --size 1024 --dedicated-pg --precondition "…" --write
```

- The tool seeds the 1 GB sample, exports it once with `pg_dump --format=custom` (the product format), then restores it serially once per variant with `pg_restore --verbose`. Each output line is time-stamped as it arrives; an item lasts until the next line. The phases are schema, table data (COPY), index build, constraint build (primary, unique and foreign keys) and other. Each run checks that every document came back.
- Written to `ob15-rto-size-1024mb-phases.json`, next to the two earlier records; neither is overwritten. Restore only: no `docker cp` (54 s into the container here) and no first ready (3–11 s in the size drill).
- **Measured, one run per variant** (dump 1.07 GB, 2,027,941 documents):

| Variant | Restore | Data copy | Index | Constraints | Schema + other | vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| baseline | 508 s | 464 s (91 %) | 15 s | 28 s | 2 s | — |
| `maintenance_work_mem=1GB` | 366 s | 333 s | 11 s | 20 s | 2 s | −28 % |
| `max_parallel_maintenance_workers=4` | 373 s | 335 s | 11 s | 26 s | 2 s | −27 % |
| `synchronous_commit=off` | 358 s | 318 s | 12 s | 26 s | 1 s | −30 % |
| `--single-transaction` | 332 s | 310 s | 10 s | 11 s | 1 s | −35 % |
| `wal_level=minimal` + `--single-transaction` (server restart) | 324 s | 300 s | 13 s | 11 s | 1 s | −36 % |
| the three session settings together | 386 s | 357 s | 9 s | 19 s | 1 s | −24 % |

- **Where the time goes:** the table data copy is 89–93 % of every run. Index and constraint builds together take 20–43 s.
- **What the settings saved:** less than it looks. `maintenance_work_mem` and maintenance workers only touch index builds, yet the data copy also dropped from 464 s to 333 s in those runs. So the baseline was slow for reasons outside the setting (shared machine, cold cache), and differences under about 30 % are noise here. The only change that follows from a setting: `--single-transaction` cut constraint builds from 20–28 s to 11 s (about 10–15 s). Index builds moved by a few seconds.
- **Under 5 min on this machine: no.** The best run was 324 s, and that needed `wal_level=minimal`, a server setting that takes a restart. Even with index and constraint time at zero, the data copy alone was 300 s or more in every run. Restore-side settings cannot reach 5 min for 1 GB here.
- **What could:** only faster data loading. That means faster hardware (a quiet linux-ref rerun would show how much the shared machine costs), splitting the two big tables so they load in parallel, or a physical method (base backup + WAL, or a replica). The last two change the backup format or add physical backup, so they are the owner's call and are not done here.
- **Preconditions** (in the record): its own container `ob-l4-drill-pg`. The container was paused 11:18–11:32 PM (+07:00) during the export at OB-L0's request, so the export time is dropped (`exportMs: null`). Every restore ran after the resume, while the other lanes were running again on the same CPU and disk.

### Reusing one seeded source (OB-L4 OB15-SEED)

<!-- [2026-12-30 06:06 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-SEED — OB-L0: seed the 1 GB source once, reuse it for each run -->
```bash
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --size 1024 --seed-only --keep-src ob15_src_1g
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --size 1024 --runs 3 --src ob15_src_1g
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-restore-phases.mjs --size 1024 --src ob15_src_1g
```

- `--seed-only --keep-src <db>` creates a new database of that name (it refuses one that already exists, and `oc_t_` names), runs the core migrations, seeds it to the target size, prints its identity and stops. The database is kept.
- `--src <db>` uses that database as the source. It is checked first: the seed version, the target size and a checksum of the seeded rows must match what was written when it was seeded, or the run stops ("seeded rows changed", "seeded for 1 MB, not 2 MB"). The source is never dropped.
- Every run still exports from the source and restores into its own fresh target; only the seeding is shared.
- The record carries `seed` (database, size, row counts, seed version, target size, seed time, checksum) and `seedReused`. Without the two flags nothing changes: the tool seeds a throwaway database and drops it, as before.
- `ob15-seed-reuse.test.mjs` checks that a kept seed and a reused seed give the same checksum as a fresh seed of the same size.

### When a step crashes (OB-L4 OB15-CRASH)

<!-- [2026-12-30 11:08 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-CRASH — OB-L0 2026-12-30: a crash of one step (OB-L2 j4, `check`, 0xC0000409) lost the whole run -->
- Each step runs in its own process (`fixtures/lean05-probe.mjs`). It writes its answer synchronously, then closes every pg pool it opened (the core's too) and ends by itself. If something still holds it after 5 s, the forced exit names what was open on stderr.
- A step that dies without an answer is one **failed attempt**, kept in the record's `failedRuns` with the attempt number, the step, the exit code (or signal) and the message. The drill goes on until it has the runs it asked for, at most runs + 2 attempts.
- An answer that arrived before a crash still counts; the run notes `exitAfterAnswer`.
- With `--write`, a record that did not reach its good runs is written next to the record as `….incomplete.json` with its problems, never over the record.
- `ob15-step-crash.test.mjs` plants a step that leaves a pool open and a step that crashes, and checks both.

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
