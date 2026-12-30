// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] OB-L4 #1169 — JOBS_ACTIONS mounted over real HTTP (createServer + Fastify + Postgres, runtime role oc_app):
//   the server boots; core.jobs.cancel keeps its rule "exactly one of slot / eventId" (400 VALIDATION_ERROR over HTTP), cancels one waiting run by eventId,
//   refuses a run that is no longer waiting, and refuses a caller without settings:write. Before the fix createServer threw
//   ".omit() cannot be used on object schemas containing refinements".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_jobs_http');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

let seedOnce; // one seed per database (the second seed is refused: the unit already has an admin)
const seeded = () => (seedOnce ??= F.seedConsoleApp(url));
test('JOBS_ACTIONS over HTTP: boots, cancel validates and cancels one waiting run, a reader is refused', { skip }, async () => {
  const who = await seeded();
  await F.opsActions(); // registers obc.digest / obc.export / obc.audit-copy
  const { JOBS_ACTIONS } = await import('../../platform/dist/core/jobs-actions.js');
  const s = await F.consoleServer({ actions: [...JOBS_ACTIONS] }); // every jobs action, cancel included
  handles.push(s);
  const login = async (p) => {
    const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: p });
    assert.equal(r.statusCode, 200, r.body);
    return { authorization: `Bearer ${r.json().data.accessToken}` };
  };
  const owner = await login(who.owner);
  let k = 0;
  const post = (h, u, payload) => s.app.inject({ method: 'POST', url: u, headers: { ...h, 'idempotency-key': `jobs-http-${Date.now()}-${++k}` }, payload });
  const ops = Object.values((await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: owner })).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id);
  for (const id of ['core.jobs.list', 'core.jobs.run', 'core.jobs.cancel']) assert.ok(ops.includes(id), `${id} is mounted`);

  // the rule of the input still holds over HTTP: exactly one of slot / eventId
  const both = await post(owner, '/api/v1/jobs/obc.digest/cancel', { slot: '2026-12-23T09:15', eventId: randomUUID() });
  assert.equal(both.statusCode, 400, both.body);
  assert.equal(both.json().error.code, 'VALIDATION_ERROR');
  const none = await post(owner, '/api/v1/jobs/obc.digest/cancel', {});
  assert.equal(none.statusCode, 400, none.body);
  assert.equal(none.json().error.code, 'VALIDATION_ERROR');
  assert.equal((await post(owner, '/api/v1/jobs/obc.digest/cancel', { slot: '23/12/2026' })).statusCode, 400, 'slot keeps its format');

  // cancel one waiting run by eventId
  const ran = await post(owner, '/api/v1/jobs/obc.digest/run', { id: 'obc.digest' });
  assert.equal(ran.statusCode, 200, ran.body);
  const eventId = ran.json().data.eventId;
  const pending = async () => (await s.app.inject({ method: 'GET', url: '/api/v1/jobs', headers: owner })).json().data.items.find((i) => i.id === 'obc.digest').pending;
  const before = await pending();
  const cancelled = await post(owner, '/api/v1/jobs/obc.digest/cancel', { eventId, reason: 'test' });
  assert.equal(cancelled.statusCode, 200, cancelled.body);
  assert.deepEqual(cancelled.json().data, { id: 'obc.digest', eventId, cancelled: true });
  assert.equal(await pending(), before - 1, 'the run no longer waits');
  const again = await post(owner, '/api/v1/jobs/obc.digest/cancel', { eventId });
  assert.equal(again.statusCode, 409, again.body);
  assert.equal(again.json().error.details?.reason, 'JOB_RUN_NOT_PENDING');
  assert.equal((await post(owner, '/api/v1/jobs/obc.digest/cancel', { eventId: randomUUID() })).statusCode, 404, 'an unknown run');

  const reader = await login(who.reader);
  assert.equal((await post(reader, '/api/v1/jobs/obc.digest/cancel', { eventId })).statusCode, 403, 'settings:write is checked by the server');
});

// [2026-12-30 01:58 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-294: "Run now" on a core schedule that the app never registered (core.auth-cleanup, the import cleanup) answered 200
//   with an event id while nothing was queued: no receiver ⇒ no delivery row ⇒ pending stays 0 and cancel on that id is 404. The run must either really wait
//   (pending + 1, cancellable) or be refused with NOT_READY / JOB_NOT_REGISTERED and leave nothing behind.
test('Run now on a schedule nobody registered is refused (never a 200 for a run that will not happen); once registered it queues and cancels', { skip }, async () => {
  const who = await seeded();
  await F.opsActions();
  const { JOBS_ACTIONS } = await import('../../platform/dist/core/jobs-actions.js');
  const J = await import('../../platform/dist/core/jobs.js');
  const { listSubscribers } = await import('../../platform/dist/core/events.js');
  const s = await F.consoleServer({ actions: [...JOBS_ACTIONS] });
  handles.push(s);
  const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who.owner });
  const owner = { authorization: `Bearer ${r.json().data.accessToken}` };
  let k = 0;
  const post = (u, payload) => s.app.inject({ method: 'POST', url: u, headers: { ...owner, 'idempotency-key': `jobs-l294-${Date.now()}-${++k}` }, payload });
  const items = async () => (await s.app.inject({ method: 'GET', url: '/api/v1/jobs', headers: owner })).json().data.items;
  const id = 'core.auth-cleanup';
  assert.ok((await items()).some((i) => i.id === id && i.kind === 'schedule'), 'the core schedule is listed (defined by the core)');
  assert.ok(!listSubscribers().some((x) => x.id === id), 'precondition: the app did not register it');
  const pending = async () => (await items()).find((i) => i.id === id).pending;
  const before = await pending();
  const ran = await post(`/api/v1/jobs/${id}/run`, { id });
  assert.notEqual(ran.statusCode, 200, `no 200 for a run nobody will take: ${ran.body}`);
  assert.equal(ran.statusCode, 503, ran.body);
  assert.equal(ran.json().error.code, 'NOT_READY');
  assert.equal(ran.json().error.details?.reason, 'JOB_NOT_REGISTERED');
  assert.match(String(ran.json().error.details?.remedy), /registerJobs/);
  assert.equal(await pending(), before, 'nothing was queued');

  // positive control: once registered, the same Run now really waits and can be cancelled
  const { AUTH_JOBS } = await import('../../platform/dist/core/auth-actions.js');
  J.registerJobs(AUTH_JOBS);
  const ok = await post(`/api/v1/jobs/${id}/run`, { id });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(await pending(), before + 1, 'the run waits');
  const c = await post(`/api/v1/jobs/${id}/cancel`, { eventId: ok.json().data.eventId, reason: 'test' });
  assert.equal(c.statusCode, 200, c.body);
  assert.equal(await pending(), before);
});
