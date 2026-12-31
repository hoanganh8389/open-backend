// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-07 11:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — a module imports only the public SDK (@bizcity/module-sdk), never @bizcity/platform.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as sdk from '@bizcity/module-sdk';

const { defineModule, defineAction, z } = sdk;

const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));
const ping = defineAction({
  id: 'hello.ping.get', title: 'Ping', permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: z.object({ ok: z.boolean(), module: z.string() }),
  expose: { http: { method: 'GET', path: '/api/v1/hello/ping' } },
  async handler() { return { ok: true, module: manifest.key }; },
});
// [2026-12-28 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — one sample collection: the core generates list · get · create · update · archive over HTTP (permission, validation, Idempotency-Key, evidence)
// [2026-12-28 07:04 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — defineEntity arrived in core 0.9.17; on an older core (AT-33 starts from 0.8.0-beta.7) the module still loads, without the collection
const note = sdk.defineEntity ? sdk.defineEntity({
  key: 'hello.note', label: 'Note', class: 'record', storage: { table: 'hello_note' }, lifecycle: 'archive',
  path: '/api/v1/hello/notes',
  // [2026-12-31 04:15 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — each note sits at one org unit (field unit, an id of the unit tree). A role given for a unit sees and writes only the notes of that unit and
  //   the units under it; a role over the whole tenant (the owner) sees all. Needs a core newer than 0.9.18 and a unit tree (see README "Notes per unit");
  //   A core without `access` (0.9.18 and older: no defineCollection) gets the same two permissions as before, and every reader sees every note.
  // [2026-12-31 04:19 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — a core takes `access` or `permissions`, never both
  ...(sdk.defineCollection ? { access: { list: 'documents:read', view: 'documents:read', create: 'documents:write', update: 'documents:write', delete: 'documents:write', place: { orgUnit: 'unit' } } }
    : { permissions: { read: 'documents:read', write: 'documents:write' } }),
  // [2026-12-31 02:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 secret — one protected field (J05): the core's sensitive masking (S005-F4-1). sensitive: true ⇒ the value shows only to callers with the write permission
  //   (documents:write: the owner, a key with hello:write); everyone else reads a masked value, and writing it without that permission is refused. Column: migrations/0102.
  fields: { title: sdk.field.text('Title', { max: 200, search: true }), body: sdk.field.text('Body', { max: 4000, default: '', list: false }), secret: sdk.field.text('Secret', { max: 500, default: '', list: false, sensitive: true }),
    unit: sdk.field.text('Unit', { max: 64, default: '' }) }, // [2026-12-31 04:15 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — column: migrations/0103
}) : null;
// [2026-12-28 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — a screen for the collection: the console (and any web-shell app) draws list · form · detail from it; skipped on a core without defineScreen
const screen = note && sdk.defineScreen ? sdk.defineScreen({ entity: 'hello.note', views: ['list', 'form', 'detail'], actions: ['create', 'update', 'archive'] }) : null;
// `dir` = the folder whose code hash is recorded at install and checked at start
export default { ...defineModule({ manifest, actions: [ping, ...Object.values(note?.actions ?? {})], entities: note ? [note] : [], ...(screen ? { screens: [screen] } : {}) }), dir: fileURLToPath(new URL('.', import.meta.url)) };
