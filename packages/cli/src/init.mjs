// [2026-12-28 08:19 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB01R2 — `bizcity init <dir>`: một lệnh dựng app mới từ mẫu tarball-app CÓ SẴN, không cần checkout lõi
//   Mẫu đi kèm gói CLI (prepack chép templates/tarball-app ⇒ templates/app; trong monorepo đọc thẳng templates/tarball-app) và được chép NGUYÊN — không sửa
//   tệp nào của mẫu ngoài package.json (trỏ gói lõi về đúng bản của CLI này) và .gitignore (thêm .env*). `.env` sinh khoá mới mỗi lần (không khoá mặc định),
//   quyền 600 nơi hệ điều hành hỗ trợ; thư mục đích có tệp ⇒ từ chối. Không tải gì, không gửi gì (chỉ npm install do người chạy sau).
import { randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INIT_USAGE = 'bizcity init <dir> [--core-from <folder|url>] [--runtime-role <name>] [--port <n>]';
const RELEASE_BASE = (v) => `https://github.com/hoanganh8389/open-backend/releases/download/v${v}/`;
const SKIP = new Set(['node_modules', 'data', '.env', '.env.run', '.owner-signin.txt', 'pnpm-lock.yaml', 'package-lock.json']);

/** Where the app template is: bundled in the CLI package (release), else the monorepo copy (development). */
export function templateDir() {
  for (const d of [path.join(HERE, '..', 'templates', 'app'), path.join(HERE, '..', '..', '..', 'templates', 'tarball-app')]) if (existsSync(path.join(d, 'package.json')) && existsSync(path.join(d, 'main.mjs'))) return d;
  return null;
}

/** Base for the core tarballs: a folder ⇒ `file:<abs>/`, a URL ⇒ itself with a trailing slash, nothing ⇒ the GitHub Release of `version`. */
export function coreBase(from, version, cwd) {
  if (!from) return RELEASE_BASE(version);
  if (/^https?:\/\//.test(from)) return from.endsWith('/') ? from : `${from}/`;
  const abs = path.resolve(cwd, from);
  return `file:${abs.split(path.sep).join('/')}/`;
}

/** @bizcity/* release tarball dependencies of the template ⇒ `<base>bizcity-<name>-<version>.tgz` (the same core as this CLI). Other deps unchanged. */
export function pinCore(pkg, base, version) {
  const out = structuredClone(pkg);
  for (const field of ['dependencies', 'devDependencies']) {
    for (const dep of Object.keys(out[field] ?? {})) {
      if (!dep.startsWith('@bizcity/')) continue;
      out[field][dep] = `${base}bizcity-${dep.slice('@bizcity/'.length)}-${version}.tgz`;
    }
  }
  return out;
}

const slugOf = (dir) => (path.basename(path.resolve(dir)).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 40) || 'app');

// [2026-12-30 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — separate migrate and runtime logins: a second generated password (APP_RUNTIME_PASSWORD in .env, letters and digits only); `ops.mjs migrate`
//   gives the runtime role LOGIN with it, and .env.run carries the runtime login as DATABASE_URL, so the server logs in as the non-privileged role.
/** A runtime login password: 48 hex characters (letters and digits only, it goes into a postgres:// URL). */
export const runtimePassword = (rand = randomBytes) => rand(24).toString('hex');

/** The runtime login URL: DATABASE_URL with the user and password replaced (same host, port, database and options). null when it cannot be built. */
export function runtimeUrl(databaseUrl, runtimeRole, password) {
  if (!databaseUrl) return null;
  let u;
  try { u = new URL(databaseUrl); } catch { return null; }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return null;
  u.username = runtimeRole;
  u.password = password;
  return u.toString();
}

/** The `.env.run` text: loaded only to START the server. With DATABASE_URL known: the runtime login; otherwise DB_SET_ROLE (the earlier way) until it is set. */
export function runEnvText({ databaseUrl, runtimeRole, password }) {
  const url = runtimeUrl(databaseUrl, runtimeRole, password);
  const head = '# Written by `bizcity init` — loaded only to START the server, after .env (a value here wins over .env; an exported variable wins over both).';
  if (url) return [head, `# The server logs in as ${runtimeRole} (no CREATEROLE, no DDL): row-level security applies and RESET ROLE cannot climb back to the owner.`, `# \`node --env-file=.env ops.mjs migrate\` gives ${runtimeRole} this password (APP_RUNTIME_PASSWORD in .env); change both together to rotate it.`, `DATABASE_URL=${url}`,
    // [2026-12-31 02:10 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER (OB-L3 J01, regression from #1269) — an exported DATABASE_URL (the owner) wins over this
    //   file, because --env-file never overrides the environment; DB_SET_ROLE still drops that login to the runtime role (warn, not fail). With the runtime
    //   login it is SET ROLE to itself: no change, and readiness stays pass (session_user = current_user).
    `# If an exported DATABASE_URL (the owner) wins over the line above, DB_SET_ROLE still runs every request as ${runtimeRole}.`, `DB_SET_ROLE=${runtimeRole}`, ''].join('\n');
  return [head, '# DATABASE_URL was not set at init: the server logs in as the .env role and switches to the runtime role (health role=warn).',
    `# For a separate runtime login, once .env has DATABASE_URL: run migrate, then add DATABASE_URL here with user ${runtimeRole} and the password APP_RUNTIME_PASSWORD from .env (keep DB_SET_ROLE: an exported DATABASE_URL would win over that line).`,
    `DB_SET_ROLE=${runtimeRole}`, ''].join('\n');
}

/** The `.env` text: fresh secrets every call; DATABASE_URL copied from the caller's environment when set (never printed). */
export function envText({ databaseUrl, runtimeRole, port, rand = randomBytes, password = runtimePassword(rand) }) {
  return [
    '# Written by `bizcity init` — secrets generated for this app only. Keep out of git; never share.',
    '# Deploy-time steps (migrate, install, bootstrap) run as the login role of DATABASE_URL; the server logs in as APP_RUNTIME_ROLE (.env.run).',
    databaseUrl ? `DATABASE_URL=${databaseUrl}` : '# DATABASE_URL=postgres://owner:password@127.0.0.1:5432/myapp   (set it: an empty database; the role must be able to create roles)',
    'NODE_ENV=production',
    `PORT=${port}`,
    `JWT_SECRET=${rand(48).toString('base64url')}`,
    `BIZCITY_SECRETS_KEY=${rand(32).toString('hex')}`,
    `APP_RUNTIME_ROLE=${runtimeRole}`,
    `APP_RUNTIME_PASSWORD=${password}`, // [2026-12-30 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — migrate gives the runtime role LOGIN with it (same value as in .env.run)
    '',
  ].join('\n');
}

const writePrivate = (file, text) => {
  writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* Windows: no POSIX modes; the file stays in the user's own folder */ }
};

/**
 * Create a new app in `dir` from the template. `err(code, message, opts)` is the CLI error factory.
 */
export function initApp({ dir, flags = {}, env = process.env, cwd = process.cwd(), version, err }) {
  if (!dir) throw err('CLI_USAGE', 'init needs the folder of the new app', { remedy: INIT_USAGE, exit: 2 });
  const target = path.resolve(cwd, dir);
  if (existsSync(target) && readdirSync(target).length) throw err('CLI_INIT_NOT_EMPTY', `${target} is not empty — init never writes into an existing folder`, { remedy: 'pick a new or empty folder', exit: 1 });
  const tpl = templateDir();
  if (!tpl) throw err('CLI_TEMPLATE_MISSING', 'this CLI has no app template (templates/app)', { remedy: 'install @bizcity/cli from a release tarball, or run it from an open-backend checkout' });
  const port = flags.port ? Number(flags.port) : 4100;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw err('CLI_USAGE', `--port ${flags.port}: not a port`, { remedy: INIT_USAGE, exit: 2 });
  const runtimeRole = flags['runtime-role'] ?? `${slugOf(target)}_runtime`;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(runtimeRole)) throw err('CLI_USAGE', `--runtime-role ${runtimeRole}: use lowercase letters, digits and _`, { remedy: INIT_USAGE, exit: 2 });

  mkdirSync(target, { recursive: true });
  cpSync(tpl, target, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) });
  const base = coreBase(flags['core-from'], version, cwd);
  const pkgFile = path.join(target, 'package.json');
  const pkg = pinCore(JSON.parse(readFileSync(pkgFile, 'utf8')), base, version);
  pkg.name = slugOf(target).replace(/_/g, '-');
  writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  // gói npm không mang tệp .gitignore ⇒ bản đi kèm gói tên "gitignore"; đổi lại, rồi thêm các dòng còn thiếu (không lặp dòng của mẫu)
  const gi = path.join(target, '.gitignore');
  if (existsSync(path.join(target, 'gitignore')) && !existsSync(gi)) renameSync(path.join(target, 'gitignore'), gi);
  const had = existsSync(gi) ? readFileSync(gi, 'utf8') : '';
  const lines = new Set(had.split(/\r?\n/).map((l) => l.trim()));
  const add = ['.env', '.env.run', '.owner-signin.txt'].filter((l) => !lines.has(l));
  if (add.length) writeFileSync(gi, `${had}${had && !had.endsWith('\n') ? '\n' : ''}# bizcity init: secrets and local sign-in\n${add.join('\n')}\n`);
  const databaseUrl = env.DATABASE_URL?.trim() || null;
  const password = runtimePassword(); // [2026-12-30 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3)
  writePrivate(path.join(target, '.env'), envText({ databaseUrl, runtimeRole, port, password }));
  writePrivate(path.join(target, '.env.run'), runEnvText({ databaseUrl, runtimeRole, password }));
  const runtimeLogin = Boolean(runtimeUrl(databaseUrl, runtimeRole, password));

  const rel = path.relative(cwd, target) || '.';
  const next = [
    `cd ${rel.includes(' ') ? `"${rel}"` : rel}`,
    ...(databaseUrl ? [] : ['# edit .env: set DATABASE_URL first']),
    'npm install',
    'node --env-file=.env ops.mjs migrate',
    'node --env-file=.env ops.mjs install',
    'node --env-file=.env ops.mjs bootstrap',
    'node --env-file=.env --env-file=.env.run main.mjs',
  ];
  return { dir: target, template: path.basename(tpl), core: base, runtimeRole, runtimeLogin, port, databaseUrl: Boolean(databaseUrl), files: ['.env', '.env.run'], next };
}

/** Text output (secrets are never part of it). */
export function renderInit(data) {
  return [
    `created ${data.dir}`,
    `  core packages: ${data.core}`,
    `  .env: JWT_SECRET, BIZCITY_SECRETS_KEY and APP_RUNTIME_PASSWORD generated for this app (mode 600), DATABASE_URL ${data.databaseUrl ? 'taken from your environment' : 'NOT set — edit .env'}`,
    data.runtimeLogin ? `  .env.run: the server logs in as ${data.runtimeRole} (its own password, generated, mode 600; migrate gives the role LOGIN)` : `  .env.run: DB_SET_ROLE=${data.runtimeRole} (set DATABASE_URL in .env for a separate runtime login, see .env.run)`,
    'next:',
    ...data.next.map((c) => `  ${c}`),
    '  # bootstrap creates the first tenant + owner; the sign-in is in .owner-signin.txt (mode 600). The server listens on port ' + data.port + '.',
  ].join('\n');
}
