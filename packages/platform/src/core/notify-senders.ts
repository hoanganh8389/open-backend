// @bizcity-layer P module-sdk
// [2026-12-28 06:56 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB13R2 — bộ gửi có sẵn cho kênh email / webhook của quy tắc thông báo (rubric OB13-R2):
//   app Lean bật bằng một lời gọi, không tự viết bộ gửi. Giao đi qua peer-delivery (nhận – gửi ngoài giao dịch – chốt, #1059): thử lại khi lỗi tạm,
//   dead khi lỗi vĩnh viễn (NotifySendError). Khoá / mật khẩu không bao giờ vào nhật ký, lỗi hay chi tiết lỗi.
/**
 * BUNDLED NOTIFICATION SENDERS.
 *
 *   registerBundledNotificationSenders(bundledSendersFromEnv());           // read BIZCITY_SMTP_URL / BIZCITY_MAIL_OUTBOX / BIZCITY_NOTIFY_WEBHOOK
 *   registerBundledNotificationSenders({ email: { outbox: './mail-outbox.jsonl' }, webhook: true }); // dev
 *
 * - email, `smtp`: built-in minimal SMTP client (node:net / node:tls, no dependency): implicit TLS (`smtps://`, port 465) or STARTTLS when the
 *   server offers it (`requireTls` refuses a server without it), AUTH PLAIN, one recipient per message, UTF-8 text body in base64. The address is the
 *   recipient's `users.email`. Reply 4xx / network / timeout ⇒ retry; 5xx or no address ⇒ permanent. Instance-level config, password from the env.
 * - email, `outbox`: development — appends one JSON line per message to a local file instead of sending (never use in production).
 * - webhook: one signed POST per (rule, event, recipient) to the tenant's URL. URL and signing secret live in the secrets store (`notify.webhook-url`,
 *   `notify.webhook-secret`, tenant scope; `setNotifyWebhook`). Headers: `bizcity-signature: t=<sec>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`
 *   (same scheme as app webhooks), `bizcity-timestamp`, `idempotency-key`. 2xx ⇒ sent; 429 / 5xx / network ⇒ retry (Retry-After honoured);
 *   other statuses ⇒ permanent. Not configured for a tenant ⇒ the rule records `skipped (channel_unconfigured)`.
 */
import { appendFile } from 'node:fs/promises';
import net from 'node:net';
import tls from 'node:tls';
import type { Kysely } from 'kysely';
import type { Db } from '../db/client.js';
import { egressFetch } from './egress.js';
import { NotifySendError, registerNotificationChannel, type ChannelMessage, type ChannelSender, type ExternalChannel } from './notify-rules.js';
import { secretsFor } from './secrets.js';
import { signHmac } from './sync-wire.js';

const any = (d: Db) => d as unknown as Kysely<any>;
const transient = (m: string, retryAfterSec?: number) => new NotifySendError(m, { permanent: false, ...(retryAfterSec !== undefined ? { retryAfterSec } : {}) });
const permanent = (m: string) => new NotifySendError(m, { permanent: true });

/**
 * SMTP server settings (instance level). `password` comes from the environment, never from code or the database.
 * @bizcity-role CTR INT
 */
export interface SmtpConfig { host: string; port: number; secure: boolean; user?: string; password?: string; requireTls?: boolean; timeoutMs?: number; tls?: tls.ConnectionOptions }
/**
 * Options of `registerBundledNotificationSenders`.
 * @bizcity-role CTR INT
 */
export interface BundledSendersOptions {
  /** `smtp` ⇒ send; `outbox` ⇒ append to a local JSONL file (development). `from` = envelope + header sender. */
  email?: { smtp: SmtpConfig; from: string } | { outbox: string; from?: string };
  /** Signed HTTP webhook per tenant (URL + secret in the secrets store). */
  webhook?: boolean | { timeoutMs?: number };
}

// ── email ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function emailOf(d: Db, tenantId: string, userId: string): Promise<string | null> {
  const r = await any(d).selectFrom('users').select('email').where('tenant_id', '=', tenantId).where('id', '=', userId).executeTakeFirst();
  const e = typeof r?.email === 'string' ? r.email.trim() : '';
  return /^[^\s@<>]+@[^\s@<>]+$/.test(e) ? e : null;
}
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const wrap76 = (s: string) => s.replace(/.{1,76}/g, (x) => `${x}\r\n`);
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const textOf = (m: ChannelMessage) => [m.body, m.link].filter((x): x is string => !!x).join('\n\n') || m.title;

