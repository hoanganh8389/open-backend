// @bizcity-layer P permissions
// [2026-11-06 00:20 AM Johnny Chu - Chu Hoàng Anh] PHASE-028 — W3 đợt 1: cửa vào của bộ tính quyền thuần (không CSDL); phần đọc CSDL thêm sau khi W1 (user_role_assignments) merge
// [2026-11-09 03:00 PM kiennt] PHASE-028 — S028-16 (D-AUTH-22): bỏ widen (Nới) khỏi cửa vào
// [2026-12-29 03:38 AM Johnny Chu - Chu Hoàng Anh] OB03-R2c — creatorLimit
// [2026-12-29 04:04 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-VW — listLimits, localDayBefore
export { authorize, batchAuthorize, checkConditions, creatorLimit, explain, listLimits, localDayBefore, matchPattern, ORG_PATH_SEP, scopeContains, scopeOf } from './engine.js';
export type { AuthorizeInput, AuthzExplained, CreatorLimit, ListSide, AuthzPrincipal, AuthzTraceStep } from './engine.js';
export { buildCatalog, codePermissions, CORE_PERMISSION_META, diffCatalog, meaningHash } from './catalog.js';
export type { CatalogDiff, CatalogEntry, SeenRow } from './catalog.js';
export { legacyAssignment, systemRole, systemRoles, SYSTEM_ROLE_PREFIX, systemRoleKeys } from './legacy.js';
