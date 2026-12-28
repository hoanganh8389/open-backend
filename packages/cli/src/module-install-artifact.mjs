// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 (PHASE-009 doc 63 §6 A4, APR100 F1) — `bizcity module install <file.tgz|folder>`: cài module TỪ GÓI.
//   Thứ tự: verify (CER-A3) ⇒ gói hỏng bị từ chối TRƯỚC khi ghi bất cứ gì · bất biến phiên bản (cùng bản, khác băm ⇒ MODULE_IMMUTABLE ở production) ·
//   không đè module mã nguồn của app · giải nén vào thư mục tạm trong `modules/` · đổi chỗ (giữ bản cũ để trả lại nếu cài lỗi) · installModules của lõi với host
//   DẪN XUẤT + nguồn artifact (history của module_registry) · ghi `module-artifacts.lock.json` chỉ khi cài đạt. --dry-run: lập kế hoạch từ thư mục tạm rồi xoá.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { RECEIPT, verifyModule } from './module-pack.mjs';
import { sha512Integrity, tarEntries } from './release-check.mjs';
import { satisfies } from '@bizcity/platform/core/module-plan';

const MODULES_DIR = 'modules';

/** Thông tin artifact từ kết quả verify: thư mục pack (có biên nhận) hoặc .tgz trơn. */
function artifactOf(target, v) {
  if (v.receipt) {
    const a = v.artifact;
    return { tgz: path.join(target, a.file), file: a.file, sha256: a.sha256, integrity: a.integrity, ...(a.sourceCommit ? { sourceCommit: a.sourceCommit } : {}) };
  }
  return { tgz: target, file: path.basename(target), sha256: v.digest, integrity: sha512Integrity(readFileSync(target)) };
}

function unpackInto(tgz, into) {
  for (const e of tarEntries(gunzipSync(readFileSync(tgz)))) {
    const p = path.join(into, e.name.slice('package/'.length));
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, e.body);
  }
}

/**
 * Install a packed module into an app. `deps`: `hashDir` (hashModuleDir), `artifacts` (module-sdk ./artifacts: readArtifactLock, writeArtifactLock,
 * loadModuleArtifacts, loadArtifactDir), `appModules()` ⇒ { modules } (the app's static list), `install(mods, opts)` (server installModules), `host` (derived).
 * Returns the install report plus `artifact`; `errors` non-empty ⇒ nothing stays written (the previous folder and lock are restored).
 */
