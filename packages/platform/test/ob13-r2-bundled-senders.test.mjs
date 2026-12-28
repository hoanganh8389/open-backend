// [2026-12-28 06:59 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB13R2 — bộ gửi có sẵn cho quy tắc thông báo (rubric OB13-R2) trên Postgres thật, máy SMTP giả + máy webhook giả
//   chạy trên cổng cục bộ (không khoá thật): email SMTP giao một lần, 4xx ⇒ thử lại, 5xx ⇒ dead; outbox (dev) ghi tệp; webhook ký HMAC kiểm được, 5xx ⇒ thử lại,
//   4xx ⇒ dead; bí mật / mật khẩu không ở last_error, nhật ký, chi tiết lỗi; giao dịch nghiệp vụ huỷ ⇒ không gửi; đơn vị chưa cấu hình ⇒ skipped.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob13_r2_senders');
const { emitEvent, registerSubscribers, dispatchOnce } = await import('../dist/core/events.js');
const { dispatchPeersOnce, setPeerLogger } = await import('../dist/core/peer-delivery.js');
const N = await import('../dist/core/notify-rules.js');
const S = await import('../dist/core/notify-senders.js');
const { useSecretsMasterKey } = await import('../dist/core/secrets.js');
const { db } = await import('../dist/db/client.js');

const SMTP_PASS = 'mat-khau-smtp-RAT-bi-mat-123';
const HOOK_SECRET = 'whsec_bi-mat-ky-webhook-0123456789';
const logs = [];
setPeerLogger({ warn: (o, m) => logs.push(JSON.stringify(o) + (m ?? '')), error: (o, m) => logs.push(JSON.stringify(o) + (m ?? '')) });

// ── máy SMTP giả ──
const mails = [];
const smtpRule = new Map(); // địa chỉ ⇒ mảng mã trả cho RCPT (lấy dần), hết ⇒ 250
let smtpAuth = null;
const smtp = net.createServer((s) => {
  let data = null; let buf = '';
  s.write('220 fake ESMTP\r\n');
  s.on('data', (ch) => {
    buf += ch.toString('utf8');
    if (data !== null) {
      const end = buf.indexOf('\r\n.\r\n');
      if (end < 0) return;
      mails.push({ ...data, raw: buf.slice(0, end) }); buf = buf.slice(end + 5); data = null; s.write('250 queued\r\n'); return;
    }
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^EHLO/i.test(line)) s.write('250-fake\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH PLAIN /i.test(line)) { smtpAuth = Buffer.from(line.slice(11), 'base64').toString('utf8'); s.write(smtpAuth === `\0bot@lean.vn\0${SMTP_PASS}` ? '235 ok\r\n' : '535 no\r\n'); }
      else if (/^MAIL FROM:/i.test(line)) { s.state = { from: line.slice(10) }; s.write('250 ok\r\n'); }
      else if (/^RCPT TO:/i.test(line)) {
        const to = line.slice(8).replace(/[<>]/g, ''); const q = smtpRule.get(to) ?? [];
        const code = q.length ? q.shift() : 250; s.state.to = to; s.write(`${code} rcpt\r\n`);
      } else if (/^DATA/i.test(line)) { data = { ...s.state }; s.write('354 go\r\n'); if (buf) s.emit('data', Buffer.alloc(0)); return; }
      else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end(); }
      else s.write('500 ?\r\n');
    }
  });
  s.on('error', () => undefined);
});
// ── máy webhook giả ──
const hooks = [];
const hookPlan = []; // mã trả lần lượt; hết ⇒ 200
const web = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    const code = hookPlan.length ? hookPlan.shift() : 200;
    hooks.push({ headers: req.headers, body, code }); res.writeHead(code); res.end('{}');
  });
});

