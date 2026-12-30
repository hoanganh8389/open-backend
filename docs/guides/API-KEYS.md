# API keys: let a program call your app with a scoped key

<!-- [2026-12-30 07:49 PM Johnny Chu - Chu Hoàng Anh] OB-L1 J04 API keys — guide: create a scoped key, call with x-api-key, out-of-scope refused, no secret in logs -->

A person signs in with a password. A program (a script, an integration, another service) gets an **API key** instead: a secret that carries a few **scopes**, never more than the person who created it holds, and that can be revoked at any time.

`createServer({ auth: true })` mounts the three key actions. Turn them off with `apiKeys: false` if your app manages keys itself.

| Action | Route | Who |
|---|---|---|
| `core.api-key.list` | `GET /api/v1/api-keys` | `users:write` (signed-in user) |
| `core.api-key.create` | `POST /api/v1/api-keys` | `users:write`, and the creator must hold every permission the scopes carry |
| `core.api-key.delete` | `DELETE /api/v1/api-keys/:id` | `users:write` |

None of them is open to an API key, MCP or an AI assistant: a key cannot create or revoke keys.

## 1. Create a key with the scopes it needs

Scopes come from the scope registry. The core declares two; an app adds its own with `registerApiScopes('<app>', { '<scope>': ['<permission>', …] })`.

| Scope | Permissions it carries |
|---|---|
| `documents:write` | `documents:write`, `documents:edit-all`, `documents:read` |
| `reports:read` | `reports:read`, `conformance:read` |

Sign in as a user with `users:write` (the owner of a tenant has it), then:

```bash
curl -s -X POST http://127.0.0.1:4100/api/v1/api-keys \
  -H "authorization: Bearer $ACCESS_TOKEN" -H 'content-type: application/json' \
  -H "idempotency-key: create-key-$(date +%s)" \
  -d '{"name":"nightly import","scopes":["documents:write"],"expiresAt":"2027-06-30T00:00:00+07:00"}'
```

The answer holds `key` **once**. Store it in your secret store now: the server keeps only a hash and a short prefix (`keyPrefix`), the list never shows the key again, and the stored copy of the response (idempotency replay, evidence) has it masked. `expiresAt` is optional.

## 2. Call with `x-api-key`

```bash
curl -s http://127.0.0.1:4100/api/v1/hello/notes -H "x-api-key: $NIGHTLY_KEY"
```

The call runs as the tenant of the key with the key's scopes only. Every write it makes leaves evidence with `actor.kind = apikey`.

## 3. Out of scope is refused

A call that needs a permission outside the key's scopes answers `403 FORBIDDEN`, with the same envelope as any other refusal. A key with only `reports:read` cannot create a document; no key can manage users, roles or keys. A revoked or expired key answers `401 UNAUTHORIZED`.

## 4. No secret in logs

- The server log masks the `x-api-key` and `authorization` headers (`***`).
- Evidence and stored responses never contain the key; only `keyPrefix` identifies it.
- Do not put a key in a URL query, a commit or a ticket. To rotate: create a new key, switch the program, then `DELETE /api/v1/api-keys/:id` the old one.

The behaviour above is checked by `packages/server/test/j04-api-keys.test.mjs` (Postgres, runtime role `oc_app`).
