// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 05:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G5 (owner 2026-12-30) — core.events.dead on real Postgres: a delivery killed by the dispatcher shows up with
//   when it died, its last error cut to 500 characters and never the event payload; another tenant's dead rows stay invisible; reports:read is required;
//   pages of 50 with an opaque cursor walk every row exactly once; a forged cursor is refused.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'kysely';
import { csdlMoi, themDonVi, nguoi, ma, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_events_read');
const { emitEvent, defineSubscriber, registerSubscribers, dispatchOnce } = await import('../dist/core/events.js');
const { eventsDeadAction, eventsRecentAction, EVENTS_READ_ACTIONS, EVENTS_ACTIONS } = await import('../dist/core/events-actions.js');
const { runAction } = await import('../dist/core/actions.js');
const { db } = await import('../dist/db/client.js');
const { withKnownTenant } = await import('../dist/core/security/tenant-bind.js');

let t1, t2;
let k = 0;
before(async () => {
  if (skip) return;
  t1 = await themDonVi(url, 'evr1');
  t2 = await themDonVi(url, 'evr2');
});
after(async () => { if (!skip) await db.destroy(); });
const tx = (fn, t) => withKnownTenant(db, t, () => db.transaction().execute(fn));
const goi = (action, input, t, ...perms) => runAction(action, input, { auth: nguoi(t, 1, ...perms), requestId: `r-evr-${++k}` });
const SECRET = 'S3CRET-PAYLOAD-evr';
const LONG = 'x'.repeat(900);

test('contract: GET /api/v1/system/events/dead, reports:read, read-only, no MCP / assistant; EVENTS_ACTIONS keeps its two actions', () => {
  const a = eventsDeadAction;
  assert.deepEqual([a.id, a.expose.http.method, a.expose.http.path, a.permission, a.effect, a.expose.mcp, a.expose.ai], ['core.events.dead', 'GET', '/api/v1/system/events/dead', 'reports:read', 'read', false, 'deny']);
  assert.ok(EVENTS_READ_ACTIONS.includes(a));
  assert.deepEqual(EVENTS_ACTIONS.map((x) => x.id), ['core.events.status', 'core.events.replay'], 'an app mounting EVENTS_ACTIONS gets the same contract as before');
});

test('a delivery the dispatcher killed: deadAt set, last error ≤ 500 chars, no payload; another tenant sees nothing of it', { skip }, async () => {
  registerSubscribers([defineSubscriber({ id: 'evr.hong', module: 'evr', on: ['evr.item.failed'], retry: { maxAttempts: 1 }, async handle() { throw new Error(LONG); } })]);
  const at0 = Date.now();
  const id1 = await tx((trx) => emitEvent(trx, { tenantId: t1, type: 'evr.item.failed', subject: 'evr.item:1', source: 'evr', data: { secret: SECRET }, actor: { kind: 'system', id: 'evr' } }), t1);
  const id2 = await tx((trx) => emitEvent(trx, { tenantId: t2, type: 'evr.item.failed', subject: 'evr.item:t2', source: 'evr', data: { secret: SECRET }, actor: { kind: 'system', id: 'evr' } }), t2);
  assert.equal((await dispatchOnce({ tenantId: t1 })).dead, 1);
  assert.equal((await dispatchOnce({ tenantId: t2 })).dead, 1);

  const r = (await goi(eventsDeadAction, {}, t1, 'reports:read')).data;
  assert.deepEqual(r.items.map((i) => i.eventId), [id1], 'only this tenant');
  const it = r.items[0];
  assert.deepEqual([it.consumer, it.type, it.subject, it.attempts], ['evr.hong', 'evr.item.failed', 'evr.item:1', 1]);
  assert.ok(it.lastError && it.lastError.length <= 500 && it.lastError.startsWith('xxx'), 'last error cut to 500');
  assert.ok(it.deadAt, 'deadAt recorded when the dispatcher marks the delivery dead');
  assert.ok(Math.abs(Date.parse(it.deadAt) - at0) < 120_000, 'deadAt is when it died');
  assert.deepEqual(Object.keys(it).sort(), ['attempts', 'consumer', 'deadAt', 'eventId', 'lastError', 'subject', 'type']);
  assert.ok(!JSON.stringify(r).includes(SECRET), 'never the payload');
  assert.equal(r.nextCursor, null);

  const r2 = (await goi(eventsDeadAction, {}, t2, 'reports:read')).data;
  assert.deepEqual(r2.items.map((i) => i.eventId), [id2]);
  assert.equal((await goi(eventsDeadAction, { consumer: 'evr.khac' }, t1, 'reports:read')).data.items.length, 0, 'consumer filter');
});

test('permission: reports:read is required', { skip }, async () => {
  assert.equal(await ma(goi(eventsDeadAction, {}, t1, 'documents:read')), 'FORBIDDEN');
});

test('paging: 120 dead rows ⇒ 50 + 50 + 20, each once, newest event first; a forged cursor is refused', { skip }, async () => {
  registerSubscribers([defineSubscriber({ id: 'evr.page', module: 'evr', on: ['evr.item.paged'], async handle() {} })]);
  const ids = [];
  for (let i = 0; i < 120; i++) ids.push(await tx((trx) => emitEvent(trx, { tenantId: t1, type: 'evr.item.paged', subject: `evr.item:p${i}`, source: 'evr', data: { secret: SECRET }, actor: { kind: 'system', id: 'evr' } }), t1));
  await tx((trx) => sql`UPDATE event_deliveries SET status = 'dead', attempts = 3, last_error = 'gãy', done_at = now() WHERE tenant_id = ${t1} AND consumer = 'evr.page'`.execute(trx), t1);
  const seen = [];
  let cursor;
  const sizes = [];
  do {
    const p = (await goi(eventsDeadAction, { consumer: 'evr.page', ...(cursor ? { cursor } : {}) }, t1, 'reports:read')).data;
    sizes.push(p.items.length);
    for (const i of p.items) { assert.equal(i.consumer, 'evr.page'); seen.push(i.eventId); }
    assert.ok(!JSON.stringify(p).includes(SECRET));
    cursor = p.nextCursor;
  } while (cursor);
  assert.deepEqual(sizes, [50, 50, 20]);
  assert.equal(new Set(seen).size, 120, 'each row once');
  assert.deepEqual(seen, [...ids].sort().reverse(), 'newest event first (uuid v7)');
  // without the consumer filter the earlier dead row of evr.hong is there too
  let all = 0; cursor = undefined;
  do { const p = (await goi(eventsDeadAction, cursor ? { cursor } : {}, t1, 'reports:read')).data; all += p.items.length; cursor = p.nextCursor; } while (cursor);
  assert.equal(all, 121);
  for (const bad of ['khong-phai-base64!', Buffer.from('{"a":1}').toString('base64url'), Buffer.from('["not-a-uuid","evr.page"]').toString('base64url')]) {
    assert.equal(await ma(goi(eventsDeadAction, { cursor: bad }, t1, 'reports:read')), 'VALIDATION_ERROR', bad);
  }
});

// [2026-12-30 06:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G6 (owner 2026-12-30, option B) — core.events.recent: newest events of the tenant, metadata + delivery counts,
//   never the payload; another tenant's events stay invisible; reports:read; pages of 50 walk every event once; a forged cursor is refused.
//   Runs after the G5 cases above: t1 then holds 121 events (1 failed + 120 paged), t2 holds 1.
test('core.events.recent contract: GET /api/v1/system/events/recent, reports:read, read-only, no MCP / assistant', () => {
  const r = eventsRecentAction;
  assert.deepEqual([r.id, r.expose.http.method, r.expose.http.path, r.permission, r.effect, r.expose.mcp, r.expose.ai], ['core.events.recent', 'GET', '/api/v1/system/events/recent', 'reports:read', 'read', false, 'deny']);
  assert.ok(EVENTS_READ_ACTIONS.includes(r));
});

test('core.events.recent: newest first, metadata + delivery counts, no payload, tenant-scoped, type filter, permission', { skip }, async () => {
  const p = (await goi(eventsRecentAction, {}, t1, 'reports:read')).data;
  assert.equal(p.items.length, 50);
  assert.ok(!JSON.stringify(p).includes(SECRET), 'never the payload');
  assert.deepEqual(Object.keys(p.items[0]).sort(), ['actorId', 'actorKind', 'deliveries', 'eventId', 'occurredAt', 'source', 'subject', 'type']);
  const ids = p.items.map((i) => i.eventId);
  assert.deepEqual(ids, [...ids].sort().reverse());
  const failed = (await goi(eventsRecentAction, { type: 'evr.item.failed' }, t1, 'reports:read')).data;
  assert.equal(failed.items.length, 1);
  assert.deepEqual([failed.items[0].subject, failed.items[0].source, failed.items[0].actorKind, failed.items[0].actorId], ['evr.item:1', 'evr', 'system', 'evr']);
  assert.deepEqual(failed.items[0].deliveries, { pending: 0, done: 0, dead: 1, skipped: 0 });
  assert.ok(!Number.isNaN(Date.parse(failed.items[0].occurredAt)));
  const other = (await goi(eventsRecentAction, {}, t2, 'reports:read')).data;
  assert.deepEqual(other.items.map((i) => i.subject), ['evr.item:t2'], 'only its own tenant');
  assert.equal(await ma(goi(eventsRecentAction, {}, t1, 'documents:read')), 'FORBIDDEN');
});

test('core.events.recent paging: 121 events ⇒ 50 + 50 + 21, each once; a forged cursor is refused', { skip }, async () => {
  const seen = []; const sizes = [];
  let cursor;
  do {
    const p = (await goi(eventsRecentAction, cursor ? { cursor } : {}, t1, 'reports:read')).data;
    sizes.push(p.items.length); seen.push(...p.items.map((i) => i.eventId));
    cursor = p.nextCursor;
  } while (cursor);
  assert.deepEqual(sizes, [50, 50, 21]);
  assert.equal(new Set(seen).size, 121);
  assert.deepEqual(seen, [...seen].sort().reverse());
  for (const bad of ['%%%', Buffer.from('["a","b"]').toString('base64url'), Buffer.from('["not-a-uuid"]').toString('base64url')]) {
    assert.equal(await ma(goi(eventsRecentAction, { cursor: bad }, t1, 'reports:read')), 'VALIDATION_ERROR', bad);
  }
});
