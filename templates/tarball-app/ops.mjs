// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-07 11:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — deploy-time operations, run with the migration role (start never does these).
//   node ops.mjs migrate     → core + app migrations (advisory lock, checksums)
//   node ops.mjs install     → record the modules (version + code hash) in module_registry
//   node ops.mjs bootstrap   → stop if a migration is not applied (never migrates), then the first tenant + owner once (sign-in in .owner-signin.txt)
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — one database, many tenants (OB-L0 2026-12-29 Q1/Q2); both stop if a migration is not applied; passwords only go to a 0600 file:
//   node ops.mjs tenant add <code> [--name "<name>"] [--owner-email <email>]   → one more tenant + its owner (sign-in in .owner-signin-<code>.txt)
//   node ops.mjs user add <tenant> <email> --role <role> [--name "<name>"]      → a user with a limited role (sign-in in .user-signin-<tenant>-<email>.txt)
// [2026-12-28 07:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — namespace import: bootstrap needs core 0.9.17 exports; migrate / install must still load on an older core (AT-33 starts from 0.8.0-beta.7)
import * as server from '@bizcity/server';
import { writeFileSync } from 'node:fs';
import { allModules, migrations } from './modules.mjs';
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — the app's limited roles must be known before `user add` checks one
import './roles.mjs';

