// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 (PHASE-009 doc 63 §6 A4, APR100 F1) — nạp module CÀI TỪ GÓI (artifact) ở mọi môi trường, kể cả production:
//   `bizcity module install <file.tgz>` kiểm gói (`module verify`), giải nén vào `modules/<khoá>/` của app và ghi một dòng `module-artifacts.lock.json`
//   (khoá, phiên bản, băm mã = artifact.sha256, integrity, commit nguồn, ai, khi nào). Ở đây: đọc / ghi sổ đó và nạp module của nó — băm thư mục PHẢI khớp sổ
//   TRƯỚC khi import (lệch ⇒ không nạp, kèm lý do; decideLoad lúc khởi động so thêm với module_registry). Khác dev-loader: không chặn production, vì mã đã
//   qua kiểm gói và băm được ghi lại; bất biến phiên bản (cùng bản, khác băm) do `bizcity module install` + decideInstall chặn.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashModuleDir, moduleDirEscapes } from '@bizcity/platform/core/module-registry';
import type { ModuleDef } from './index.js';
import { ENTRY_FILE } from './discover.js';
import { DROP_IN_SDK } from './dev-loader.js';

/** Code digest of a module folder (`sha256:<hex>`, same as `module_registry.build_hash` and an artifact's `sha256`). Re-exported for installers. */
export { hashModuleDir };

/** File name of the artifact lock at the app root. */
export const ARTIFACT_LOCK = 'module-artifacts.lock.json';
/** Schema id of the artifact lock. */
export const ARTIFACT_LOCK_SCHEMA = 'bizcity_module_artifacts@1';

/**
 * One installed artifact: where it lives (`dir`, relative to the app root), what was installed (`file`, `sha256` = code digest = `build_hash`,
 * `integrity`, `sourceCommit`), who and when, and the previous version / digest when it replaced one.
 * @bizcity-role CTR RNT
 */
export interface ArtifactLockEntry {
  key: string; id?: string; version: string; dir: string;
  file: string; sha256: string; integrity?: string; sourceCommit?: string;
  installedBy: string; installedAt: string;
  previous?: { version: string; sha256: string };
}
/**
 * Content of `module-artifacts.lock.json`.
 * @bizcity-role CTR RNT
 */
export interface ArtifactLock { schema: typeof ARTIFACT_LOCK_SCHEMA; modules: ArtifactLockEntry[] }
/**
 * A module loaded from an installed artifact: the definition, its folder and its lock entry — ready for `registerModules` / `installModules`.
 * @bizcity-role RNT
 */
export type LoadedArtifact = ModuleDef & { dir: string; artifact: ArtifactLockEntry };

/**
 * Read the artifact lock of an app (empty when the file does not exist).
 * @bizcity-role RNT
 */
export function readArtifactLock(appDir: string): ArtifactLock {
  const f = path.join(appDir, ARTIFACT_LOCK);
  if (!existsSync(f)) return { schema: ARTIFACT_LOCK_SCHEMA, modules: [] };
  const lock = JSON.parse(readFileSync(f, 'utf8')) as ArtifactLock;
  if (lock.schema !== ARTIFACT_LOCK_SCHEMA || !Array.isArray(lock.modules)) throw new Error(`${f}: schema phải là ${ARTIFACT_LOCK_SCHEMA} với modules[]`);
  return lock;
}
/**
 * Write the artifact lock (entries sorted by key, stable formatting).
 * @bizcity-role RNT
 */
export function writeArtifactLock(appDir: string, lock: ArtifactLock): void {
  const out = { schema: ARTIFACT_LOCK_SCHEMA, modules: [...lock.modules].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) };
  writeFileSync(path.join(appDir, ARTIFACT_LOCK), `${JSON.stringify(out, null, 2)}\n`);
}

/**
 * Load one module folder whose code digest must equal `expect.sha256` (checked BEFORE the import). The entry `module.mjs` may be a static module
 * (`export default { ...defineModule(…), dir }`) or a drop-in function (`export default (sdk) => defineModule(…)`, given the public SDK). Its manifest key
 * and version must equal `expect`. Throws with the reason; never imports code whose digest does not match.
 * @bizcity-role RNT
 */
export async function loadArtifactDir(dir: string, expect: { key: string; version: string; sha256: string }, root?: string): Promise<ModuleDef & { dir: string }> {
  if (!existsSync(dir)) throw new Error(`${expect.key}: thư mục ${dir} không có`);
  const esc = moduleDirEscapes(dir, root);
  if (esc.length) throw new Error(`${expect.key}: mã thoát khỏi thư mục module — ${esc.join('; ')} (UAR_MODULE_ESCAPE)`);
  const hash = hashModuleDir(dir);
  if (hash !== expect.sha256) throw new Error(`${expect.key}: băm thư mục ${hash} khác gói đã cài ${expect.sha256} — mã đã bị sửa sau khi cài (MODULE_ARTIFACT_CHANGED)`);
  const entry = (await import(pathToFileURL(path.join(dir, ENTRY_FILE)).href) as { default?: unknown }).default;
  const def = (typeof entry === 'function' ? (entry as (sdk: typeof DROP_IN_SDK) => ModuleDef)(DROP_IN_SDK) : entry) as ModuleDef | undefined;
  if (!def?.manifest) throw new Error(`${expect.key}: ${ENTRY_FILE} phải export default một module (defineModule) hoặc (sdk) => defineModule(…)`);
  if (def.manifest.key !== expect.key || def.manifest.version !== expect.version) throw new Error(`${expect.key}: ${ENTRY_FILE} khai ${def.manifest.key}@${def.manifest.version}, gói là ${expect.key}@${expect.version}`);
  return { ...def, dir };
}

/**
 * Load every module listed in the app's artifact lock, in any environment (production included). A folder that is gone, escapes the app, or whose
 * code digest differs from the lock is skipped with the reason (the app keeps running without it); nothing unverified is imported.
 * @bizcity-role RNT
 */
export async function loadModuleArtifacts(opts: { appDir: string; log?: (line: string) => void; /** Keys not to load (e.g. the one being replaced). */ skip?: readonly string[] }): Promise<{ loaded: LoadedArtifact[]; skipped: { key: string; reason: string }[] }> {
  const appDir = path.resolve(opts.appDir);
  const log = opts.log ?? (() => {});
  const loaded: LoadedArtifact[] = []; const skipped: { key: string; reason: string }[] = [];
  for (const e of readArtifactLock(appDir).modules) {
    if (opts.skip?.includes(e.key)) continue;
    const dir = path.resolve(appDir, e.dir);
    const rel = path.relative(realpathSync(appDir), existsSync(dir) ? realpathSync(dir) : dir);
    if (rel.startsWith('..') || path.isAbsolute(rel)) { skipped.push({ key: e.key, reason: `${e.dir} nằm ngoài app` }); log(`module ${e.key}: SKIPPED — ${e.dir} outside the app`); continue; }
    try {
      loaded.push({ ...(await loadArtifactDir(dir, e, appDir)), artifact: e });
      log(`module ${e.key}@${e.version}: loaded (artifact ${e.sha256.slice(7, 19)})`);
    } catch (err) { skipped.push({ key: e.key, reason: (err as Error).message }); log(`module ${e.key}: SKIPPED — ${(err as Error).message}`); }
  }
  return { loaded, skipped };
}