/**
 * Build the RFC 5322 message (headers + base64 UTF-8 text body) of one notification e-mail.
 * @bizcity-role INT
 */
export function buildMail(from: string, to: string, m: ChannelMessage, at = new Date()): string {
  const domain = from.split('@')[1] ?? 'localhost';
  return [
    `From: ${from}`, `To: ${to}`, `Subject: ${header(m.title)}`, `Date: ${at.toUTCString()}`,
    `Message-ID: <${m.idempotencyKey.replace(/[^A-Za-z0-9.-]/g, '.')}@${domain}>`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(textOf(m))),
  ].join('\r\n');
}

/** One SMTP conversation; replies parsed line by line. Errors carry only the stage and the reply code (never credentials, never the reply text). */
async function smtpSend(cfg: SmtpConfig, from: string, to: string, data: string): Promise<void> {
  const timeoutMs = cfg.timeoutMs ?? 20_000;
  let sock: net.Socket = await new Promise((ok, no) => {
    const s = cfg.secure ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, ...cfg.tls }, () => ok(s)) : net.connect({ host: cfg.host, port: cfg.port }, () => ok(s));
    s.once('error', (e: NodeJS.ErrnoException) => no(transient(`smtp: connect ${e.code ?? 'error'}`)));
  });
  type Reply = { code: number; lines: string[] };
  let buf = '';
  let waiting: ((r: Reply) => void) | null = null;
  let failed: Error | null = null;
  let closed = false;
  const lines: string[] = [];
  const ready: Reply[] = []; // replies that arrived before anyone asked
  const onData = (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      lines.push(line);
      if (/^\d{3}( |$)/.test(line)) {
        const r = { code: Number(line.slice(0, 3)), lines: lines.splice(0) };
        if (waiting) { const w = waiting; waiting = null; w(r); } else ready.push(r);
      }
    }
  };
  let wake: (() => void) | null = null;
  const attach = (s: net.Socket) => {
    s.on('data', onData);
    s.on('error', (e: NodeJS.ErrnoException) => { failed = transient(`smtp: socket ${e.code ?? 'error'}`); wake?.(); });
    s.on('close', () => { closed = true; wake?.(); });
    s.setTimeout(timeoutMs, () => { failed = transient('smtp: timeout'); s.destroy(); });
  };
  attach(sock);
  const reply = (stage: string) => new Promise<Reply>((ok, no) => {
    const r0 = ready.shift();
    if (r0) { ok(r0); return; }
    if (failed || closed) { no(failed ?? transient(`smtp: closed at ${stage}`)); return; }
    const t = setTimeout(() => { waiting = null; wake = null; no(transient(`smtp: timeout at ${stage}`)); }, timeoutMs);
    waiting = (r) => { clearTimeout(t); wake = null; ok(r); };
    wake = () => { clearTimeout(t); waiting = null; wake = null; no(failed ?? transient(`smtp: closed at ${stage}`)); };
  });
  const expect = async (stage: string, ok: number[]) => {
    const r = await reply(stage);
    if (ok.includes(r.code)) return r;
    if (r.code >= 400 && r.code < 500) throw transient(`smtp: ${r.code} at ${stage}`);
    throw permanent(`smtp: ${r.code} at ${stage}`);
  };
  const cmd = async (line: string, stage: string, ok: number[]) => { sock.write(`${line}\r\n`); return expect(stage, ok); };
  try {
    await expect('greeting', [220]);
    let ehlo = await cmd('EHLO bizcity', 'ehlo', [250]);
    if (!cfg.secure) {
      const startTls = ehlo.lines.some((l) => /^250[- ]STARTTLS\b/i.test(l));
      if (startTls) {
        await cmd('STARTTLS', 'starttls', [220]);
        sock.removeAllListeners('data'); sock.removeAllListeners('timeout'); sock.removeAllListeners('close'); sock.removeAllListeners('error'); sock.on('error', () => undefined);
        sock = await new Promise((ok, no) => {
          const s = tls.connect({ socket: sock, servername: cfg.host, ...cfg.tls }, () => ok(s));
          s.once('error', (e: NodeJS.ErrnoException) => no(transient(`smtp: tls ${e.code ?? 'error'}`)));
        });
        attach(sock);
        ehlo = await cmd('EHLO bizcity', 'ehlo', [250]);
      } else if (cfg.requireTls) throw permanent('smtp: server offers no STARTTLS (requireTls)');
    }
    if (cfg.user) {
      sock.write(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.password ?? ''}`, 'utf8').toString('base64')}\r\n`);
      await expect('auth', [235]);
    }
    await cmd(`MAIL FROM:<${from}>`, 'mail-from', [250]);
    await cmd(`RCPT TO:<${to}>`, 'rcpt', [250, 251]);
    await cmd('DATA', 'data', [354]);
    sock.write(`${data.replace(/\r?\n\./g, '\r\n..')}\r\n.\r\n`);
    await expect('message', [250]);
    sock.write('QUIT\r\n');
  } finally {
    sock.end(); sock.destroy();
  }
}

