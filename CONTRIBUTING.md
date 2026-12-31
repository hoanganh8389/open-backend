# Contributing to Open Backend

<!-- [2026-12-28 05:08 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — Open Backend (formerly OpenSilk); repo open-backend -->

<!-- [2026-12-08 06:03 PM Johnny Chu - Chu Hoàng Anh] README-STANDARD — CONTRIBUTING.md for contributors (audit file-recommended) -->

Thanks for helping. Open Backend (formerly OpenSilk / Open Silk, see [docs/BRAND.md](docs/BRAND.md)) is the shared foundation that business apps build on: identity, permissions, documents, money, audit and upgrades. Changes here reach every app downstream, so the bar is clear and the checks are automatic. Follow the steps below and your PR moves fast.

## Run it locally

Node.js 22.12+ with `corepack`, then:

```bash
pnpm install
pnpm run build
pnpm test
```

## Before you open a PR

- `pnpm run typecheck` and `pnpm test` are green. `pnpm test` runs the whole chain of framework checks (money rules, boundaries, security, scoreboard) plus the unit tests.
- `pnpm run kiem:truoc-merge` is green. It blocks new or worse code-quality debt (complexity, length, parameters) **in the files it touches**, compared with the same files at the merge-base: old debt that your PR leaves as it was never blocks. Pay old debt in the files you touch when it is practical. Repo-wide debt elsewhere is reported, not blocking. See [tools/lean-code/README.md](tools/lean-code/README.md#who-pays-the-debt). <!-- [2026-12-31 03:19 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CHANGED (chủ duyệt 2026-12-31) --> <!-- [2026-12-31 06:24 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-VS-BASE (owner: block new or worse, pay old debt gradually) -->
- Bug fix: add a test that reproduces it first. Known failures and their tests live in [docs/LOI-DA-GAP.md](docs/LOI-DA-GAP.md).
- Read [AGENTS.md](AGENTS.md) first: architecture rules, which lane owns what, and how releases are cut. Releases and version changes are done by the maintainers.
- One PR, one change. Say what changed, why, and which commands you ran.
- No customer data, API keys or passwords in the repository.

## Where to start

<!-- [2026-12-18 03:16 PM Johnny Chu - Chu Hoàng Anh] CONTRIB-START -->
- Changing the framework with write access: [docs/guides/CONTRIBUTOR-START.md](docs/guides/CONTRIBUTOR-START.md) (claim, checks to run locally, Trust Silk pins, what to optimise first).
- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/KERNEL.md](docs/KERNEL.md).
- Money rules: [docs/R-MONEY.md](docs/R-MONEY.md).
- Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md).

## License

Contributions are released under **GPL-2.0-or-later**, like the rest of the repository ([LICENSE](LICENSE)); names and logos follow [TRADEMARK.md](TRADEMARK.md). Opening a PR means you agree and have the right to contribute the content. If DCO is required, sign commits with `git commit -s`.

## Questions

Open an [issue](https://github.com/hoanganh8389/open-backend/issues). If Open Backend helps you, ⭐ star it.
