<!-- [2026-12-29 04:25 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SLO — operations targets only where a drill measures them; owner numbers stay open questions -->
# OB15-R2: SLO, RPO and RTO, measured

Open Backend states an operations target only where an existing drill can **measure** it. The numbers live in one record, [`ob15-slo-evidence.json`](ob15-slo-evidence.json), written by the measuring tool. They are not copied into this page, so they cannot drift.

| Target | What the drill measures | Drill | Status |
| --- | --- | --- | --- |
| **RTO** (time to recover) | from "restore starts" to "first ready": `restoreInstance` into an empty database + `migrate({ runtimeRole })` (grants the runtime role again) + first `readiness()` of a new server process. Each step runs in its own process, as the operator would run it. | the LEAN-05 drill steps (`packages/server/test/fixtures/lean05-probe.mjs`) | measured; **target not approved** (Q-OB15-RTO) |
| **RPO** (data that can be lost) | a restore gives back exactly the export's snapshot: a write made before the export is kept, a write made after it is lost. So RPO = export cadence + export time. The drill measures the export time and proves the snapshot property on every run. | same drill | measured part recorded; **cadence not approved** (Q-OB15-RPO) |
| **Latency SLO** | the PS-01 load the owner approved on 2026-12-18 (Q-STAB-2 A): p95 ≤ 50 ms, p99 ≤ 100 ms, error rate 0, 1 000 rounds × 4 workers on 10 000 seed rows. | `packages/server/test/fixtures/ob15-latency.mjs` (same steps as the PS-01 positive case, through `_stab-load.mjs`) | **approved**; it counts only on `linux-ref`. A run on another machine is recorded with `counts: false`. |

## Measure and record

```bash
pnpm run build
TEST_DATABASE_URL=… TEST_PG_CONTAINER=… node packages/server/test/ob15-measure.mjs --runs 3 --write
```

- Each metric has at least 3 runs. The record keeps every run, the nearest-rank median and the max (a value that was actually measured; no interpolation), and the machine profile: OS, CPU, cores, memory, Node, PostgreSQL, where `pg_dump` runs.
- A failed run stops the measurement. Nothing is written.
- The board check `packages/server/test/ob15-r2-slo.test.mjs` re-checks the record (stats recomputed from the runs, the latency SLO equal to PS-01's `approved_budget`, no target marked approved without `by` / `date` / `source`). It also runs one live restore drill that asserts the snapshot property.

## What the numbers do not say

- The drill database is small (the sample app: a few hundred kB dump). Restore time grows with data size, so a measured RTO says nothing about a large database until a size-scaled drill exists.
- The export and restore run `pg_dump` / `pg_restore` inside a Docker container on the same machine. A remote backup target adds transfer time.
- A latency number from a developer machine moves with whatever else the machine is doing. Only `linux-ref` decides PS-01.

## Open questions for the owner

| Id | Question | Proposal (not approved) |
| --- | --- | --- |
| Q-OB15-RTO | Which RTO do we promise, and for which database size? | RTO ≤ 5 min, "restore starts" → "first ready", for databases of the size measured here. Before quoting larger databases, add a size-scaled drill (for example 1 GB and 10 GB). |
| Q-OB15-RPO | How often must an instance be exported? | One export every 24 h ⇒ RPO ≤ 24 h + export time. Hourly exports where the business needs a tighter point. |

Until the owner answers, OB15-R2 stays **partial** on the board. CI (billing-blocked) is outside this page.