let t1, t2, c, smtpPort, hookUrl;
const mailRule = N.defineNotificationRule({ id: 'r2.mail', module: 'r2', on: 'r2.don.mail', to: (e) => e.data.to, title: (e) => `Đơn ${e.data.no} mới`, body: 'Có đơn mới', link: (e) => `/app/r2/${e.data.no}`, channels: ['email'] });
const hookRule = N.defineNotificationRule({ id: 'r2.hook', module: 'r2', on: 'r2.don.hook', to: (e) => e.data.to, title: (e) => `Đơn ${e.data.no}`, channels: ['webhook'] });
const MAIL = 'r2.mail.email', HOOK = 'r2.hook.webhook';

before(async () => {
  await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok)); smtpPort = smtp.address().port;
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok)); hookUrl = `http://127.0.0.1:${web.address().port}/hook`;
  useSecretsMasterKey(Buffer.alloc(32, 7).toString('hex'));
  N.resetNotificationChannelsForTest();
  S.registerBundledNotificationSenders({ email: { from: 'bot@lean.vn', smtp: { host: '127.0.0.1', port: smtpPort, secure: false, user: 'bot@lean.vn', password: SMTP_PASS, timeoutMs: 5000 } }, webhook: { timeoutMs: 5000 } });
  if (!url) return;
  t1 = await themDonVi(url, 'r2-a'); t2 = await themDonVi(url, 'r2-b');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t, email] of [[51, t1, 'u51@lean.vn'], [52, t1, 'u52@lean.vn'], [53, t1, 'u53@lean.vn'], [54, t1, 'khong-co-dia-chi'], [55, t2, 'u55@lean.vn']]) {
    await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'owner', true)", [id, t, email]);
  }
  await db.transaction().execute((trx) => S.setNotifyWebhook(trx, t1, { url: hookUrl, secret: HOOK_SECRET }, 'user:51'));
  registerSubscribers([...mailRule, ...hookRule]);
});
after(async () => { smtp.close(); web.close(); await c?.end(); await db.destroy(); useSecretsMasterKey(undefined); });

let seq = 0;
const phat = (t, type, data) => db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type, subject: `r2.don:${++seq}`, source: 'r2', data, actor: { kind: 'system', id: 'r2' } }));
const giao = async (ch, ev) => (await c.query('SELECT status, attempts, last_error FROM event_deliveries WHERE consumer = $1 AND event_id = $2', [ch, ev])).rows[0];
const denHan = (ch) => c.query("UPDATE event_deliveries SET next_at = now() - interval '1 second' WHERE consumer = $1 AND status = 'pending'", [ch]);
const chay = async (ch) => { await dispatchOnce(); return dispatchPeersOnce({ channels: [ch] }); };
const khongLo = async (secret) => {
  const rows = (await c.query("SELECT coalesce(string_agg(coalesce(last_error, ''), '|'), '') s FROM event_deliveries")).rows[0].s;
  assert.equal(rows.includes(secret), false, 'không ở last_error');
  assert.equal(logs.join('\n').includes(secret), false, 'không ở nhật ký');
};

test('cấu hình từ môi trường: mật khẩu trong URL bị từ chối; smtps mặc định cổng 465; outbox', () => {
  assert.throws(() => S.bundledSendersFromEnv({ BIZCITY_SMTP_URL: 'smtp://u:pw@h:587', BIZCITY_MAIL_FROM: 'a@b.vn' }), /must not contain a password/);
  const o = S.bundledSendersFromEnv({ BIZCITY_SMTP_URL: 'smtps://bot%40lean.vn@mail.lean.vn?requireTls=1', BIZCITY_SMTP_PASSWORD: 'x', BIZCITY_MAIL_FROM: 'bot@lean.vn', BIZCITY_NOTIFY_WEBHOOK: '1' });
  assert.deepEqual(o.email.smtp, { host: 'mail.lean.vn', port: 465, secure: true, user: 'bot@lean.vn', password: 'x', requireTls: true });
  assert.equal(o.webhook, true);
  assert.deepEqual(S.bundledSendersFromEnv({ BIZCITY_MAIL_OUTBOX: '/tmp/o.jsonl' }).email, { outbox: '/tmp/o.jsonl' });
  assert.equal(S.bundledSendersFromEnv({}).email, undefined);
});