function emailSender(o: NonNullable<BundledSendersOptions['email']>): ChannelSender {
  return {
    channel: 'email',
    configured: async () => true,
    async send(d, m) {
      const to = await emailOf(d, m.tenantId, m.userId);
      if (!to) throw permanent('email: recipient has no valid address');
      if ('outbox' in o) {
        await appendFile(o.outbox, `${JSON.stringify({ at: new Date().toISOString(), from: o.from ?? 'dev@localhost', to, subject: m.title, text: textOf(m), idempotencyKey: m.idempotencyKey, tenantId: m.tenantId, ruleId: m.ruleId, eventId: m.eventId })}\n`);
        return;
      }
      await smtpSend(o.smtp, o.from, to, buildMail(o.from, to, m));
    },
  };
}

// ── webhook ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Secret names of the tenant's notification webhook (module `notify`, tenant scope).
 * @bizcity-role CTR GRD
 */
export const NOTIFY_WEBHOOK_SECRETS = { url: 'notify.webhook-url', secret: 'notify.webhook-secret' } as const;
const notifySecrets = (d: Db, tenantId: string, actor = 'system:notify', readOnly = true) => secretsFor(d, { tenantId, module: 'notify', actor, readOnly });

/**
 * Store (or clear with `null`) the tenant's notification webhook: an `https://` (or `http://` for localhost) URL and the signing secret, both in the
 * secrets store. Call inside a write action / transaction of that tenant.
 * @bizcity-role GRD INT
 */
export async function setNotifyWebhook(trx: Db, tenantId: string, v: { url: string; secret: string } | null, actor: string): Promise<void> {
  const s = notifySecrets(trx, tenantId, actor, false);
  if (!v) { await s.delete(NOTIFY_WEBHOOK_SECRETS.url); await s.delete(NOTIFY_WEBHOOK_SECRETS.secret); return; }
  const u = new URL(v.url);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))) throw new Error('notify webhook: URL must be https:// (http:// only for localhost)');
  if (v.secret.length < 16) throw new Error('notify webhook: secret must be at least 16 characters');
  await s.set(NOTIFY_WEBHOOK_SECRETS.url, u.toString());
  await s.set(NOTIFY_WEBHOOK_SECRETS.secret, v.secret);
}

/**
 * Verify a notification webhook signature header (`t=<sec>,v1=<hex>`) against the raw body; rejects timestamps older than `toleranceSec`.
 * @bizcity-role GRD INT
 */
export function verifyNotifySignature(secret: string, body: string, headerValue: string, toleranceSec = 300, now = Math.floor(Date.now() / 1000)): boolean {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(headerValue ?? '');
  if (!m || Math.abs(now - Number(m[1])) > toleranceSec) return false;
  const want = signHmac(secret, body, Number(m[1])).slice(-64);
  let diff = 0;
  for (let i = 0; i < 64; i += 1) diff |= want.charCodeAt(i) ^ m[2]!.charCodeAt(i);
  return diff === 0;
}

