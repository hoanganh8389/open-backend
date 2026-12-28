# ADR-0027 — Refresh tokens across several windows, and the client address behind a proxy

<!-- [2026-12-28 10:33 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (L-266, L-267) -->

<!-- [2026-12-28 11:44 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE — tightened: the grace period yields an access token only -->
**Status:** Approved by the owner on 2026-12-28, on condition that a token used in the grace period can only yield a short access token (point 1).
**Changes a rule of the standard:** `bizcity_users@1` 1.2.1 §11 says "no grace period" (Q-USER-4: "revisit if users are found to be signed out by mistake"). Version 1.3.0 changes it; see "Standard" below.

## Context

Two problems, both seen from shops with several counters:

- One browser shares one refresh cookie between all its tabs. Every refresh replaced the token, and any second use of the old one signed the whole login out. Two tabs refreshing together, or one lost response followed by a retry, was enough. Even a clean refresh in one tab ended the access token another tab was using, because that token points to the replaced session row.
- Behind a reverse proxy, `req.ip` is the proxy. The per-address sign-in limit (50 attempts in 15 minutes) was therefore shared by every shop behind that proxy, and so were the registration and one-time-token limits.

## Decision

1. **Grace period of 30 seconds, for one access token only** (`AUTH_POLICY.refreshGraceSeconds`). A refresh token that was just replaced can still be exchanged during that time, but only for an access token (at most 30 minutes, and never longer than the session it belongs to). The response has no refresh token, no new session is stored, and the cookie is neither set nor cleared, because the right cookie is the one the other window just received. After 30 seconds, using the token again revokes the whole family, as before. *Trade-off accepted by the owner:* somebody holding a copy of the token has the same 30 seconds, and gets at most one access token's lifetime out of it. They cannot extend it.
2. **The grace period needs a family that is still signed in.** The access token points to the family's live session, the one that replaced the token (a family has at most one). If there is none, the request is refused. The user must be active and `session_version` unchanged. Sign-out, password change and account lock therefore end the access token at once.
3. **Refreshing in one window leaves the others alone.** An access token whose session was *replaced* stays valid until its own expiry (at most 30 minutes) while the family is signed in. A session revoked for any other reason ends immediately, as before.
4. **"This session" means the login, not one row.** Sign-out and `core.users.sessions.revoke` with a `sessionId` end every session of the family. The caller's access token may point to a row that was already replaced, so the family is what identifies the login.
5. **Refresh and sign-out of one family run one after the other** (transaction-level advisory lock). Before, a refresh running at the same moment as a sign-out could leave a live session behind.
6. **Each use of the grace period is recorded** in `audit_logs` (`core.auth.refresh`, reason `rotated_grace`), so its frequency can be measured. It is a successful use, not a detected reuse.
7. **Trusted proxies are listed explicitly, off by default:** `createServer({ trustedProxies })` or `BIZCITY_TRUSTED_PROXIES`. Only exact IP addresses and IPv4 CIDR ranges of at least /8 are accepted. Names, `*`, `true`, hop counts, IPv6 ranges and wider ranges stop the start. It is one list for the whole server: the general rate limit (OB15-R2, `core/rate-limit`) uses it too, and `req.ip` is computed by that module's `clientIp`. An app that only sets `rateLimit.trustedProxies` gets that list for `req.ip` as well. The address is the right-most `X-Forwarded-For` entry that is not a listed proxy; the header is ignored when the connection comes from anywhere else.
8. **Only the address is taken from the proxy.** Fastify's own `trustProxy` is not used, because it also starts trusting `X-Forwarded-Host`, which decides the tenant at sign-in for apps that resolve it by host name.

### What each window sees

- **Two tabs sharing the cookie:** one gets the new cookie and an access token, the other an access token only. The next refresh of either tab uses the new cookie, which the browser already has.
- **A lost response:** the retry gets an access token and work continues until it expires. The client never received the new refresh token, so the user then signs in again. If a browser sends the old cookie at that point, that is a use after the grace period: it is refused and recorded as reuse, as before.
- **A client that keeps the token itself** (`refreshTransport: 'body'`): a response without `refreshToken` means the token it sent was just replaced. It must drop that token; sending it again later would sign out the other client. `createClient` of `@bizcity/web-shell` does this.

No migration: the decision uses columns that exist since 0021.

## Standard

`bizcity_users@1` 1.3.0 (https://github.com/hoanganh8389/bizcity-platform/pull/330) carries the same rules: R-USER-39 (grace period), R-USER-40 (refresh and sign-out in turn), R-USER-19 to R-USER-21 and Q-USER-4 updated. Its vector file is copied here: the nine refresh cases of 1.2.1 are unchanged and ten are new. When the new facts (`rotatedAgoSec`, `familyLive`) are absent there is no grace. By the rules of both repositories that change is accepted before this one is released.

## Not done

- An access token given in the grace period shares the live session, including a password re-confirmation made there (10 minutes). This is the same as for any copy of that session's access token.
- **What detection still misses.** If somebody uses a stolen token first and the owner's client uses the same token within 30 seconds, the owner's client gets the access token only and the other side holds the new refresh token. A browser sends the old cookie again when its access token expires, which signs the family out. A client that drops the token (`refreshTransport: 'body'`) does not, so that session lasts until sign-out of all devices, password change, account lock or its own limit. The `rotated_grace` record is the trace. Later than 30 seconds, detection works as before.
- The grace period is a constant, not a tenant setting.