test('email SMTP: giao đúng một lần, đúng người, xác thực đúng; giao lại không gửi thêm', { skip }, async () => {
  const ev = await phat(t1, 'r2.don.mail', { no: 'DH-1', to: ['51'] });
  assert.equal((await chay(MAIL)).done, 1);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'u51@lean.vn'); assert.equal(mails[0].from, '<bot@lean.vn>');
  assert.match(mails[0].raw, /Subject: =\?UTF-8\?B\?/);
  const text = Buffer.from(mails[0].raw.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.equal(text, 'Có đơn mới\n\n/app/r2/DH-1');
  await c.query("UPDATE event_deliveries SET status = 'pending', next_at = now(), done_at = NULL WHERE consumer = $1 AND event_id = $2", [MAIL, ev]);
  assert.equal((await dispatchPeersOnce({ channels: [MAIL] })).done, 1);
  assert.equal(mails.length, 1, 'không gửi lần hai');
});

test('email SMTP: 451 ⇒ thử lại rồi gửi; 550 / không địa chỉ ⇒ dead sau khi người khác xong; mật khẩu không lộ', { skip }, async () => {
  mails.length = 0;
  smtpRule.set('u52@lean.vn', [451]);
  const ev = await phat(t1, 'r2.don.mail', { no: 'DH-2', to: ['51', '52'] });
  const r1 = await chay(MAIL);
  assert.equal(r1.retry, 1);
  assert.deepEqual(mails.map((m) => m.to), ['u51@lean.vn']);
  assert.match((await giao(MAIL, ev)).last_error, /smtp: 451 at rcpt/);
  await denHan(MAIL);
  assert.equal((await dispatchPeersOnce({ channels: [MAIL] })).done, 1);
  assert.deepEqual(mails.map((m) => m.to), ['u51@lean.vn', 'u52@lean.vn'], 'mỗi người một thư');

  mails.length = 0;
  smtpRule.set('u53@lean.vn', [550]);
  const ev2 = await phat(t1, 'r2.don.mail', { no: 'DH-3', to: ['51', '53', '54'] });
  const r2 = await chay(MAIL);
  assert.equal(r2.dead, 1, 'lỗi vĩnh viễn ⇒ dead, không thử lại');
  assert.deepEqual(mails.map((m) => m.to), ['u51@lean.vn'], 'người còn lại vẫn nhận');
  assert.match((await giao(MAIL, ev2)).last_error, /smtp: 550 at rcpt|no valid address/);
  await khongLo(SMTP_PASS);
});

test('email outbox (dev): ghi tệp, không mở kết nối SMTP', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ob13r2-'));
  const file = path.join(dir, 'outbox.jsonl');
  N.resetNotificationChannelsForTest();
  S.registerBundledNotificationSenders({ email: { outbox: file }, webhook: true });
  try {
    mails.length = 0;
    await phat(t1, 'r2.don.mail', { no: 'DH-4', to: ['52'] });
    assert.equal((await chay(MAIL)).done, 1);
    assert.equal(mails.length, 0);
    assert.ok(existsSync(file));
    const line = JSON.parse(readFileSync(file, 'utf8').trim());
    assert.equal(line.to, 'u52@lean.vn'); assert.equal(line.subject, 'Đơn DH-4 mới');
  } finally {
    N.resetNotificationChannelsForTest();
    S.registerBundledNotificationSenders({ email: { from: 'bot@lean.vn', smtp: { host: '127.0.0.1', port: smtpPort, secure: false, user: 'bot@lean.vn', password: SMTP_PASS, timeoutMs: 5000 } }, webhook: { timeoutMs: 5000 } });
  }
});

