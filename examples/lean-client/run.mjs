#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 06:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — an external JS consumer of a Lean install (templates/tarball-app), through the OB07 client
//   `@bizcity/web-shell/api-client`: sign in, create notes with Idempotency-Key (a resend returns the same row), page the list, read all rows, sign out.
//   Runs against any running app: BASE, TENANT, EMAIL, PASSWORD from the environment. Prints one JSON summary; exits 1 on the first failure.
//   Outside this repo, import from '@bizcity/web-shell/api-client' (release tarball) instead of the relative path below — examples/* is not in the workspace.
import { createClient, isApiError } from '../../packages/web-shell/dist/api-client.js';

const need = (k) => { const v = process.env[k]?.trim(); if (!v) { console.error(`set ${k}`); process.exit(2); } return v; };
const base = need('BASE'); const tenantCode = need('TENANT'); const email = need('EMAIL'); const password = need('PASSWORD');
const tag = process.env.RUN_TAG ?? Date.now().toString(36);

const api = createClient({ base });
const out = { signedIn: false, created: [], resendSameId: false, pages: [], all: 0, guestList: null, afterLogout: null };
await api.login({ tenantCode, email, password });
out.signedIn = true;
for (let i = 1; i <= 3; i += 1) {
  const n = await api.call('hello.note.create', { title: `note ${i} (${tag})`, body: 'from lean-client' }, { idempotencyKey: `lean-client-${tag}-${i}` });
  out.created.push(String(n.id));
}
const again = await api.call('hello.note.create', { title: `note 1 (${tag})`, body: 'from lean-client' }, { idempotencyKey: `lean-client-${tag}-1` });
out.resendSameId = String(again.id) === out.created[0];
let cursor;
do {
  const page = await api.list('hello.note.list', { limit: 2, ...(cursor ? { cursor } : {}) });
  out.pages.push(page.items.length);
  cursor = page.nextCursor ?? undefined;
} while (cursor && out.pages.length < 20);
for await (const _ of api.listAll('hello.note.list', { limit: 2 })) out.all += 1;
// [2026-12-28 07:00 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — check the revoked token over raw HTTP; the SDK lookup after logout only sees guest routes
// after logout the client forgets the session and its route table shrinks to what a guest may call; the old token itself is revoked server-side
const old = api.token();
await api.logout();
try { await api.list('hello.note.list', { limit: 2 }); out.guestList = 'allowed'; } catch (e) { out.guestList = isApiError(e) ? e.code : String(e); }
const raw = await fetch(`${base.replace(/\/+$/, '')}/api/v1/hello/notes?limit=2`, { headers: { authorization: `Bearer ${old}` } });
out.afterLogout = `${raw.status} ${(await raw.json().catch(() => ({}))).error?.code ?? ''}`.trim();
console.log(JSON.stringify(out));
