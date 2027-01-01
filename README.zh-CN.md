<p align="center"><a href="README.md">English</a> · <a href="README.vi.md">Tiếng Việt</a> · <b>简体中文</b></p>

<!-- opensilk:i18n source=b0d97bb59ff1 -->
<!-- [2027-01-01 11:58 AM Johnny Chu - Chu Hoàng Anh] README-DEV-FRAMEWORK — owner 2027-01-01: open-kiot frame for developers; stack stated up front; long text moved to docs/OVERVIEW.md -->

<p align="center"><img src="docs/brand/opensilk-agent-less.svg" alt="Agent Less. Build More. Less Rebuilding, Less Rewriting, Less Rediscovery." width="820"></p>

# AI 有智能，Silks 赋予它经验。

_一个让尽可能多的越南企业具备自主掌握技术能力的生态系统。_

**Open Backend**（原名 OpenSilk）—— 面向开发者和 AI Agent 的开源、可自托管、经验驱动的后端。构建任何应用。掌控你的后端。继承真实世界的经验。

**使用 TypeScript 编写。运行于 Node.js 与 PostgreSQL。部署在你自己的服务器上。**

> 我开发 open-ketoan、open-cake、open-kiot 以及数十个其他应用，是希望企业能够**完全自主掌控源代码、数据和技术，并用 AI 按自己的需要定制软件。**
>
> — **Johnny Chu (Chu Hoàng Anh)**

