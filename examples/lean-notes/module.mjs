// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 05:27 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF03 — collection mẫu của hành trình Lean (LF-03): một defineEntity + một vai đọc, không engine mới
/**
 * Lean collection sample (LF-03): one `defineEntity` is the whole server side of a "notes" collection.
 * The core generates typed CRUD over HTTP (list · get · create · update · archive · export · import), each a `defineAction`
 * with permission check, input validation, Idempotency-Key, evidence and the `lean.note.changed` event.
 *
 * Access rules (policy B — "signed-in read, writer write"):
 *   read  = `documents:read`  ⇒ any signed-in person whose role holds it (role `lean_reader` below, owners hold everything)
 *   write = `documents:write` ⇒ owners / roles holding it; a `lean_reader` gets 403 FORBIDDEN on create / update / archive
 *   tenant isolation = PostgreSQL RLS on the table (migrations/9201_lean_note.sql) — another tenant gets 404 / an empty list
 *   guests (no session) get 401 on every route.
 * Per-record owner-only rules (policy A) are not available yet: they need per-collection record rules (rubric OB03-R2, lane OB-L1).
 *
 * Temporary relative import: `examples/*` is not in the pnpm workspace yet (see ../_deps.mjs).
 */
import { defineEntity, field } from '../../packages/platform/dist/entity/entity.js';
import { registerRoles } from '../../packages/platform/dist/core/roles.js';

export const LEAN_APP = 'lean-notes';
export const READER_ROLE = 'lean_reader';

/** Role that may read the collection but not write it. Call once at start-up (roles live in code, ADR-0027 D1). */
export function registerLeanRoles() {
  registerRoles(LEAN_APP, [{ key: READER_ROLE, label: 'Notes reader', permissions: ['documents:read'] }]);
}

export const Note = defineEntity({
  key: 'lean.note', label: 'Note', class: 'record', storage: { table: 'lean_note' }, lifecycle: 'archive',
  permissions: { read: 'documents:read', write: 'documents:write' }, path: '/api/v1/lean/notes',
  fields: {
    title: field.text('Title', { max: 200, search: true }),
    body: field.text('Body', { max: 4000, default: '', list: false }),
    pinned: field.bool('Pinned', { default: false }),
  },
});

/** Every generated action of the collection, ready for `mountActions(app, NOTE_ACTIONS)`. */
export const NOTE_ACTIONS = Object.values(Note.actions);