export async function installArtifact({ appDir, target, by, policy, dryRun, now = new Date() }, deps) {
  const abs = path.resolve(target);
  const v = verifyModule(abs);
  if (v.errors.length) return { target: abs, errors: v.errors.map((e) => `verify: ${e}`), stage: 'verify' };
  const { key, version, id } = v.module;
  const art = artifactOf(abs, v);
  const base = { target: abs, module: { ...(id ? { id } : {}), key, version }, artifact: { file: art.file, sha256: art.sha256, integrity: art.integrity, ...(art.sourceCommit ? { sourceCommit: art.sourceCommit } : {}) } };
  const refuse = (msg) => ({ ...base, errors: [`${key}: ${msg}`], stage: 'plan' });

  const lock = deps.artifacts.readArtifactLock(appDir);
  const prev = lock.modules.find((m) => m.key === key);
  if (prev && prev.version === version && prev.sha256 !== art.sha256 && policy === 'production') {
    return refuse(`cùng phiên bản ${version} nhưng gói khác (đã cài ${prev.sha256}, gói ${art.sha256}) — production không nhận; nâng phiên bản module (MODULE_IMMUTABLE)`);
  }
  // [2026-12-29 02:53 AM Johnny Chu - Chu Hoàng Anh] CER-06A — gói bản THẤP hơn bản đã cài ⇒ từ chối hạ cấp (như discover của module-sdk, FIRST-MODULE "a downgrade is refused").
  //   Trước đây installModules ghi "upgrade" 1.1.0 → 1.0.0 và lock về bản cũ trong khi schema đã ở bản mới. Dữ liệu đã migrate khôi phục bằng bản sao lưu, không bằng hạ mã.
  if (prev && prev.version !== version && !satisfies(version, `>${prev.version}`, { includePrerelease: true })) {
    return refuse(`hạ cấp ${prev.version} → ${version} không được phép (đã cài ${prev.sha256}); cài bản cao hơn, hoặc khôi phục từ bản sao lưu (MODULE_DOWNGRADE)`);
  }
  const { modules: statics } = await deps.appModules();
  if (statics.some((m) => m?.manifest?.key === key)) return refuse(`app đã khai module "${key}" trong danh sách tĩnh (modules.mjs) — gỡ dòng đó trước khi cài bản đóng gói`);
  const modsDir = path.join(appDir, MODULES_DIR);
  const dest = path.join(modsDir, key);
  if (existsSync(dest) && !prev && deps.hashDir(dest) !== art.sha256) return refuse(`${MODULES_DIR}/${key} đã có và không phải gói đã cài — không đè mã nguồn của app`);

  mkdirSync(modsDir, { recursive: true });
  const tag = randomBytes(4).toString('hex');
  const staging = path.join(modsDir, `.incoming-${key}-${tag}`);
  const backup = path.join(modsDir, `.previous-${key}-${tag}`);
  unpackInto(art.tgz, staging);
  if (deps.hashDir(staging) !== art.sha256) { rmSync(staging, { recursive: true, force: true }); return refuse('băm thư mục sau khi giải nén khác gói — không cài'); }

  const others = (await deps.artifacts.loadModuleArtifacts({ appDir, skip: [key] })).loaded;
  const source = { kind: 'artifact', file: art.file, sha256: art.sha256, ...(art.integrity ? { integrity: art.integrity } : {}), ...(art.sourceCommit ? { sourceCommit: art.sourceCommit } : {}) };
  if (dryRun) {
    try {
      const def = await deps.artifacts.loadArtifactDir(staging, { key, version, sha256: art.sha256 }, appDir);
      const rep = await deps.install([...statics, ...others, def], { by, policy, dryRun: true, host: deps.host, sources: { [key]: source } });
      return { ...base, ...rep, dryRun: true };
    } finally { rmSync(staging, { recursive: true, force: true }); }
  }

  const hadDest = existsSync(dest);
  if (hadDest) renameSync(dest, backup);
  renameSync(staging, dest);
  const restore = () => {
    rmSync(dest, { recursive: true, force: true });
    if (hadDest) renameSync(backup, dest);
  };
  let rep;
  try {
    const def = await deps.artifacts.loadArtifactDir(dest, { key, version, sha256: art.sha256 }, appDir);
    rep = await deps.install([...statics, ...others, def], { by, policy, host: deps.host, sources: { [key]: source } });
  } catch (e) { restore(); return { ...base, errors: [`${key}: ${e instanceof Error ? e.message : String(e)}`], stage: 'install' }; }
  if (rep.errors.some((e) => e.startsWith(`${key}: `)) || !rep.order.includes(key)) {
    restore();
    return { ...base, ...rep, errors: rep.errors.length ? rep.errors : [`${key}: không vào được kế hoạch cài`], stage: 'install' };
  }
  if (hadDest) rmSync(backup, { recursive: true, force: true });
  const entry = { key, ...(id ? { id } : {}), version, dir: `${MODULES_DIR}/${key}`, file: art.file, sha256: art.sha256,
    ...(art.integrity ? { integrity: art.integrity } : {}), ...(art.sourceCommit ? { sourceCommit: art.sourceCommit } : {}),
    installedBy: by, installedAt: now.toISOString(), ...(prev && (prev.version !== version || prev.sha256 !== art.sha256) ? { previous: { version: prev.version, sha256: prev.sha256 } } : {}) };
  deps.artifacts.writeArtifactLock(appDir, { ...lock, modules: [...lock.modules.filter((m) => m.key !== key), entry] });
  return { ...base, ...rep, dir: dest, lock: entry };
}
export { RECEIPT };
