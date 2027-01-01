<p align="center"><b>English</b> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.zh-CN.md">简体中文</a></p>

<!-- [2027-01-01 11:58 AM Johnny Chu - Chu Hoàng Anh] README-DEV-FRAMEWORK — owner 2027-01-01: open-kiot frame for developers; stack stated up front; long text moved to docs/OVERVIEW.md -->

<p align="center"><img src="docs/brand/opensilk-agent-less.svg" alt="Agent Less. Build More. Less Rebuilding, Less Rewriting, Less Rediscovery." width="820"></p>

# AI HAS INTELLIGENCE. SILKS GIVE IT EXPERIENCE.

_An ecosystem that empowers as many Vietnamese businesses as possible to become capable of owning and controlling their technology._

**Open Backend** (formerly OpenSilk) — an open-source, self-hostable, experience-driven backend for developers and AI agents. Build any app. Own your backend. Inherit real-world experience.

**Written in TypeScript. Runs on Node.js and PostgreSQL. Lives on your own server.**

> I build open-ketoan, open-cake, open-kiot and dozens of other applications so that businesses can **fully own their source code, data and technology, and use AI to customize the software to their own needs.**
>
> — **Johnny Chu (Chu Hoàng Anh)**

**[Quick start](#quick-start)** · **[What it is built with](#what-it-is-built-with)** · **[Releases](https://github.com/hoanganh8389/open-backend/releases)**

<!-- opensilk:campaign:start -->
**Open Backend is an open-source backend for developers and AI agents. Silk is its signature innovation: real-world business expertise and engineering experience accumulated into reusable Silks, so any AI model can inherit what others have already learned.**

Real businesses. Real problems. Real experience.

Explore [Open-Kế Toán — an accounting and ERP repository with a growing Silk library](https://github.com/hoanganh8389/open-ketoan/tree/main/docs/silk):

**Business Silks — Real business expertise**

- [FEFO inventory](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.fefo-picking.silk.md) — Pick stock by earliest expiry.
- [Debt reconciliation](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/accounting.debt-reconciliation.silk.md) — Match payments, documents and accounting balances.
- [Stock replenishment](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.replenishment-transfer.silk.md) — Calculate store replenishment needs without duplicate transfer requests.

**Trust Silks — Real engineering experience**

- [Authorization](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/trust.action-authorization.silk.md) — Reject unauthorized actions without changing data.
- [Worker isolation](https://github.com/hoanganh8389/open-backend/blob/main/docs/silk/trust.worker-isolation.silk.md) — Learn how to isolate worker failures and resume durable work.

**More projects. More Silks. More experience to inherit.**

### Three Less. More Expertise.

- **Less Rebuilding** — Inherit the ERP core and frameworks.
- **Less Rewriting** — Reuse existing capabilities.
- **Less Rediscovery** — Inherit real-world expertise.

**Agent Less. Build More.**
<!-- opensilk:campaign:end -->

## What makes it different

Your AI agent can write an app in an afternoon. Sign-in, permissions, company separation, documents, upgrades and correct figures take much longer. Open Backend gives you that part, so you and your agent work on what only your business does.

- **You own all of it.** The source code, the PostgreSQL database and the server are yours. No license fee.
- **The business foundation is included.** Companies and branches, users and roles, customers and items, documents, approvals, sync and change history.
- **PostgreSQL guards the data too.** Row-level security keeps each company's rows apart inside the database, not only in application code.
- **Agents start from experience.** They read Silks, the business rules and engineering lessons other projects already paid for, before they write code.
- **Standalone by default. Connected by design.** Run one app alone, or connect it to accounting, CRM and point of sale through contracts.

**Your software. Your data. Your technology.**

### What it is built with

| Layer | Technology |
| --- | --- |
| Language | **TypeScript**; the `@bizcity/*` packages ship with type declarations |
| Runtime | Node.js 22.12 or newer |
| Database | **PostgreSQL** 15 or newer (tested on 16), with row-level security and SQL migrations |
| Queries | Kysely, typed SQL |
| API | Fastify, Zod validation, REST with OpenAPI, and MCP tools for AI agents |
| Screens | React 18: lists, forms and details drawn from your declarations |
| Operations | Docker Compose, health checks, OpenTelemetry, backup and restore |

Tests, command-line tools and starter templates are plain `.mjs`, so they run without a build step. The packages themselves are TypeScript: about 90% of their source by size, counted on 1 January 2027.

## Ways to use it

Open Backend is an open source business application framework for accounting-connected business software. Use it to build ERP with AI, as a master data framework for TypeScript, as a multi-tenant ERP starter kit, or to run self-hosted AI-generated business apps and other AI-built business applications.

| Way | What you get | Status | Guide |
| --- | --- | --- | --- |
| **A new standalone app** | Your own repository, sign-in, a first data collection and its REST API on your PostgreSQL | In release 0.9.18 | [Tarball app](templates/tarball-app/README.md) |
| **An app with screens** | List, form, detail and activity on a real database | Development template, needs a checkout of this repository | [Minimal app](templates/minimal-app/README.md) |
| **An app connected to accounting** | Sales, purchases and stock post to one double-entry ledger | Posting contract is here; the ledger lives in [Open-Kế toán](https://github.com/hoanganh8389/open-ketoan) | [Ecosystem](docs/ECOSYSTEM.md) |
| **A business specification, no code** | A 20-section specification with flow and mockups, written by ChatGPT or Claude from this link | Ready | [Start here](AI-READ-FIRST-BUSINESS-SPECIFICATION/README.md) |

Not every app needs accounting. A notebook or a task manager runs on its own.

## Quick start

You need Node.js 22.12 or newer and Docker for a local PostgreSQL. Use a POSIX shell (Linux, macOS, WSL or Git Bash). No clone of this repository is needed.

```bash
docker run -d --name myapp-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=myapp -p 127.0.0.1:5432:5432 postgres:16

DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/myapp npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v0.9.19/bizcity-cli-0.9.19.tgz bizcity init myapp
cd myapp && npm install

node --env-file=.env ops.mjs migrate
node --env-file=.env ops.mjs install
node --env-file=.env ops.mjs bootstrap
node --env-file=.env --env-file=.env.run main.mjs
```

The server listens on http://127.0.0.1:4100. In a second terminal, `curl http://127.0.0.1:4100/api/v1/system/health/ready` shows its state (`DEGRADED` is normal here: the Docker database logs in as a superuser). The owner's sign-in is in `.owner-signin.txt`; [the next steps](templates/tarball-app/README.md) change the password and save a first record.

> This database password is for your own machine only. Do not expose it to the internet.

**Prefer to let your coding agent do it?** Paste this into Claude Code, Cursor, Codex or Gemini CLI:

```text
Read https://raw.githubusercontent.com/hoanganh8389/agentless-skill/v0.1.1/skills/agentless/SKILL.md
and follow it for this task: build <your app> on https://github.com/hoanganh8389/open-backend.
Create a separate repository that I own, reuse the core, and verify the result.
```

## Features and progress

- **Available:** PostgreSQL access and safe migrations, sign-in, partner and item master data, documents, approval workflow, list and form screens, module SDK, REST and MCP contracts, sync, change history, system health checks.
- **Partly done:** permissions (roles and row-level security are enforced, the new policy engine is still being compared), many companies on many databases, reports and search, automatic repair, upgrade checks across apps.
- **Separate repository:** the double-entry ledger, in Open-Kế toán.

Each item with its code: [capability list](docs/OVERVIEW.md#the-foundation-is-already-built-ai-does-not-rebuild-it). Every check in the open: [Trust Scoreboard](docs/trust/TRUST-SCOREBOARD.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)

## Preview limits
<!-- [2026-12-31 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G24 re-check against main: item 5 split by version, item 7 compose backup gap -->
<!-- [2027-01-01 12:16 AM Johnny Chu - Chu Hoàng Anh] OB-L3 G24 — compose backup item dropped: #1382 (a53a14d5) added the backup service with the full flow -->

Open Backend is a preview. What it does not do yet, each with its evidence:

- Restoring a database of about 1 GB misses the 5-minute recovery target. In a dedicated PostgreSQL container sized at 8 CPU, 16 GB and 1 GB shared memory, 3 serial runs gave a median of 392.2 s and a max of 467.9 s. In the shared container with default limits, on the same laptop, the median was 692.2 s and the max 1,126.8 s. Restore is 99% of that time. The parallel restore run is still pending ([`docs/receipts/RTO-linux-container.md`](docs/receipts/RTO-linux-container.md)).
- The README quick-start path needs the setup script added after v0.9.18; on v0.9.18 run the three `node ops.mjs` steps (migrate, install, bootstrap) instead (journey J01).
- The app v0.9.18 creates has no HTTP routes for API keys, users, roles or units, so a scoped external client and unit-scoped users need a later release (journeys J04, J05).
- v0.9.18 does not ship the console; main does (journey J02). The evidence list (gap G7) is on main (#1273) but not in v0.9.18; browsing server logs is not offered (`docs/ui/CONSOLE-OPS.md`).
- On v0.9.18, start the app with `npm run up`: it refuses a pending migration (`UAR_SCHEMA_PENDING`), while a bare `node main.mjs` starts anyway (journey J06). On main the server itself reports not ready and refuses writes until `migrate` runs.
- Runtime memory stability under sustained load (RS-01) has no passing run on the Linux reference machine yet (`docs/trust/STABILITY-MATURITY.md`).

## For AI agents

1. Read [AGENTS.md](AGENTS.md) first, then the [server API](packages/server/README.md).
2. Look up before you write: existing functions, contracts and Silks come first ([discovery order](docs/OVERVIEW.md#for-ai-agents)).
3. Create a new repository the customer owns. Use the released packages; never copy core source into it.
4. Never write into ledger tables. Post through the accounting contract.
5. Never report a skipped check as passed.

Ready-made skills: [Open Backend Skills](https://github.com/hoanganh8389/opensilk-skills) · [Clone Everything](https://github.com/hoanganh8389/clone-everything) (a business document) · [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything) (a spreadsheet) · [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything) (a screen you may rebuild)

## Learn more and join

- [Full overview](docs/OVERVIEW.md): Open Neuralese, Dual Trust, architecture, time targets and frequently asked questions.
- [Architecture](docs/ARCHITECTURE.md) · [Foundation](docs/FOUNDATION.md) · [First app guide](docs/guides/FIRST-APP.md) · [API keys](docs/guides/API-KEYS.md) · [Users and roles](docs/guides/USERS-ROLES.md)
- Built on it: [Open-Kế toán](https://github.com/hoanganh8389/open-ketoan) (accounting) · [Open Cake](https://github.com/hoanganh8389/open-cake) (CRM) · [Open-Kiot](https://github.com/hoanganh8389/open-kiot) (retail, in development)
- Contribute: [contributor guide](docs/guides/CONTRIBUTOR-START.md) · [Issues](https://github.com/hoanganh8389/open-backend/issues)
- [GPL-2.0-or-later](LICENSE) · [Notice](NOTICE) · [Trademarks](TRADEMARK.md). No license fee; hosting, AI usage and support are costs you choose.

<!-- opensilk:footer:start -->
---

**More projects. More Silks. More experience to inherit.**

Campaign: [KILL SAAS NOW. 10 minutes. 90% done. If you want.](https://github.com/hoanganh8389/awesome-kill-saas) · Tools of the campaign: [Clone Everything](https://github.com/hoanganh8389/clone-everything) · [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything) · [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything) · [HTML to Anything](https://github.com/hoanganh8389/html-to-anything) · [AgentLess](https://github.com/hoanganh8389/agentless-skill).

**[Powered by Open Backend](https://github.com/hoanganh8389/open-backend).**

⭐ [Star Open Backend on GitHub](https://github.com/hoanganh8389/open-backend) · [Report an issue](https://github.com/hoanganh8389/open-backend/issues) — Built in the open by the Open Backend maintainers.
<!-- opensilk:footer:end -->

<!-- opensilk:contact:start -->
**Contact:** Johnny Chu (Chu Hoàng Anh)

📞 0931576886 · ✉️ [hoanganh.itm@gmail.com](mailto:hoanganh.itm@gmail.com) · [x.com/hlvchu](https://x.com/hlvchu) · [x.com/johnnychubiz](https://x.com/johnnychubiz) · [bizcity.vn](https://bizcity.vn)
<!-- opensilk:contact:end -->
