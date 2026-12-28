// @bizcity-layer P permissions
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:27 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027, L-264) — địa chỉ khách sau máy chủ web. Mặc định không tin tiêu đề nào; chỉ IP / CIDR khai đích danh mới được tin,
//   và chỉ đổi `req.ip` (không đổi host / protocol — không bật trustProxy của Fastify vì nó tin luôn X-Forwarded-Host).
import { BlockList, isIP } from 'node:net';
import type { FastifyInstance } from 'fastify';

/** Bare address without an IPv6 zone; an IPv4 address carried by an IPv6 socket becomes plain IPv4. */
const plain = (ip: string): string => { const s = ip.trim().replace(/%.*$/, ''); const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s); return m ? m[1]! : s; };
const family = (ip: string): 'ipv4' | 'ipv6' | null => { const v = isIP(ip); return v === 4 ? 'ipv4' : v === 6 ? 'ipv6' : null; };

/** Widest range accepted, so that "trust everyone" cannot be written as a range: 10.0.0.0/8 is allowed, 0.0.0.0/1 is not. */
const MIN_PREFIX = { ipv4: 8, ipv6: 32 } as const;

/**
 * Parsed list of trusted proxies.
 * @bizcity-role CTR GRD
 */
export interface TrustedProxies { readonly size: number; has(ip: string): boolean }

/**
 * Parse trusted proxies: exact IP addresses or CIDR ranges. Names, wildcards, booleans, hop counts and very wide ranges are refused with an error naming the entry.
 * @bizcity-role GRD
 */
export function parseTrustedProxies(list: unknown): TrustedProxies {
  if (!Array.isArray(list)) throw new Error('trustedProxies must be a list of IP addresses or CIDR ranges');
  const all = new BlockList();
  for (const x of list as unknown[]) {
    const bad = (why: string): never => { throw new Error(`trustedProxies: ${JSON.stringify(x)} ${why}`); };
    const m = typeof x === 'string' ? /^([0-9a-fA-F.:]+)(?:\/(\d{1,3}))?$/.exec(x.trim()) : null;
    const type = m ? family(m[1]!) : null;
    if (!m || !type) return bad('is not an IP address or CIDR range');
    const bits = type === 'ipv4' ? 32 : 128, prefix = m[2] === undefined ? bits : Number(m[2]);
    if (prefix > bits) return bad('has an invalid prefix length');
    if (prefix < MIN_PREFIX[type]) return bad(`is too wide (at least /${MIN_PREFIX[type]}): list the proxies you run`);
    const one = new BlockList();
    one.addSubnet(m[1]!, prefix, type);
    // Dải IPv6 chứa vùng ánh xạ IPv4 (::ffff:0:0/96) là cách viết khác của "mọi IPv4"
    if (type === 'ipv6' && (new URL(`http://[${m[1]}]`).hostname.startsWith('[::ffff:') || one.check('::ffff:8.8.8.8', 'ipv6'))) return bad('covers IPv4 addresses: write them as IPv4');
    all.addSubnet(m[1]!, prefix, type);
  }
  return { size: list.length, has: (ip) => { const a = plain(ip), t = family(a); return t !== null && all.check(a, t); } };
}

/**
 * Client address of a request: the socket address, unless it is a trusted proxy; then the right-most `X-Forwarded-For` entry that is not a trusted proxy.
 * An entry that is not an address stops the walk at the last known address, so the caller is still counted.
 * @bizcity-role GRD
 */
export function clientAddress(socketIp: string, forwardedFor: string | readonly string[] | undefined, trusted: TrustedProxies): string {
  let at = plain(socketIp);
  if (!trusted.size || !forwardedFor) return at;
  const hops = (typeof forwardedFor === 'string' ? forwardedFor : forwardedFor.join(',')).split(',');
  while (trusted.has(at)) {
    const next = plain(hops.pop() ?? '');
    if (!family(next)) break;
    at = next;
  }
  return at;
}

/**
 * Make `req.ip` the client address behind the listed proxies. Register before anything that reads `req.ip`. Host and protocol are left as received.
 * @bizcity-role GRD RNT
 */
export function registerTrustedProxies(app: FastifyInstance, trusted: TrustedProxies): void {
  if (!trusted.size) return;
  app.addHook('onRequest', async (req) => {
    Object.defineProperty(req, 'ip', { value: clientAddress(req.ip, req.headers['x-forwarded-for'], trusted), configurable: true, enumerable: true });
  });
}
