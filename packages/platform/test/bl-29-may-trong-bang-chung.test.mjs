// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-27 04:30 PM Johnny Chu - Chu Hoàng Anh] BL-29 — máy trong bằng chứng (open-ketoan UAT83, FR83): mỗi lần ghi có ai, với ghế nào, ở máy nào,
//   lúc nào — kể cả lần thất bại trong handler. Máy là mã do máy khách giữ, gửi qua header `x-bizcity-machine`; sai khuôn thì bỏ, không từ chối.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip } from './_csdl.mjs';
import { world } from './_workspace.mjs';

const W = await world('oc_t_bl29');
const { db } = await import('../dist/db/client.js');
const { z } = await import('zod');
const A = await import('../dist/core/actions.js');
const C = await import('@bizcity/contracts').catch(() => import('../../contracts/dist/index.js'));
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { registerErrorHandler } = await import('../dist/core/http.js');

let lead;
const MAY = 'may-7f3a2c:quay-1';
const ghi = A.defineAction({ id: 'wst.may.ghi', title: 'Ghi', permission: 'wst:sign', effect: 'write', idempotency: 'optional', sideEffects: ['documents'],
  input: z.object({ hong: z.boolean().default(false) }), output: z.object({ ok: z.boolean() }), expose: { http: { method: 'POST', path: '/api/v1/wst/may' } },
  async handler(_ctx, { hong }) { if (hong) throw new Error('hỏng giữa chừng'); return { ok: true }; } });
const dong = async (key) => (await W.c.query("SELECT result_ok, actor, created_at, after_data FROM audit_logs WHERE action = 'wst.may.ghi' AND idempotency_key = $1", [key])).rows[0];
const dongLoi = async () => (await W.c.query("SELECT result_ok, actor, created_at, after_data FROM audit_logs WHERE action = 'wst.may.ghi' AND NOT result_ok ORDER BY id DESC LIMIT 1")).rows[0];

before(async () => {
  if (!W.url) return;
  lead = await W.role('lead', ['wst:read', 'wst:sign']);
  for (const i of [1, 10]) await W.user(i, i === 1 ? 'owner' : 'staff');
  await W.give(10, lead, 'branch', 7);
});
after(async () => { await W.c?.end(); await db.destroy(); });

test('header name and accepted shape are part of the contract', () => {
  assert.equal(C.WORKSPACE_MACHINE_HEADER, 'x-bizcity-machine');
  for (const ok of ['a', MAY, 'f1e2d3c4-0000-4000-8000-000000000001', 'x'.repeat(80)]) assert.ok(C.MACHINE_ID_PATTERN.test(ok), ok);
  for (const bad of ['', 'x'.repeat(81), 'có dấu', 'a b', '<script>', 'a/b']) assert.ok(!C.MACHINE_ID_PATTERN.test(bad), bad);
});

test('a write carries who, which seat, which machine and when — success and failure in the handler alike', { skip }, async () => {
  const auth = W.auth(10, W.t1, 'staff', ['wst:sign', 'wst:read']);
  const seat = `tenant:${lead}@branch:7`;
  await A.runAction(ghi, {}, { auth, requestId: 'r1', idempotencyKey: 'bl29-ok-1', seat, machine: MAY });
  const r = await dong('bl29-ok-1');
  assert.equal(r.result_ok, true); assert.equal(r.actor, 'user:10'); assert.ok(r.created_at instanceof Date);
  assert.equal(r.after_data.notes.seat, seat); assert.equal(r.after_data.notes.machine, MAY);

  await assert.rejects(A.runAction(ghi, { hong: true }, { auth, requestId: 'r2', seat, machine: MAY }));
  const f = await dongLoi();
  assert.equal(f.result_ok, false); assert.equal(f.actor, 'user:10');
  assert.deepEqual(f.after_data.notes, { seat, machine: MAY });
});

test('no machine, or a machine of the wrong shape: nothing recorded, the write is not refused; machine is not part of the request identity', { skip }, async () => {
  const auth = W.auth(10, W.t1, 'staff', ['wst:sign']);
  await A.runAction(ghi, {}, { auth, requestId: 'r3', idempotencyKey: 'bl29-none-1' });
  assert.equal((await dong('bl29-none-1')).after_data.notes?.machine, undefined);
  await A.runAction(ghi, {}, { auth, requestId: 'r4', idempotencyKey: 'bl29-bad-1', machine: '<script>alert(1)</script>' });
  assert.equal((await dong('bl29-bad-1')).after_data.notes?.machine, undefined);
  const again = await A.runAction(ghi, {}, { auth, requestId: 'r5', idempotencyKey: 'bl29-bad-1', machine: 'may-khac' });
  assert.equal(again.meta.idempotency, 'replayed', 'same key from another machine is the same request');
  await assert.rejects(A.runAction(ghi, { hong: true }, { auth, requestId: 'r6' }));
  assert.equal((await dongLoi()).after_data.notes, undefined, 'a failure with neither seat nor machine adds no notes');
});

test('over HTTP the core reads the header the client sends', { skip }, async () => {
  const app = Fastify(); app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler); registerErrorHandler(app);
  app.decorateRequest('auth', null); app.addHook('onRequest', async (req) => { req.auth = W.auth(10, W.t1, 'staff', ['wst:sign']); });
  A.mountActions(app, [ghi]); await app.ready();
  try {
    const res = await app.inject({ method: 'POST', url: '/api/v1/wst/may', payload: {}, headers: { 'idempotency-key': 'bl29-http-1', [C.WORKSPACE_MACHINE_HEADER]: MAY } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((await dong('bl29-http-1')).after_data.notes.machine, MAY);
  } finally { await app.close(); }
});
