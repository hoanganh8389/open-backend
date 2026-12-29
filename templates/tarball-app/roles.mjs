// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — the app's limited roles (OB-L0 2026-12-29 Q3: viewer = documents:read).
//   Imported by main.mjs and ops.mjs so `node ops.mjs user add … --role viewer` and the running server see the same roles.
//   registerRoles comes from @bizcity/server on a core newer than 0.9.17; an older core has no limited roles (feature check, no crash).
import * as server from '@bizcity/server';

export const APP_ROLES = [
  { key: 'viewer', label: 'Viewer', permissions: ['documents:read'] },
];
if (typeof server.registerRoles === 'function') server.registerRoles('tarball-app', APP_ROLES);