**[快速开始](#快速开始)** · **[技术栈](#技术栈)** · **[版本发布](https://github.com/hoanganh8389/open-backend/releases)**

<!-- opensilk:campaign:start -->
**Open Backend 是面向开发者和 AI Agent 的开源后端。Silk 是它的标志性创新：将真实的业务知识和工程经验沉淀为可复用的 Silks，让不同的 AI 模型都能继承已有经验，而不必从零开始。**

真实的企业。真实的问题。真实的经验。

浏览 [Open-Kế Toán —— 一个会计与 ERP 仓库，Silk 库仍在持续增长](https://github.com/hoanganh8389/open-ketoan/tree/main/docs/silk):

**Business Silks — 真实的业务经验**

- [FEFO 库存](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.fefo-picking.silk.md) — 按最早到期日拣货出库。
- [往来对账](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/accounting.debt-reconciliation.silk.md) — 核对收付款、单据与会计余额。
- [门店补货](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/inventory.replenishment-transfer.silk.md) — 计算门店补货需求，不产生重复的调拨申请。

**Trust Silks — 真实的工程经验**

- [权限控制](https://github.com/hoanganh8389/open-ketoan/blob/main/docs/silk/trust.action-authorization.silk.md) — 拒绝未授权的操作，且不改动任何数据。
- [Worker 隔离](https://github.com/hoanganh8389/open-backend/blob/main/docs/silk/trust.worker-isolation.silk.md) — 学习如何隔离 worker 故障，并恢复持久化任务。

**项目越多，Silks 越多，可继承的经验就越丰富。**

### Three Less，更多经验。

- **Less Rebuilding** — 少重复造轮子 —— 复用基础框架。
- **Less Rewriting** — 少重复写代码 —— 复用现有能力。
- **Less Rediscovery** — 少重复研究业务 —— 继承真实业务经验。

**Agent Less. Build More.**
<!-- opensilk:campaign:end -->

## 有什么不同

AI Agent 一个下午就能写出一个应用。登录、权限、公司间数据隔离、单据、升级和正确的数字则要花长得多的时间。Open Backend 提供的正是这一部分，让你和 Agent 专注于只有你的业务才需要的东西。

- **完全归你所有。** 源代码、PostgreSQL 数据库和服务器都是你的。没有许可费。
- **自带业务基础。** 公司与分支、用户与角色、客户与商品、单据、审批、同步和变更历史。
- **PostgreSQL 也在守护数据。** 行级安全（row-level security）在数据库内部隔离各公司的数据，而不只依赖应用代码。
- **Agent 从经验开始。** 在写代码之前，它们先读取 Silks：其他项目已经付出代价换来的业务规则和工程教训。
- **默认独立运行，天生便于连接。** 可以单独运行一个应用，也可以通过契约连接会计、CRM 和收银系统。

**自己的软件。自己的数据。自己的技术。**

### 技术栈

| 层级 | 技术 |
| --- | --- |
| 语言 | **TypeScript**；`@bizcity/*` 包附带类型声明 |
| 运行环境 | Node.js 22.12 或更高版本 |
| 数据库 | **PostgreSQL** 15 或更高版本（已在 16 上测试），使用行级安全和 SQL 迁移 |
| 查询 | Kysely，带类型检查的 SQL |
| API | Fastify、Zod 校验、带 OpenAPI 的 REST，以及面向 AI Agent 的 MCP 工具 |
| 界面 | React 18：根据声明生成列表、表单和详情 |
| 运维 | Docker Compose、健康检查、OpenTelemetry、备份与恢复 |

测试、命令行工具和入门模板使用普通的 `.mjs`，无需构建即可运行。各个包本身是 TypeScript：按体积计约占源代码的 90%（统计于 2027 年 1 月 1 日）。

## 使用方式

Open Backend 是一个开源业务应用框架，面向业财一体化的业务软件，并积累真实世界的业务经验。你可以用 AI 构建 ERP，把它作为 TypeScript 主数据框架或多租户 ERP 起步套件，也可以用它运行可自托管的 AI 业务应用。

| 方式 | 你得到什么 | 状态 | 指南 |
| --- | --- | --- | --- |
| **新的独立应用** | 你自己的仓库、登录、第一个数据集合及其 REST API，运行在你的 PostgreSQL 上 | 已包含在 0.9.18 版本中 | [发布版应用](templates/tarball-app/README.md) |
| **带界面的应用** | 基于真实数据库的列表、表单、详情和活动记录 | 开发模板，需要检出本仓库 | [最小应用](templates/minimal-app/README.md) |
| **与会计打通的应用** | 销售、采购和库存记入同一本复式账 | 记账契约在本仓库；总账在 [Open-Kế toán](https://github.com/hoanganh8389/open-ketoan) | [生态系统](docs/ECOSYSTEM.md) |
| **业务规格说明，无需写代码** | 由 ChatGPT 或 Claude 根据本链接编写的 20 节规格说明，含流程和界面草图 | 可直接使用 | [从这里开始](AI-READ-FIRST-BUSINESS-SPECIFICATION/README.md) |

并非每个应用都需要会计。笔记本或任务管理器可以独立运行。

## 快速开始

需要 Node.js 22.12 或更高版本，以及用于本地 PostgreSQL 的 Docker。请使用 POSIX shell（Linux、macOS、WSL 或 Git Bash）。无需克隆本仓库。

```bash
docker run -d --name myapp-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=myapp -p 127.0.0.1:5432:5432 postgres:16

DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/myapp npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v0.9.19/bizcity-cli-0.9.19.tgz bizcity init myapp
cd myapp && npm install

node --env-file=.env ops.mjs migrate
node --env-file=.env ops.mjs install
node --env-file=.env ops.mjs bootstrap
node --env-file=.env --env-file=.env.run main.mjs
```

服务器监听 http://127.0.0.1:4100。在另一个终端中运行 `curl http://127.0.0.1:4100/api/v1/system/health/ready` 可查看状态（此处显示 `DEGRADED` 属正常，因为 Docker 数据库以超级用户登录）。所有者的登录信息在 `.owner-signin.txt` 中；[后续步骤](templates/tarball-app/README.md)会修改密码并保存第一条记录。

> 这个数据库密码只用于你自己的机器。不要把它暴露到互联网。

**想让编程 Agent 来做？** 把下面的内容粘贴给 Claude Code、Cursor、Codex 或 Gemini CLI：

```text
阅读 https://raw.githubusercontent.com/hoanganh8389/agentless-skill/v0.1.1/skills/agentless/SKILL.md
并按它完成这个任务：在 https://github.com/hoanganh8389/open-backend 之上构建 <你的应用>。
创建一个归我所有的独立仓库，复用核心，并验证结果。
```

## 功能与进展

- **已可用：** PostgreSQL 访问与安全迁移、登录、往来单位和商品主数据、单据、审批流程、列表和表单界面、模块 SDK、REST 与 MCP 契约、同步、变更历史、系统健康检查。
- **部分完成：** 权限（角色和行级安全已生效，新的策略引擎仍在并行比对）、多公司多数据库、报表与搜索、自动修复、跨应用升级检查。
- **在独立仓库：** 复式总账，位于 Open-Kế toán。

每一项及其代码：[能力清单](docs/OVERVIEW.zh-CN.md#基础已经就绪ai-不必重建)。所有检查均公开：[Trust Scoreboard](docs/trust/TRUST-SCOREBOARD.md) · [路线图](docs/ROADMAP.md) · [更新日志](CHANGELOG.md)

## 预览版限制

Open Backend 目前是预览版。以下是它尚未做到的事情，每一项都附有依据：

- 恢复约 1 GB 的数据库未达到 5 分钟的恢复目标。在配置为 8 CPU、16 GB 内存和 1 GB 共享内存的专用 PostgreSQL 容器中，3 次串行运行的中位数为 392.2 秒，最大值为 467.9 秒。在同一台笔记本上使用默认限制的共享容器中，中位数为 692.2 秒，最大值为 1,126.8 秒。恢复占其中 99% 的时间。并行恢复的运行仍待完成（[`docs/receipts/RTO-linux-container.md`](docs/receipts/RTO-linux-container.md)）。
- README 的快速开始路径需要 v0.9.18 之后加入的 setup 脚本；在 v0.9.18 上，请改为运行三个 `node ops.mjs` 步骤（migrate、install、bootstrap）（旅程 J01）。
- v0.9.18 创建的应用没有用于 API 密钥、用户、角色或组织单元的 HTTP 路由，因此限定范围的外部客户端和按单元限定的用户需要等待后续版本（旅程 J04、J05）。
- v0.9.18 不包含控制台；main 已包含（旅程 J02）。证据列表（缺口 G7）已在 main 上（#1273），但不在 v0.9.18 中；目前不提供浏览服务器日志的功能（`docs/ui/CONSOLE-OPS.md`）。
- 在 v0.9.18 上，请用 `npm run up` 启动应用：存在待执行的迁移时它会拒绝启动（`UAR_SCHEMA_PENDING`），而直接运行 `node main.mjs` 仍会启动（旅程 J06）。在 main 上，服务器自身会报告未就绪，并在 `migrate` 运行之前拒绝写入。
- 持续负载下的运行时内存稳定性（RS-01）在 Linux 参考机器上还没有通过的运行记录（`docs/trust/STABILITY-MATURITY.md`）。

## 面向 AI 编程 Agent

1. 先阅读 [AGENTS.md](AGENTS.md)，再阅读[服务器 API](packages/server/README.md)。
2. 先查找再编写：优先使用已有的函数、契约和 Silks（[查找顺序](docs/OVERVIEW.zh-CN.md#面向-ai-编程-agent)）。
3. 创建一个归客户所有的新仓库。使用已发布的包；绝不把核心源代码复制进去。
4. 绝不直接写入总账表。通过会计契约记账。
5. 绝不把跳过的检查报告为通过。

现成的技能：[Open Backend Skills](https://github.com/hoanganh8389/opensilk-skills) · [Clone Everything](https://github.com/hoanganh8389/clone-everything)（业务文档）· [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything)（电子表格）· [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything)（你有权重建的界面）

## 了解更多与参与

- [完整概览](docs/OVERVIEW.zh-CN.md)：Open Neuralese、Dual Trust、架构、时间目标和常见问题。
- [架构](docs/ARCHITECTURE.md) · [基础](docs/FOUNDATION.md) · [第一个应用](docs/guides/FIRST-APP.md) · [API 密钥](docs/guides/API-KEYS.md) · [用户与角色](docs/guides/USERS-ROLES.md)
- 基于它构建：[Open-Kế toán](https://github.com/hoanganh8389/open-ketoan)（会计）· [Open Cake](https://github.com/hoanganh8389/open-cake)（CRM）· [Open-Kiot](https://github.com/hoanganh8389/open-kiot)（零售，开发中）
- 参与贡献：[贡献者指南](docs/guides/CONTRIBUTOR-START.md) · [Issues](https://github.com/hoanganh8389/open-backend/issues)
- [GPL-2.0-or-later](LICENSE) · [Notice](NOTICE) · [商标](TRADEMARK.md)。没有许可费；托管、AI 使用和支持是你自行选择的成本。

<!-- opensilk:footer:start -->
---

**项目越多，Silks 越多，可继承的经验就越丰富。**

活动: [KILL SAAS NOW. 10 minutes. 90% done. If you want.](https://github.com/hoanganh8389/awesome-kill-saas) · 活动工具: [Clone Everything](https://github.com/hoanganh8389/clone-everything) · [Excel to Anything](https://github.com/hoanganh8389/excel-to-anything) · [Screenshot to Anything](https://github.com/hoanganh8389/screenshot-to-anything) · [HTML to Anything](https://github.com/hoanganh8389/html-to-anything) · [AgentLess](https://github.com/hoanganh8389/agentless-skill).

**[Powered by Open Backend](https://github.com/hoanganh8389/open-backend).**

⭐ [在 GitHub 上 Star Open Backend](https://github.com/hoanganh8389/open-backend) · [提交 issue](https://github.com/hoanganh8389/open-backend/issues) — 由 Open Backend 维护者公开构建 —— 欢迎 Star 或提交 issue：https://github.com/{repo}.
<!-- opensilk:footer:end -->

<!-- opensilk:contact:start -->
**联系方式:** Johnny Chu (Chu Hoàng Anh)

📞 0931576886 · ✉️ [hoanganh.itm@gmail.com](mailto:hoanganh.itm@gmail.com) · [x.com/hlvchu](https://x.com/hlvchu) · [x.com/johnnychubiz](https://x.com/johnnychubiz) · [bizcity.vn](https://bizcity.vn)
<!-- opensilk:contact:end -->