test('webhook: chữ ký HMAC kiểm được; 500 ⇒ thử lại, gửi được một lần; 400 ⇒ dead; bí mật không lộ', { skip }, async () => {
  hooks.length = 0;
  hookPlan.push(500);
  const ev = await phat(t1, 'r2.don.hook', { no: 'DH-5', to: ['51'] });
  assert.equal((await chay(HOOK)).retry, 1);
  assert.match((await giao(HOOK, ev)).last_error, /webhook: http 500/);
  await denHan(HOOK);
  assert.equal((await dispatchPeersOnce({ channels: [HOOK] })).done, 1);
  assert.deepEqual(hooks.map((h) => h.code), [500, 200]);
  const ok = hooks[1];
  assert.ok(S.verifyNotifySignature(HOOK_SECRET, ok.body, ok.headers['bizcity-signature']), 'chữ ký đúng');
  assert.equal(S.verifyNotifySignature(HOOK_SECRET, ok.body.replace('DH-5', 'DH-X'), ok.headers['bizcity-signature']), false, 'thân bị sửa ⇒ sai');
  assert.equal(S.verifyNotifySignature('bi-mat-khac-0123456789', ok.body, ok.headers['bizcity-signature']), false);
  assert.equal(ok.headers['bizcity-timestamp'], /t=(\d+)/.exec(ok.headers['bizcity-signature'])[1]);
  assert.equal(ok.headers['idempotency-key'], `r2.hook:${ev}:51:webhook`);
  assert.equal(JSON.parse(ok.body).title, 'Đơn DH-5');
  assert.equal(hooks[0].headers['idempotency-key'], ok.headers['idempotency-key'], 'thử lại cùng khoá');
  // giao lại ⇒ không gửi thêm (dấu sent)
  await c.query("UPDATE event_deliveries SET status = 'pending', next_at = now(), done_at = NULL WHERE consumer = $1 AND event_id = $2", [HOOK, ev]);
  await dispatchPeersOnce({ channels: [HOOK] });
  assert.equal(hooks.length, 2);

  hookPlan.push(400);
  const ev2 = await phat(t1, 'r2.don.hook', { no: 'DH-6', to: ['52'] });
  assert.equal((await chay(HOOK)).dead, 1, '4xx ⇒ dead');
  assert.match((await giao(HOOK, ev2)).last_error, /webhook: http 400/);
  await khongLo(HOOK_SECRET);
  assert.equal(JSON.stringify(hooks.map((h) => h.body)).includes(HOOK_SECRET), false, 'không gửi bí mật đi');
});

test('đơn vị chưa cấu hình webhook ⇒ skipped (channel_unconfigured); giao dịch nghiệp vụ huỷ ⇒ không gửi', { skip }, async () => {
  hooks.length = 0; mails.length = 0;
  await phat(t2, 'r2.don.hook', { no: 'DH-7', to: ['55'] });
  assert.equal((await chay(HOOK)).done, 1);
  assert.equal(hooks.length, 0);
  assert.deepEqual((await c.query("SELECT status, reason FROM notification_deliveries WHERE tenant_id = $1 AND channel = 'webhook'", [t2])).rows, [{ status: 'skipped', reason: 'channel_unconfigured' }]);
  await assert.rejects(db.transaction().execute(async (trx) => {
    await emitEvent(trx, { tenantId: t1, type: 'r2.don.hook', subject: 'r2.don:huy', source: 'r2', data: { no: 'H', to: ['51'] }, actor: { kind: 'system', id: 'r2' } });
    await emitEvent(trx, { tenantId: t1, type: 'r2.don.mail', subject: 'r2.don:huy2', source: 'r2', data: { no: 'H', to: ['51'] }, actor: { kind: 'system', id: 'r2' } });
    throw new Error('huỷ giao dịch nghiệp vụ');
  }), /huỷ/);
  await dispatchOnce();
  await dispatchPeersOnce({ channels: [HOOK, MAIL] });
  assert.equal(hooks.length, 0); assert.equal(mails.length, 0);
});
