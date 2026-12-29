// @bizcity-layer P permissions
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:16 AM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027, L-273) — địa chỉ khách sau máy chủ web, dùng CHUNG thuật toán với giới hạn tốc độ (core/rate-limit › clientIp, OB15-R2);
//   tệp này chỉ kiểm danh sách khai (từ chối kiểu "tin tất cả") và đặt `req.ip`. Không bật trustProxy của Fastify vì nó tin luôn X-Forwarded-Host.
import { isIP } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { clientIp } from '../rate-limit.js';

/** Widest IPv4 range accepted, so that "trust everyone" cannot be written as a range: 10.0.0.0/8 is allowed, 0.0.0.0/1 is not. */
const MIN_PREFIX = 8;

/**
 * Check a list of trusted proxies: exact IP addresses or IPv4 CIDR ranges of at least /8. Names, wildcards, booleans, hop counts, IPv6 ranges and wider ranges
 * are refused with an error naming the entry. Returns the list trimmed, IPv6 addresses in their short form, for `clientIp` / `isTrustedProxy` (`core/rate-limit`).
 * @bizcity-role GRD
 */
export function parseTrustedProxies(list: unknown): string[] {
  if (!Array.isArray(list)) throw new Error('trustedProxies must be a list of IP addresses or IPv4 CIDR ranges');
  return (list as unknown[]).map((x) => {
    const bad = (why: string): never => { throw new Error(`trustedProxies: ${JSON.stringify(x)} ${why}`); };
    const m = typeof x === 'string' ? /^([0-9a-fA-F.:]+)(?:\/(\d{1,3}))?$/.exec(x.trim()) : null;
    const v = m ? isIP(m[1]!) : 0;
    if (!m || !v) return bad('is not an IP address or IPv4 CIDR range');
    if (v === 6) {
      if (m[2] !== undefined) return bad('is an IPv6 range: list the exact addresses');
      const short = new URL(`http://[${m[1]}]`).hostname.slice(1, -1);
      return short.startsWith('::ffff:') ? bad('is an IPv4 address: write it as IPv4') : short;
    }
    if (m[2] === undefined) return m[1]!;
    if (Number(m[2]) > 32) return bad('has an invalid prefix length');
    if (Number(m[2]) < MIN_PREFIX) return bad(`is too wide (at least /${MIN_PREFIX}): list the proxies you run`);
    return `${m[1]}/${Number(m[2])}`;
  });
}

/**
 * Make `req.ip` the client address behind the listed proxies (`clientIp` of `core/rate-limit`). Register before anything that reads `req.ip`. Host and protocol are left as received.
 * @bizcity-role GRD RNT
 */
export function registerTrustedProxies(app: FastifyInstance, trusted: readonly string[]): void {
  if (!trusted.length) return;
  app.addHook('onRequest', async (req) => {
    Object.defineProperty(req, 'ip', { value: clientIp(req.ip, req.headers['x-forwarded-for'], trusted), configurable: true, enumerable: true });
  });
}
