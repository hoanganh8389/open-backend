<!-- [2026-12-31 12:15 AM Johnny Chu - Chu Hoàng Anh] OB-L2 RTO-LINUX — RTO of the 1 GB drill on a dedicated, sized PostgreSQL container, compared with OB-L4's records (measuring window of OB-L0, 2026-12-30) -->
# RTO 1 GB: dedicated sized container vs OB-L4's runs

Records: [`RTO-linux-container-1024mb.json`](RTO-linux-container-1024mb.json) (serial drill, 3 runs) and
[`RTO-linux-container-1024mb-phases.json`](RTO-linux-container-1024mb-phases.json) (restore phases).
OB-L4's records for comparison: `docs/ops/ob15-rto-size-1024mb.json` and `docs/ops/ob15-rto-size-1024mb-phases.json`.
All come from OB-L4's tool (`ob15-measure`) with the same seed shape (`ob15-size-seed@1`, about 2.03 million documents + versions,
dump ≈ 1.07 GB).

## Where it ran

All four records ran on the same laptop: Windows host (i9-11950H, 64 GiB), Node on the host, and PostgreSQL 16.15 (`postgres:16-alpine`)
in a Linux container under Docker Desktop (WSL2). The 692 s figure quoted elsewhere as "Windows" is this same setup, not PostgreSQL
installed on Windows. What differs is the container:

| Record | Container | Limits |
|---|---|---|
| OB-L4 serial (2026-12-29) | `ob-baseline-pg`, shared with the other lanes' test gates | Docker defaults |
| OB-L4 phases (2026-12-29) | `ob-l4-drill-pg`, dedicated | Docker defaults |
| this serial + phases (2026-12-30) | `ob-l2-rto-linux`, dedicated | `--cpus 8 --memory 16g --shm-size 1g` (VM 16 CPUs / 31 GiB, kernel 6.18) |

None is a dedicated reference machine.

**Not quiet.** Measured inside OB-L0's window: our lanes and lane R were paused, and five containers were stopped. Other sessions kept
running. Host CPU was 39% before the serial run and 100% before the phase run; each record carries its snapshot under
`preconditions.notes`. The phase run's last step (combined session, about 23:53–00:13) overlaps lane R's test + push of open-ketoan,
which started about 23:55: **not quiet — lane R test+push open-ketoan from ~23:55.** Docker stats were sampled every 30 s from 22:06 to
00:13 (201 samples). `ob-r18-pg` CPU median was 12.9% before 23:55 and 22.4% after (max 82%). `ob-baseline-pg` median was 40.1% before
and 43.2% after.

## Serial drill (RTO = restore + migrate + first ready)

| | OB-L4 (`ob-baseline-pg`) | this run (`ob-l2-rto-linux`) | Approved |
|---|---:|---:|---:|
| RTO median | 692.2 s | **392.2 s** | 300 s |
| RTO max | 1,126.8 s | 467.9 s | |
| restore median | 688.2 s | 389.7 s | |
| backup median | 211.5 s | 133.2 s | |
| migrate median | 3.0 s | 0.9 s | |
| first ready median | 5.0 s | 1.6 s | |
| runs | 3/3 | 3/3 | |

The dedicated, sized container is 43% faster at the median, but the 5-minute target is still **not met**: the median and the max are
both above 300 s. Restore is 99% of the RTO in both. Some of the gap is the shared container: `ob-baseline-pg` also served the other
lanes' gates during OB-L4's run.

## Restore phases (one restore per setting, ms)

| Setting | OB-L4 data (`ob-l4-drill-pg`) | this run data | this run total |
|---|---:|---:|---:|
| baseline | 463,738 | 776,712 | 830,158 |
| maintenance_work_mem=1GB | 333,398 | 546,324 | 597,551 |
| max_parallel_maintenance_workers=4 | 334,885 | 545,209 | 598,382 |
| synchronous_commit=off | 318,426 | 404,813 | 449,536 |
| single-transaction | 309,648 | 415,067 | 445,005 |
| wal_level=minimal + single-transaction | 299,720 | 403,069 | 464,333 |
| combined session (overlaps lane R) | 356,506 | 1,105,210 | 1,171,410 |

This run's phase restores are slower than its own serial drill: the baseline phase restore took 830 s, against a serial restore median of
390 s. They are also slower than OB-L4's phase run. They ran with the host at 100% CPU, and the combined step overlapped lane R. So they
show **which setting helps**, not absolute times: sync off and a single transaction each cut the data phase by about half. They are not
evidence for or against the 300 s target.

## j4 (parallel restore, `--jobs 4`)

Not in this receipt. Run 1 gave an RTO of 449.9 s. Run 2 crashed in the tool's `check` step (Windows exit 0xC0000409, open pg pool), so
no record was written. OB-L4 fixed the tool in #1271 (9cee374a). The rerun (`--runs 3 --jobs 4`, on main at or after 9cee374a) waits until
OB-L0 says lane R is idle.