const op = process.argv[2];
// [2026-12-10 09:17 PM Johnny Chu - Chu Hoàng Anh] L-182 — a UAR error (wrong configuration, module plan…) prints one line + the fix, no stack trace
const uarExit = (e) => { if (e?.name !== 'UarError') throw e; console.error(e.message + (e.remedy ? `\n  ${e.remedy}` : '')); process.exit(1); };
// [2026-12-28 06:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — bootstrap is a deploy-time step: it runs as the login (migration) role even when DB_SET_ROLE is set for the app
if (op === 'bootstrap') delete process.env.DB_SET_ROLE;
// [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — tenant add / user add are deploy-time steps too: migration (login) role
const sub = process.argv[3];
const deployAdd = (op === 'tenant' || op === 'user') && sub === 'add';
if (deployAdd) delete process.env.DB_SET_ROLE;
const flag = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const positional = () => { const out = []; for (let i = 4; i < process.argv.length; i++) { if (process.argv[i].startsWith('--')) { i++; continue; } out.push(process.argv[i]); } return out; };
const signinFile = (name) => name.replace(/[^A-Za-z0-9._@-]/g, '_');
const writeSignin = (file, lines) => writeFileSync(file, [...lines, ''].join('\n'), { encoding: 'utf8', mode: 0o600 });
const stopIfPending = async () => {
  const pending = await server.pendingMigrationFiles({ migrations });
  if (!pending.length) return;
  console.error(`UAR_SCHEMA_PENDING: ${pending.length} migration(s) not applied (${pending.slice(0, 3).join(', ')}${pending.length > 3 ? ', …' : ''})\n  Run \`pnpm run migrate\` with the migration role. Nothing was added.`);
  await server.closeDatabase(); process.exit(1);
};
const needCore = (fn) => { if (typeof server[fn] !== 'function') { console.error(`${op} ${sub} needs a core newer than 0.9.17 (@bizcity/server has no ${fn}).`); process.exit(1); } };
// [2026-12-28 10:07 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — OWNER_SIGNIN_FILE: where bootstrap writes the one-time sign-in (the compose setup service points it at a volume)
const SIGNIN = process.env.OWNER_SIGNIN_FILE || '.owner-signin.txt';
try {
  if (op === 'migrate') console.log(`APPLIED ${(await server.migrate({ migrations, log: () => {} })).length}`);
  else if (op === 'install') {
    // [2026-12-28 07:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-05 — static modules + packed ones (module-artifacts.lock.json); an artifact that no longer matches its lock stops the install
    const { modules, skipped } = await allModules();
    if (skipped.length) { console.error(skipped.map((x) => `${x.key}: ${x.reason}`).join('\n')); process.exit(1); }
    const r = await server.installModules(modules, { by: process.env.INSTALLED_BY ?? 'deploy', policy: 'production' });
    if (r.errors.length) { console.error(r.errors.join('\n')); process.exit(1); }
    console.log(`INSTALLED ${JSON.stringify({ installed: r.installed, unchanged: r.unchanged })}`);
  } else if (op === 'bootstrap') {
    // [2026-12-28 06:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — no silent migrate: pending files ⇒ stop with the command to run; the first owner once (ifMissing)
    const pending = await server.pendingMigrationFiles({ migrations });
    if (pending.length) {
      console.error(`UAR_SCHEMA_PENDING: ${pending.length} migration(s) not applied (${pending.slice(0, 3).join(', ')}${pending.length > 3 ? ', …' : ''})\n  Run \`pnpm run migrate\` with the migration role. Start and bootstrap never migrate.`);
      await server.closeDatabase(); process.exit(1);
    }
    const r = await server.createFirstOwner({ ifMissing: true, createTenant: true, tenantCode: process.env.TENANT_CODE || undefined, by: process.env.INSTALLED_BY ?? 'bootstrap' });
    await server.closeDatabase();
    if (r.skipped) console.log(`OWNER exists for tenant ${r.tenantCode} — sign in with that account (${SIGNIN} if this machine created it)`);
    else {
      writeFileSync(SIGNIN, [`# local sign-in created by node ops.mjs bootstrap — keep out of git`, `tenant=${r.tenantCode}`, `email=${r.email}`, `password=${r.password}`, `must_change_password=${r.mustChangePassword}`, ''].join('\n'), { encoding: 'utf8', mode: 0o600 });
      console.log(`OWNER created for tenant ${r.tenantCode}: ${r.email} — password in ${SIGNIN} (shown once, change it at the first sign-in)`);
    }
  } else if (op === 'tenant' && sub === 'add') {
    // [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — one more tenant in the same database + its owner; refuses an existing code (TENANT_EXISTS)
    needCore('addTenant');
    const [code] = positional();
    if (!code) { console.error('usage: node ops.mjs tenant add <code> [--name "<name>"] [--owner-email <email>]'); process.exit(2); }
    await stopIfPending();
    const by = process.env.INSTALLED_BY ?? 'ops';
    const t = await server.addTenant({ code, name: flag('--name'), by });
    const o = await server.createFirstOwner({ tenantCode: t.tenantCode, email: flag('--owner-email'), by });
    await server.closeDatabase();
    const file = signinFile(`.owner-signin-${t.tenantCode}.txt`);
    writeSignin(file, [`# local sign-in created by node ops.mjs tenant add — keep out of git`, `tenant=${o.tenantCode}`, `email=${o.email}`, `password=${o.password}`, `must_change_password=${o.mustChangePassword}`]);
    console.log(`TENANT ${t.tenantCode} added; OWNER ${o.email} — password in ${file} (shown once, change it at the first sign-in)`);
  } else if (op === 'user' && sub === 'add') {
    // [2026-12-29 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — a user with a limited role; owner / admin / roles that grant rights are refused (ROLE_TOO_STRONG)
    needCore('addUser');
    const [tenantCode, email] = positional();
    const role = flag('--role');
    if (!tenantCode || !email || !role) { console.error('usage: node ops.mjs user add <tenant> <email> --role <role> [--name "<name>"]'); process.exit(2); }
    await stopIfPending();
    const u = await server.addUser({ tenantCode, email, role, fullName: flag('--name'), by: process.env.INSTALLED_BY ?? 'ops' });
    await server.closeDatabase();
    const file = signinFile(`.user-signin-${u.tenantCode}-${u.email}.txt`);
    writeSignin(file, [`# local sign-in created by node ops.mjs user add — keep out of git`, `tenant=${u.tenantCode}`, `email=${u.email}`, `role=${u.role}`, `password=${u.temporaryPassword}`, `must_change_password=true`]);
    console.log(`USER ${u.email} (${u.role}) added to tenant ${u.tenantCode} — password in ${file} (shown once, change it at the first sign-in)`);
  } else { console.error('usage: node ops.mjs migrate|install|bootstrap|tenant add|user add'); process.exit(2); }
} catch (e) {
  // [2026-12-28 06:12 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — refusals of createFirstOwner (several tenants, weak password…) print one line + the fix
  if ((op === 'bootstrap' || deployAdd) && e?.code && e?.name !== 'UarError') { console.error(`${e.code}: ${e.message}${e.details?.remedy ? `\n  ${e.details.remedy}` : ''}`); process.exit(1); }
  uarExit(e);
}
process.exit(0);