function webhookSender(o: { timeoutMs?: number }): ChannelSender {
  const read = async (d: Db, tenantId: string) => {
    const s = notifySecrets(d, tenantId);
    return { url: await s.get(NOTIFY_WEBHOOK_SECRETS.url), secret: await s.get(NOTIFY_WEBHOOK_SECRETS.secret) };
  };
  return {
    channel: 'webhook',
    async configured(d, tenantId) { const c = await read(d, tenantId); return !!(c.url && c.secret); },
    async send(d, m) {
      const c = await read(d, m.tenantId);
      if (!c.url || !c.secret) throw permanent('webhook: not configured');
      const at = Math.floor(Date.now() / 1000);
      const body = JSON.stringify({ type: 'bizcity.notification', id: m.idempotencyKey, ruleId: m.ruleId, eventId: m.eventId, userId: m.userId, title: m.title, body: m.body, link: m.link, sentAt: new Date(at * 1000).toISOString() });
      let res: Response;
      try {
        res = await egressFetch('notify', c.url, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(o.timeoutMs ?? 10_000), body,
          headers: { 'content-type': 'application/json', 'user-agent': 'bizcity-notify/1', 'idempotency-key': m.idempotencyKey, 'bizcity-timestamp': String(at), 'bizcity-signature': signHmac(c.secret, body, at) },
        });
      } catch (e) {
        throw transient(`webhook: network ${(e as Error)?.name === 'TimeoutError' ? 'timeout' : 'error'}`);
      }
      await res.body?.cancel().catch(() => undefined); // body of the other side is never read nor logged
      if (res.status >= 200 && res.status < 300) return;
      if (res.status === 429 || res.status >= 500) {
        const ra = res.headers.get('retry-after');
        throw transient(`webhook: http ${res.status}`, ra && /^\d+$/.test(ra.trim()) ? Math.min(Number(ra.trim()), 3600) : undefined);
      }
      throw permanent(`webhook: http ${res.status}`);
    },
  };
}

// ── turn on ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Register the bundled email and / or webhook sender for notification rules; returns the channels registered. A channel that already has another
 * sender throws (one sender per channel).
 * @bizcity-role INT RNT
 */
export function registerBundledNotificationSenders(o: BundledSendersOptions): ExternalChannel[] {
  const out: ExternalChannel[] = [];
  if (o.email) { registerNotificationChannel(emailSender(o.email)); out.push('email'); }
  if (o.webhook) { registerNotificationChannel(webhookSender(o.webhook === true ? {} : o.webhook)); out.push('webhook'); }
  return out;
}

/**
 * Read bundled sender options from the environment: `BIZCITY_SMTP_URL` (`smtp://user@host:587`, `smtps://user@host:465`; `?requireTls=1`),
 * `BIZCITY_SMTP_PASSWORD`, `BIZCITY_MAIL_FROM`; or `BIZCITY_MAIL_OUTBOX` (local file, development); `BIZCITY_NOTIFY_WEBHOOK=1`.
 * A password inside the URL is refused (keep it in BIZCITY_SMTP_PASSWORD).
 * @bizcity-role INT RNT
 */
export function bundledSendersFromEnv(env: NodeJS.ProcessEnv = process.env): BundledSendersOptions {
  const o: BundledSendersOptions = {};
  if (env.BIZCITY_MAIL_OUTBOX) o.email = { outbox: env.BIZCITY_MAIL_OUTBOX, ...(env.BIZCITY_MAIL_FROM ? { from: env.BIZCITY_MAIL_FROM } : {}) };
  else if (env.BIZCITY_SMTP_URL) {
    const u = new URL(env.BIZCITY_SMTP_URL);
    if (u.password) throw new Error('BIZCITY_SMTP_URL must not contain a password — use BIZCITY_SMTP_PASSWORD');
    if (u.protocol !== 'smtp:' && u.protocol !== 'smtps:') throw new Error('BIZCITY_SMTP_URL must start with smtp:// or smtps://');
    if (!env.BIZCITY_MAIL_FROM) throw new Error('BIZCITY_MAIL_FROM is required with BIZCITY_SMTP_URL');
    const secure = u.protocol === 'smtps:';
    o.email = {
      from: env.BIZCITY_MAIL_FROM,
      smtp: { host: u.hostname, port: Number(u.port || (secure ? 465 : 587)), secure, ...(u.username ? { user: decodeURIComponent(u.username) } : {}),
        ...(env.BIZCITY_SMTP_PASSWORD ? { password: env.BIZCITY_SMTP_PASSWORD } : {}), requireTls: u.searchParams.get('requireTls') === '1' },
    };
  }
  if (env.BIZCITY_NOTIFY_WEBHOOK === '1' || env.BIZCITY_NOTIFY_WEBHOOK === 'true') o.webhook = true;
  return o;
}
