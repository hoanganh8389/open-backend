// [2026-12-31 05:26 PM Johnny Chu - Chu Hoàng Anh] APP-WRITE-DOOR — cửa ghi do app chủ mở cho khoá app: đóng khi chưa mở, kiểm chủ từng bản ghi, hàm kiểm hỏng ⇒ từ chối.
//   Fastify + authPlugin thật; danh tính giả qua registerApiKeyResolver nên không cần CSDL.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { readdirSync, readFileSync } from 'node:fs';
import * as A from '../dist/core/auth.js';

const KIOT = `door_kiot_${'x'.repeat(24)}`, PLAIN = `door_thuong_${'x'.repeat(24)}`, PATH = '/api/v1/retail/facts';
const ownsBody = (app, body) => Array.isArray(body?.facts) && body.facts.length > 0 && body.facts.every((f) => typeof f.factKey === 'string' && f.factKey.startsWith(`${app}.`));
let app, ran = 0;
before(async () => {
  A.registerApiKeyResolver({ prefix: 'door_', resolve: async (_r, key) => ({ tenantId: '1', actor: 'x', actorName: 'x', kind: 'apikey', role: null, permissions: new Set(), ...(key === KIOT ? { app: 'kiot' } : {}) }) });
  app = Fastify();
  await app.register(A.authPlugin);
  for (const p of [PATH, '/api/v1/khac']) app.post(p, async () => { ran++; return { ok: true }; });
  app.get(PATH, async () => ({ ok: true }));
  await app.ready();
});
after(async () => { await app.close(); A.resetApiKeyResolvers(); A.resetAppWriteRoutes(); });
beforeEach(() => { A.resetAppWriteRoutes(); ran = 0; });
const send = async (key, facts, url = PATH) => { const r = await app.inject({ method: 'POST', url, headers: { 'x-api-key': key }, payload: { facts } }); return r.statusCode === 200 ? 'OK' : r.json().code; };
const fact = (k) => ({ factKey: k });

test('chưa mở cửa ⇒ khoá app bị từ chối; mở rồi ⇒ chỉ đúng đường đó, đường khác vẫn đóng', async () => {
  assert.equal(await send(KIOT, [fact('kiot.shift:1')]), 'FORBIDDEN');
  A.registerAppWriteRoute({ owner: 'ke-toan', path: PATH, ownsBody });
  assert.equal(await send(KIOT, [fact('kiot.shift:1')]), 'OK');
  assert.equal(await send(KIOT, [fact('kiot.shift:1')], '/api/v1/khac'), 'FORBIDDEN');
  assert.equal(ran, 1);
});

test('một bản ghi của app khác là từ chối cả yêu cầu, handler không chạy', async () => {
  A.registerAppWriteRoute({ owner: 'ke-toan', path: PATH, ownsBody });
  assert.equal(await send(KIOT, [fact('kiot.shift:1'), fact('crm.shift:1')]), 'FORBIDDEN');
  assert.equal(await send(KIOT, []), 'FORBIDDEN');
  assert.equal(ran, 0);
});

test('hàm kiểm ném lỗi, trả Promise hoặc giá trị không phải true ⇒ từ chối', async () => {
  for (const bad of [() => { throw new Error('hỏng'); }, async () => true, () => 1, () => undefined]) {
    A.resetAppWriteRoutes();
    A.registerAppWriteRoute({ owner: 'ke-toan', path: PATH, ownsBody: bad });
    assert.equal(await send(KIOT, [fact('kiot.shift:1')]), 'FORBIDDEN');
  }
  assert.equal(ran, 0);
});

test('khoá thường và đường đọc không đổi', async () => {
  A.registerAppWriteRoute({ owner: 'ke-toan', path: PATH, ownsBody });
  assert.equal(await send(PLAIN, [fact('crm.shift:1')]), 'OK');
  assert.equal((await app.inject({ method: 'GET', url: PATH, headers: { 'x-api-key': KIOT } })).statusCode, 200);
});

test('không mở được đường của lõi, đường sai khuôn, đường đã có chủ, hoặc thiếu hàm kiểm', () => {
  const open = (o) => () => A.registerAppWriteRoute({ owner: 'ke-toan', path: PATH, ownsBody, ...o });
  for (const path of ['/api/v1/documents/batch', '/api/v1/apps/ticket', '/api/v1/auth/login', '/api/v1/api-keys']) assert.throws(open({ path }), /thuộc lõi/);
  for (const path of ['/mcp', '/api/v1/', '/api/v1/a/:id', '/api/v1/*', '/api/v1/A']) assert.throws(open({ path }), /phải dạng/);
  assert.throws(open({ owner: 'Ke Toan' }), /sai khuôn/);
  assert.throws(open({ ownsBody: undefined }), /thiếu ownsBody/);
  open({})();
  assert.throws(open({ owner: 'crm' }), /đã được ke-toan mở/);
});

test('mọi đoạn đường lõi đang khai trong mã đều nằm trong vùng cấm', () => {
  const areas = new Set();
  for (const pkg of ['platform', 'server', 'catalog']) {
    const root = new URL(`../../${pkg}/src/`, import.meta.url);
    for (const f of readdirSync(root, { recursive: true })) if (/\.ts$/.test(f)) for (const m of readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8').matchAll(/['"`]\/api\/v1\/([a-z][a-z-]*)/g)) areas.add(m[1]);
  }
  assert.ok(areas.size > 30, `chỉ quét được ${areas.size} đoạn`);
  const open = [...areas].filter((a) => { try { A.registerAppWriteRoute({ owner: 'thu', path: `/api/v1/${a}`, ownsBody }); return true; } catch { return false; } });
  assert.deepEqual(open, []);
});
