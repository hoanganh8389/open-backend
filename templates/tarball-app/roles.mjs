// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — the app's limited roles (OB-L0 2026-12-29 Q3: viewer = documents:read).
//   Imported by main.mjs and ops.mjs so `node ops.mjs user add … --role viewer` and the running server see the same roles.
//   registerRoles comes from @bizcity/server on a core newer than 0.9.17; an older core has no limited roles (feature check, no crash).
import * as server from '@bizcity/server';

export const APP_ROLES = [
  { key: 'viewer', label: 'Viewer', permissions: ['documents:read'] },
  // [2026-12-31 04:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — a main role with no rights of its own: the person works only where a role is given for a place (e.g. viewer for one org unit, README "Notes per unit")
  { key: 'member', label: 'Member (rights only where a role is given)', permissions: [] },
];
if (typeof server.registerRoles === 'function') server.registerRoles('tarball-app', APP_ROLES);

// [2026-12-31 12:29 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 (J04) — an API key scope for a program that works with the sample collection:
//   hello:write carries what hello.note needs (documents:read + documents:write, the permissions of the collection; in this template no other collection uses them). A key never manages keys,
//   users or roles, whatever its scopes. registerApiScopes comes from @bizcity/server on a core newer than 0.9.18 (feature check, no crash).
export const API_SCOPES = { 'hello:write': ['documents:read', 'documents:write'] };
if (typeof server.registerApiScopes === 'function') server.registerApiScopes('tarball-app', API_SCOPES);

// [2027-01-02 08:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-432 (owner approved (a) 2027-01-02) — this template's small tenants work without place assignments: a person's main role
//   (viewer, member, …) counts as a seat over the whole tenant, so the list and every row action see the same notes. ADR-0024: the core default is "no",
//   because "nobody assigned a place" is not "every place"; an app that gives people places (branches, units) keeps the default or decides per role.
//   definePrimarySeatPolicy comes from @bizcity/server on a core newer than 0.9.19 (feature check, no crash).
if (typeof server.definePrimarySeatPolicy === 'function') server.definePrimarySeatPolicy(() => 'tenant');
