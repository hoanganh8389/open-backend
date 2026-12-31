// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L1 DX-AT-08 — phiên bản lõi đọc từ packages/platform/package.json của lõi (không đoán), dùng chung cho
//   personal-assets.test.mjs (DX-AT-03 checks.rls) và doctor.test.mjs (DX-AT-08 giới hạn chờ). Bản trước rc của x.y.z tính là cũ hơn x.y.z.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { coreRoot } from '../core.mjs'; // TPL-5: the core is located by core.mjs

export const coreVersion = JSON.parse(readFileSync(path.join(coreRoot, 'packages', 'platform', 'package.json'), 'utf8')).version;
/** core ≥ want (x, y, z); a prerelease of x.y.z counts as older than x.y.z. */
export const coreAtLeast = (...want) => { const [n, pre] = coreVersion.split('-'); const v = n.split('.').map(Number); for (let i = 0; i < 3; i += 1) if (v[i] !== want[i]) return v[i] > want[i]; return !pre; };
