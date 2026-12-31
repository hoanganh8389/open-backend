// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// TE-1 đợt 10 (T01): so bề mặt công khai — MẤT / ĐỔI / CHƯA KHAI / app dùng tên lõi không còn; bộ quét import chung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compare, fp, stable, usage } from '../../../tools/be-mat.mjs';
import { scanImports } from '../../../tools/lib/import-scan.mjs';

const snap = { entries: [{ key: 'platform/a#f', sig: '(x: number) => void', fp: fp('(x: number) => void') }, { key: 'platform/a#g', sig: 'string', fp: fp('string') }] };
const used = (keys) => new Map(keys.map((k) => [k, { usedBy: new Set(['examples']) }]));

test('be-mat: không đổi gì ⇒ sạch', () => {
  const now = new Map([['platform/a#f', '(x: number) => void'], ['platform/a#g', 'string']]);
  const r = compare(snap, now, used(['platform/a#f']));
  assert.deepEqual([r.lost, r.changed, r.undeclared, r.appMissing], [[], [], [], []]);
});
test('be-mat: tên mất ⇒ MẤT; chữ ký khác ⇒ ĐỔI', () => {
  const now = new Map([['platform/a#f', '(x: string) => void']]);
  const r = compare(snap, now, used([]));
  assert.deepEqual(r.lost, ['platform/a#g']);
  assert.equal(r.changed.length, 1);
  assert.equal(r.changed[0].key, 'platform/a#f');
});
test('be-mat: app dùng tên còn mà chưa khai ⇒ CHƯA KHAI; tên lõi không còn và chưa từng khai ⇒ báo riêng (appMissing)', () => {
  const now = new Map([['platform/a#f', '(x: number) => void'], ['platform/a#g', 'string'], ['platform/b#h', 'number']]);
  const r = compare(snap, now, used(['platform/b#h', 'platform/c#gone']));
  assert.deepEqual(r.undeclared, ['platform/b#h']);
  assert.deepEqual(r.appMissing, ['platform/c#gone']);
});
test('import-scan: bắt import thường và dạng core(\'<gói>/dist/<đường>.js\'', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'bm-'));
  mkdirSync(path.join(root, 'apps'));
  writeFileSync(path.join(root, 'apps/x.mjs'), "import { a, type B as C } from '@bizcity/platform/core/actions';\nconst { d, e: f } = await import(core('platform/dist/db/migrate.js'));\n");
  const got = scanImports(root, ['apps']);
  assert.deepEqual(got.map((x) => [x.pkg, x.sub, x.names.join(',')]), [['platform', 'core/actions', 'a,B'], ['platform', 'db/migrate', 'd,e']]);
  assert.equal(usage([{ app: 'x', root, dirs: ['apps'] }]).size, 4);
});
// [2026-12-10 09:16 PM Johnny Chu - Chu Hoàng Anh] L-167 — chặn tái phát: `@ketoan/contracts` là gói của app, không phải gói lõi
test('import-scan: @ketoan/contracts (gói của app) không bị coi là gói lõi', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'bm-'));
  mkdirSync(path.join(root, 'apps'));
  writeFileSync(path.join(root, 'apps/x.mjs'), "import { returnsAtOpening } from '@ketoan/contracts';\nimport { a } from '@bizcity/contracts';\n");
  const got = scanImports(root, ['apps']);
  assert.deepEqual(got.map((x) => x.spec), ['@bizcity/contracts']); // chỉ gói lõi; @ketoan/contracts bị bỏ qua
});

// [2026-12-13 11:02 PM Johnny Chu - Chu Hoàng Anh] L-209
test('be-mat: số định danh symbol của trình biên dịch không làm chữ ký "đổi"; đổi kiểu thật vẫn bị bắt', () => {
  const sig = (id, type = 'string') => stable(`type = { __@asyncDispose@${id}: () => Promise<void>; a: ${type} }`);
  assert.equal(sig(5217), sig(5224));
  assert.notEqual(sig(5217), sig(5217, 'number'));
});

// [2026-12-31 04:49 AM Johnny Chu - Chu Hoàng Anh] OB-L2 L-326 — thứ tự union / khoá đối tượng in ra theo thứ tự trình biên dịch gặp literal ⇒ không phải đổi API;
//   tuple, tham số, đối số generic, overload, thêm / bớt / đổi tên thành viên vẫn là ĐỔI.
const one = (was, now) => compare({ entries: [{ key: 'platform/a#x', sig: was, fp: fp(was) }] }, new Map([['platform/a#x', now]]), used([])).changed.length;
test('be-mat L-326: đảo thứ tự thành viên union / đối tượng ⇒ không ĐỔI', () => {
  assert.equal(one('ActionDef<ZodObject<{ status: ZodEnum<{ active: "active"; pending_approval: "pending_approval"; must_change_password: "must_change_password"; }>; }, $strip>>',
    'ActionDef<ZodObject<{ status: ZodEnum<{ active: "active"; must_change_password: "must_change_password"; pending_approval: "pending_approval"; }>; }, $strip>>'), 0);
  assert.equal(one('(kind: "item" | "contact", now?: number): string | null', '(kind: "contact" | "item", now?: number): null | string'), 0);
  assert.equal(one('{ b: string; a: number; }', '{ a: number; b: string; }'), 0);
  assert.equal(one('type = { x: 1; } | { y: 2; }', 'type = { y: 2; } | { x: 1; }'), 0);
});
test('be-mat L-326: thay đổi thật vẫn ĐỔI (thêm / bớt / đổi tên thành viên, đảo tham số, đảo tuple, đảo overload, đảo đối số generic)', () => {
  for (const [was, now] of [
    ['{ a: number; b: string; }', '{ a: number; b: string; c: boolean; }'],
    ['{ a: number; b: string; }', '{ a: number; }'],
    ['{ a: number; b: string; }', '{ a: number; bb: string; }'],
    ['ZodEnum<{ x: "x"; y: "y"; }>', 'ZodEnum<{ x: "x"; z: "z"; }>'],
    ['(a: string, b: number): void', '(b: number, a: string): void'],
    ['(p: [string, number]): void', '(p: [number, string]): void'],
    ['(a: string): number | (b: number): string', '(b: number): string | (a: string): number'],
    ['{ m(a: X): Y; m(b: Z): W; }', '{ m(b: Z): W; m(a: X): Y; }'],
    ['Map<string, number>', 'Map<number, string>'],
    ['(x: "a|b"): void', '(x: "a" | "b"): void'],
  ]) assert.equal(one(was, now), 1, `${was} ⇒ ${now}`);
});
