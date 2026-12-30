<!-- [2026-12-29 11:39 AM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — tài liệu của cổng: bằng chứng, luật dấu duyệt, danh sách 12 tệp được miễn (quyết định của chủ 2026-12-29) -->
# LEAN-04 — reviewed migrations, no silent destructive DDL

Gate (M2): *collection change produces a reviewed migration; deploy never runs unsafe DDL silently.*

## What proves it

| Part | Mechanism | Check (rubric `LEAN-04.checks`) |
|---|---|---|
| A collection change produces a migration for a person to review | `bizcity migrate draft` writes `NNNN_draft_*.sql.draft` and refuses destructive changes. The runner only takes `NNNN_*.sql`, so a draft never runs until a person renames it. | `packages/platform/test/ob05-r2-migration-draft.test.mjs`, `packages/cli/test/ob05-r2-migrate-draft.test.mjs` |
| A migration that already ran is never changed silently | The checksum is recorded per file. If an applied file changes, the runner stops with `MIGRATION_CHECKSUM_MISMATCH`. The only way through is the app hook `acceptChecksumChange`, which must return a reason. | `packages/platform/test/migrate.test.mjs`, `packages/platform/test/stab-sm01-migration-integrity.test.mjs` |
| Deploy never drops data silently | `runMigrations` and `runModuleMigrations` review every file they are about to apply, before the first one runs. Any of the statements below without a review marker stops the run with `MIGRATION_DESTRUCTIVE_UNREVIEWED`, which lists file, line and statement, and no file is applied. | `packages/platform/test/lean04-destructive-migration.test.mjs` |
| The operator sees the refusal before applying | `bizcity migrate plan` / `migrate apply --dry-run` list each pending statement that drops data with the verdict apply will reach; the dry-run fails like apply. | `packages/cli/test/lean04-migrate-plan.test.mjs` |

## The rule (`packages/platform/src/db/migration-safety.ts`)

- **Statements that drop data:**
  - `DROP TABLE`, `DROP SCHEMA`, `DROP DATABASE`;
  - `TRUNCATE`;
  - `ALTER TABLE … DROP [COLUMN] <column>`, including the short form and multi-action `ALTER TABLE`.
  
  These are found at statement level, inside `DO` blocks too.
- **Not counted:**
  - dropping a policy, trigger, index, function, view, constraint, default, `NOT NULL`, identity or expression;
  - `REVOKE … TRUNCATE`, and `BEFORE TRUNCATE` triggers;
  - text inside strings or comments;
  - `DROP TABLE` of tables the same file created with `CREATE TEMP TABLE`.
  
  Dynamic SQL is not parsed. <!-- [2026-12-29 12:12 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — quyết định về SQL động + plan / dry-run -->
  A narrow heuristic covers the obvious case: the string literals in the expression after `EXECUTE` (not `EXECUTE FUNCTION` / `PROCEDURE` of a trigger) are joined and checked with the same rules. So `EXECUTE format('DROP TABLE %I', t)`, `EXECUTE 'TRUNCATE ' || t` and `format('ALTER TABLE %I DROP COLUMN %I', …)` count, reported on the line of the `EXECUTE`; `format('DROP POLICY …')` or `DROP CONSTRAINT` does not.
  Why it is worth it: it costs one pass over literals already found, and on the 552 up files of the core, open-ketoan, open-kiot and open-cake it adds no hit (no file changes verdict).
  What it cannot see: a statement whose words come from a variable or a table at run time (`EXECUTE v_sql`). Review is the only defence there.
- **Review marker:** a comment line in the migration file itself.

  ```sql
  -- bizcity:destructive-reviewed <reason, at least 10 characters: what is dropped and where the data went / which backup>
  ```

  The reason is written to the migration log. There is no command-line flag and no environment variable that skips the check.
- Only files that are about to run are reviewed. Files already applied, deferred, or recorded as covered by another source are not.

## Files exempt without a marker

**Decision:** who = owner · when = 2026-12-29 · source = decision (LEAN-04, option b, relayed by OB-L0).

Apps that ran before this guard existed may already ship destructive files, and a fresh install applies every one of them. A read-only scan of the up-migration sets at origin/main found:

| App | Commit | Result |
|---|---|---|
| open-ketoan | b871c79 | 26 statements (6 `DROP COLUMN` + 20 `DROP TABLE`) in 12 files |
| open-kiot | af591d5 | none |
| open-cake | 9bf1759 | none |
| core | — | none |

The owner chose an exact checksum list over a per-app baseline. The list is in the core, frozen, and an app cannot add to it. The checksum is sha256 of the file with CRLF ⇒ LF, as `migrationChecksum`. Editing one of these files changes its checksum, so the file is no longer exempt (and the checksum gate already refuses editing an applied file).

| File (open-ketoan `db/migrations`, b871c79) | sha256 |
|---|---|
| 0017_bo_nhan_hang_ncc.sql | 006613e8eac5b61a7aac9683874d4bbf9b50f108764d84c7858f6dd4b2281901 |
| 0140_quy_tac_hach_toan.sql | 6c7f66be56c6a3d7060e869799e3edc69c3c0ff0c212226c3d9f341dcb45aff4 |
| 0143_bo_ly_do_theo_man.sql | 62f2f69b1c50eb72832281fc588405e1f157586a633383b19f1f07400f524baa |
| 0147_bo_ten_tieng_anh_tai_khoan.sql | 4896e896d742f4df9c161dd720c681a19a818953b38a78bc2833f7285327ac6b |
| 0159_gom_bang_vao_loi.sql | 2a91f005e9c72c0b81292d6231b2dc945f45e414136b86b883f17a859e5d2203 |
| 0160_phien_ban_chinh_sach_mua_chung.sql | dbf36c1449434df6462b716882a4626c1e34f980c6b6987a34c20c993549ee03 |
| 0161_nguong_duyet_tt_vao_cau_hinh.sql | 000b42f43172829fa31831cd9ffd605d2b66d72d289efbeb0e3a1589b209328f |
| 0162_dau_xoa_va_sao_luu_vao_thung_rac.sql | 2caa7dbc227ea885b3f6abb297c71eeb2ebc959e9d1ce42f79a21044ee61a300 |
| 0163_bo_bang_van_hanh.sql | 1a100f5264f3f4af307a4bc7493151a30a7a438d624b2c540796b9481c8f9dc0 |
| 0174_bo_cay_cu.sql | d833a64c9df027243897229a6388d155647aaa99f730c41b3d2ac08381541a84 |
| 0212_quy_ke_toan_vao_so_chung_tu.sql | 176d9acfad2f471a2915026c361aaf3ea58ae5944ae1873101484184548d68d2 |
| 0213_tai_san_vao_so_chung_tu.sql | 490feff2b603c01bc7d2551f7f4f905aa28b9147e00c82769a2fb6a5823dff54 |

A copy of the 12 files is pinned at `packages/platform/test/fixtures/lean04-open-ketoan-b871c79/` (`SOURCE.json` names the commit and declares `"verbatim": true`, so `kiem-dau` does not ask for new stamps in the original authors' lines), so the checksum test runs without an open-ketoan checkout.

## Seeing the refusal before applying

`bizcity migrate plan` and `bizcity migrate apply --dry-run` list, after the pending files, every pending statement that drops data. Each line gives the verdict apply will reach (`refused` / `reviewed` / `legacy`), then file:line, kind and statement; reviewed and legacy files also show the reason. The scan is the same as the guard's (`pendingMigrationReview` in `@bizcity/server`, `reviewPendingMigrations` in the core); `--json` adds `destructive` and `wouldRefuse` to `data`. `plan` always exits 0. When apply would stop, `apply --dry-run` fails like apply: `MIGRATION_DESTRUCTIVE_UNREVIEWED`, exit 1, with the list. Proof: `packages/cli/test/lean04-migrate-plan.test.mjs`.

## Not covered yet

- Running the full open-ketoan up set through the real runner on an empty database needs open-ketoan's own hooks, so it runs in open-ketoan, not here. The core test runs every up file of open-ketoan, open-kiot and open-cake through the guard when `LEAN04_APP_DIRS` points at checkouts; otherwise that case is a SKIP. That test is `packages/platform/test/lean04-app-sets.test.mjs`; it is not in the gate's check list, so the gate does not depend on another repository.
