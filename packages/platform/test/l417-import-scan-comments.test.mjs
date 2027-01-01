// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 10:56 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-417 — the app-import reader of be-mat / ma-tran-app (tools/lib/import-scan.mjs) read an end-of-line comment inside
//   an import list as a name: G22 run 2 on v0.9.19 reported "app dùng tên lõi không còn web-shell/form-kit#// […] S047-48 …" for open-ketoan apps/web/src/components/ui.tsx:34.
//   The import below is that line's shape. Comments are not names; the real names around them still are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanImports } from '../../../tools/lib/import-scan.mjs';

test('L-417: comments inside an import list are not names (line and block comments)', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'l417-scan-'));
  try {
    mkdirSync(path.join(root, 'apps'), { recursive: true });
    writeFileSync(path.join(root, 'apps', 'ui.tsx'), [
      'import {',
      '  DIALOG_ATTR, isDialogEdit,',
      '  FORM_KIT_CSS, NumInput as CoreNumInput, // [2026-12-29 03:04 PM Johnny Chu - Chu Hoàng Anh] S047-48 — ô số của lõi khi lõi có chỗ cắm',
      '  /* block, note */ Money as CoreMoney,',
      "} from '@bizcity/web-shell/form-kit';",
      "const { a, /* b, */ c } = await import(core('platform/dist/core/x.js'));",
      '',
    ].join('\n'));
    const got = scanImports(root, ['apps']);
    const fk = got.find((x) => x.sub === 'form-kit');
    assert.deepEqual(fk?.names, ['DIALOG_ATTR', 'isDialogEdit', 'FORM_KIT_CSS', 'NumInput', 'Money']);
    const dyn = got.find((x) => x.sub === 'core/x');
    assert.deepEqual(dyn?.names, ['a', 'c']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
