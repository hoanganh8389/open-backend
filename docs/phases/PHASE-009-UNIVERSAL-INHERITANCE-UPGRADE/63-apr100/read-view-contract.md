<!-- [2026-12-31 03:03 PM Johnny Chu - Chu Hoàng Anh] OB-L1 READ-VIEW-CONTRACT — draft, option (1) approved by the owner 2026-12-31: the core owns the bizcity_read.* names and columns, each host provides the source. For lane T review; no code until "main" says the contract is accepted. -->
# APR100 · Core read-view contract `bizcity_read_view@1` — DRAFT

Status: **draft for lane T review**. Nothing here is implemented except what L-336 already does (per-view degradation, see §5). Code that implements §4 waits until the contract is accepted.

Why: a portable module (first case: open-ketoan `modules/nhan-su`, see [hr-map.md](hr-map.md) §1, §3) declares `data.reads` = `bizcity_read.branches`, `dimensions`, `partners`, `ledger_entries`, `ledger_lines`. Today these views exist only because open-ketoan's own migrations create them (`db/migrations/0044_doc_danh_muc.sql`, `0090_khung_nhin_ten_doi_tuong.sql`, `0199_doc_chi_nhanh_cap_tren_co_cau.sql`). The core checks only that a view with the name exists (CER-A2 F5). Another host (open-kiot) has none, and if it wrote its own, nothing says which columns a module may rely on. So a module is portable only to hosts that copied open-ketoan's SQL by hand.

Scope: one host database, a module installed into that host. This is not "one app reads another app's database" — that stays rejected (ADR-0001 §4, R-CORE-8). Employee master (DM04) is lane R's port work and is not designed here; this contract only fixes the shape of `dimensions` that DM04 data is read through today.

## 1. Rule

1. **The core owns the name and the columns.** The catalogue in §3 is part of the core (a versioned contract file in the core, like the other `bizcity_*@1` contracts). A module may read only the columns listed for a view; a host may not rename or retype them.
2. **The host owns the source.** It provides each view it supports in one of two ways (§4): it creates the view itself (declared), or it gives the core a source query and the core creates the view (provided). Either way the core checks the result against the catalogue at install.
3. **A host supports a subset.** A view the host does not provide is simply absent; a module that reads it is refused (READ_VIEW_MISSING) or runs degraded if its manifest says so (L-336, §5).

## 2. Invariants of every view

| id | rule |
|---|---|
| RV-1 | `tenant_id` is the first column; the view is `security_invoker = true` so the source table's RLS (`tenant_isolation`) applies to the module role. |
| RV-2 | read only: no INSERT / UPDATE / DELETE through the view (open-ketoan uses an `INSTEAD OF` trigger calling `bizcity_read.reject_write()`; a plain non-updatable view also passes). Writes go through the owner's action. |
| RV-3 | references by **code**, never by internal id (`parent_code`, `branch_code`), except the ledger views, which carry their own ids (`entry_id`) because they are documents. |
| RV-4 | no accounting attributes of the kernel (posting group, account, cost group) on master-data views; PII columns are marked in the catalogue and stay optional. |
| RV-5 | columns are only ever added at the end (contract minor version); a removal or retype is a new major (`bizcity_read_view@2`). |
| RV-6 | the module role gets `SELECT` on the schema `bizcity_read` only (as today, `db/module-db.ts`). |

## 3. Catalogue v1 (from open-ketoan c043cfcb)

R = required (a host that provides the view must provide the column, same type), O = optional (may be NULL-typed / absent; a module must not rely on it without checking the catalogue version it was built for).

**`bizcity_read.branches`** — branches / stores / cash points of the tenant.

| column | type | R/O | note |
|---|---|---|---|
| tenant_id | text | R | |
| code | text | R | unique per tenant |
| name | text | R | |
| parent_code | text | R | NULL for a root |
| is_active | boolean | R | nhan-su filters `is_active IS DISTINCT FROM false` |
| level, department_code, address, company_name, tax_code, phone (PII), note, created_at, unit_parent_code | as source | O | open-ketoan columns today |

**`bizcity_read.dimensions`** — analysis codes; `kind = 'employee'` is the DM04 master nhan-su checks.

| column | type | R/O |
|---|---|---|
| tenant_id, kind, code, name | text | R |
| parent_code | text | R |
| is_active | boolean | R |
| note | text | O |

**`bizcity_read.partners`** — customers / suppliers / employees as parties.

