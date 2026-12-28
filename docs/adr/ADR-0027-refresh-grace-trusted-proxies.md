# ADR-0027 — Refresh tokens across several windows, and the client address behind a proxy

<!-- [2026-12-28 10:33 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (L-263, L-264) -->

**Status:** Approved by the owner on 2026-12-28, including the trade-off in point 1.
**Changes a rule of the standard:** `bizcity_users@1` §11 says "no grace period" (Q-USER-4: "revisit if users are found to be signed out by mistake"). See "Standard" below.

## Context

Two problems, both seen from shops with several counters:

- One browser shares one refresh cookie between all its tabs. Every refresh replaced the token, and any second use of the old one signed the whole login out. Two tabs refreshing together, or one lost response followed by a retry, was enough. Even a clean refresh in one tab ended the access token another tab was using, because that token points to the replaced session row.
- Behind a reverse proxy, `req.ip` is the proxy. The per-address sign-in limit (50 attempts in 15 minutes) was therefore shared by every shop behind that proxy, and so were the registration and one-time-token limits.

## Decision

1. **Grace period of 30 seconds** (`REFRESH_GRACE_SECONDS`). A refresh token that was just replaced can still be exchanged during that time. It opens another session in the same family and revokes nothing. After it, using the token again revokes the whole family, as before. *Trade-off accepted by the owner:* somebody holding a copy of the token has the same 30 seconds, and a session opened in that time is not detected as reuse. It lives as long as any other session of the family: until sign-out, password change, account lock or the family's own limit (30 days).
2. **The grace period needs a family that is still signed in.** The family must have a session that is neither revoked nor expired, the user must be active and `session_version` unchanged. Sign-out, password change and account lock therefore end it at once.
3. **Refreshing in one window leaves the others alone.** An access token whose session was *replaced* stays valid until its own expiry (at most 30 minutes) while the family is signed in. A session revoked for any other reason ends immediately, as before.
4. **"This session" means the login, not one row.** Sign-out and `core.users.sessions.revoke` with a `sessionId` end every session of the family. Session lists and counts show one entry per login.
5. **Refresh and sign-out of one family run one after the other** (transaction-level advisory lock). Before, a refresh running at the same moment as a sign-out could leave a live session behind.
6. **Each use of the grace period is recorded** in `audit_logs` (`core.auth.refresh`, reason `rotated_grace`), so its frequency can be measured.
7. **Trusted proxies are listed explicitly, off by default:** `createServer({ trustedProxies })` or `BIZCITY_TRUSTED_PROXIES`. Only IP addresses and CIDR ranges are accepted (IPv4 at least /8, IPv6 at least /32). Names, `*`, `true`, hop counts, and ranges that amount to "everyone" stop the start. The address is the right-most `X-Forwarded-For` entry that is not a listed proxy; the header is ignored when the connection comes from anywhere else.
8. **Only the address is taken from the proxy.** Fastify's own `trustProxy` is not used, because it also starts trusting `X-Forwarded-Host`, which decides the tenant at sign-in for apps that resolve it by host name.

No migration: the decision uses columns that exist since 0021.

## Standard

The pure decision `refreshDecision` still gives the standard's answer for every vector of 1.2.1: the new facts (`rotatedAgoSec`, `familyLive`) are optional and, when absent, there is no grace. The vector file copied from `bizcity-platform` is unchanged. The text of §11, R-USER-19, R-USER-20 and Q-USER-4 and new vectors belong in `bizcity-platform` and need their own change there; by the rules of this repository that change should be accepted before this one is released.

## Not done

- The grace period is a constant, not a tenant setting.
- PR #1088 (general request limit) has its own `trustedProxies` option. Whichever merges second should use `core/security/trusted-proxy.ts` so there is one list.
