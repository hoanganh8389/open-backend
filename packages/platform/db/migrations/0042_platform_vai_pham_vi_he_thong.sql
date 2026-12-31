-- [2026-12-31 03:12 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331, owner approved 2026-12-31) — only members of the system role open the RLS system scope.
-- =============================================================================
-- 0042 the system role of this database: only its members may use bizcity.tenant_scope = 'all'.
--   Before (0038/0039): bizcity.tenant_scope is a user setting (USERSET), so ANY login — the runtime role included — could set 'all' for itself
--   (SQL injection, or a module's own SQL) and read every tenant. RLS trusted the session's own word.
--   Now the policy honours 'all' only when current_user is a member of bizcity_system_role():
--     · the migrating owner (granted below): migrate, module migrations, backup;
--     · superusers (always members);
--     · the system login `<runtime role>_sys` that `migrate` creates next to the runtime login (APP_RUNTIME_PASSWORD);
--     (withSystemScope under DB_SET_ROLE from the owner login switches back to that login for its fixed queries.)
--   The runtime role is never a member: setting 'all' there gives nothing beyond its tenant.
--   One role PER DATABASE: `bizcity_sys_<12 hex>` from the database name (bizcity_system_role(), below). Two installs on one PostgreSQL server never share it. The role has no
--   table rights of its own and no login; membership is the whole point. Needs CREATEROLE, as the runtime role does. A restore onto another server: `migrate` creates the role again (ensureSystemRole).
-- =============================================================================
-- [2026-12-31 05:21 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the name is computed from the CURRENT database name, the same function body in every database: two databases share
--   no role, a database cloned from the template gets its own without any step, a dump restored under another name gets that name's role, and the
--   core objects are byte-identical between installs (AT-30). A database RENAMED by hand needs `migrate` to create the role of its new name; until then
--   system scope fails loudly (NOT_READY SYSTEM_SCOPE_NOT_MEMBER), never 0 rows. Always 24 characters (63-byte limit), reproducible (AT-28 B4).
CREATE OR REPLACE FUNCTION public.bizcity_system_role() RETURNS text LANGUAGE sql STABLE PARALLEL SAFE
  AS $f$ SELECT 'bizcity_sys_' || left(md5('bizcity-system@1:' || current_database()), 12) $f$;
COMMENT ON FUNCTION public.bizcity_system_role() IS 'Tên vai hệ thống của database này: thành viên của nó mới mở được bizcity.tenant_scope = ''all'' (0042, H1).';

DO $$
DECLARE r text := public.bizcity_system_role();
BEGIN
  IF to_regrole(r) IS NULL THEN
    BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', r);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; -- a parallel migrate of the same database created it at the same moment
    -- [2026-12-31 04:44 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — no CREATEROLE (some hosted PostgreSQL): stop with a code and the remedy; the whole file rolls back,
    --   so the policy stays as it was and the migration stays pending (writes held, #1279). Never a database without its system role.
    WHEN insufficient_privilege THEN
      RAISE EXCEPTION 'BIZCITY_SYSTEM_ROLE_CREATE: % cannot create the system role % (needs CREATEROLE)', current_user, r
        USING ERRCODE = 'insufficient_privilege', HINT = format('as a superuser (or a login with CREATEROLE) run: CREATE ROLE %I NOLOGIN; GRANT %I TO %I WITH ADMIN OPTION; then migrate again', r, r, current_user);
    END;
  END IF;
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    -- PG16: the creator's own automatic grant has SET FALSE; grant again so the owner can SET ROLE to it (withSystemScope under DB_SET_ROLE)
    BEGIN
      IF current_setting('server_version_num')::int >= 160000 THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', r, current_user);
      ELSIF NOT pg_has_role(current_user, r, 'MEMBER') THEN EXECUTE format('GRANT %I TO %I', r, current_user);
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      -- the role was made by another login (e.g. a superuser): already a member is enough; otherwise say what to run
      IF NOT pg_has_role(current_user, r, 'MEMBER') THEN
        RAISE EXCEPTION 'BIZCITY_SYSTEM_ROLE_GRANT: % cannot grant itself the system role %', current_user, r
          USING HINT = format('as a superuser run: GRANT %I TO %I WITH ADMIN OPTION; then migrate again', r, current_user);
      END IF;
    END;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  SELECT CASE WHEN COALESCE(current_setting('bizcity.tenant_scope', true) = 'all', false) AND to_regrole(public.bizcity_system_role()) IS NOT NULL
              THEN pg_has_role(current_user, public.bizcity_system_role(), 'MEMBER') ELSE false END
      OR row_tenant IS NULL
      OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, false)
$function$;
COMMENT ON FUNCTION public.bizcity_tenant_visible(bigint) IS 'RLS theo đơn vị, đóng khi thiếu đơn vị: bizcity.tenant_id = đơn vị của dòng; dòng hệ thống (tenant_id NULL) luôn thấy; bizcity.tenant_scope = ''all'' thấy mọi đơn vị CHỈ khi current_user là thành viên vai hệ thống bizcity_system_role() (0042, H1).';