| column | type | R/O |
|---|---|---|
| tenant_id, code, name, kind | text | R |
| is_active | boolean | R |
| branch_code | text | R |
| short_name, also_kinds, customer_type, is_prospect, group_code, tax_code, company_name, company_address, address, contact_name, position, phone (PII), mobile (PII), email (PII), website, payment_term_days, credit_limit, manager_code, note, created_at, updated_at | as source | O |

**`bizcity_read.ledger_entries`, `bizcity_read.ledger_lines`** — provided by the **ledger provider**, not the host's master data: a host has them exactly when it has a `ledger` port provider (`ledger.query`). Columns: as open-ketoan `0090_khung_nhin_ten_doi_tuong.sql` today (entries: id, tenant_id, branch_id, period_id, entry_no, doc_type, …, partner_name, partner_attr_id; lines: id, entry_id, tenant_id, branch_id, posting_date, …, partner_name, partner_attr_id). Open question Q-RV-3: whether these two belong in this catalogue at all, or in the ledger port contract (`bizcity_ledger_intake@1` family) with `ledger.query`.

Not in v1 (exist in open-ketoan, no portable module reads them yet): products, warehouses, unit_names, tax_codes, payment_methods and the POS / stock views (0102…0278). They join the catalogue when a portable module declares them.

## 4. How a host provides a view (proposal)

- **Declared (open-ketoan today):** the host's own migration creates the view. At install the core reads `information_schema.columns` for the view and checks every R column exists with the catalogue type, and RV-1 (`security_invoker`) via `pg_class.reloptions`. A mismatch is an install error `READ_VIEW_SHAPE_MISMATCH` naming the view, column, expected and found type. open-ketoan's current views pass as they are (to be confirmed by running the check, not assumed).
- **Provided (open-kiot):** the host registers a source at start, e.g. `provideReadView('bizcity_read.branches', { source: sql, version: 1 })`, where `sql` is a SELECT over the host's own tables returning the R columns; the core creates or replaces the view (`security_invoker`, read-only, `SELECT` to module roles) in its own migration step and records the source hash. Example for open-kiot (illustrative, table names to be taken from open-kiot): `SELECT tenant_id, code, name, NULL::text AS parent_code, active AS is_active FROM stores`.
- Either way `hostDescription()` then lists the provided views (proposed field `readViews`), and the plan checks `data.reads` before any migration, as F5 does now.

## 5. Degradation (already in code, L-336)

A missing view is judged on its own: degraded when the manifest's `degradation` names the view itself, the capability that provides it (`bizcity_read.ledger_*` ⇒ `ledger.query`), or the blanket `data.read-views`; otherwise READ_VIEW_MISSING. The view ⇒ capability table (`READ_VIEW_CAPABILITY` in `packages/platform/src/core/read-view-plan.ts`, merged in #1344 as 66db3fd4) moves into the catalogue file when this contract is accepted. <!-- [2026-12-31 05:31 PM Johnny Chu - Chu Hoàng Anh] OB-L1 read-view contract — the table's file after #1344 -->

## 6. Open questions

| id | question | proposed answer |
|---|---|---|
| Q-RV-1 | Is "provided" (core creates the view from host SQL) acceptable, or only "declared"? | both; open-kiot needs provided to avoid copying open-ketoan migrations |
| Q-RV-2 | Type check strict (exact `format_type`) or family (`text` ≈ `varchar`)? | family for text, exact for boolean / numeric / timestamptz |
| Q-RV-3 | Ledger views here or in the ledger port contract? | ledger port contract; this catalogue lists them only as "provided by `ledger.query`" |
| Q-RV-4 | Does `branches` need `level` / `unit_parent_code` as R for branch scope (`ctx.branchScope`)? | O until branch scope on non-ketoan hosts is designed (hr-map §6: UNKNOWN for open-kiot) |
| Q-RV-5 | Where does the catalogue file live? | `packages/contracts` next to the other contract data, versioned with the core |

## 7. Acceptance (when implemented)

Red first on each: (1) a declared view missing an R column is refused with READ_VIEW_SHAPE_MISMATCH; (2) a view without `security_invoker` is refused; (3) open-ketoan's real view definitions (fixture) pass; (4) a provided `branches` source on a host with no open-ketoan tables installs nhan-su HR-S actions (`ca.list`, `bang-cong.get`) under `oc_app`, and `nhan-vien.save` stays refused until DM04 exists there.
