// [2026-12-28 05:40 PM Johnny Chu - Chu Hoàng Anh] CER-A1 (PHASE-009 doc 62 §7, doc 63 §6 A1) — trường 1.x additive của bizcity_module@1, không CSDL:
//   manifest cũ (không trường mới) vẫn hợp lệ; trường đúng ⇒ ĐẠT ở cả inspectModuleDir (khám thư mục) lẫn defineModule (nạp mã);
//   ca âm: digest / integrity / commit sai khuôn, owns.paths thoát repo, chế độ degradation lạ, degradation cho thứ module không cần, cổng sai khuôn,
//   libraries pin sai khuôn, requires.core không khớp lõi hay lệch giữa mã và manifest; ModuleDef.dir nhận đường dẫn / URL file:.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.DATABASE_URL ??= 'postgres://x@localhost/x';
const S = await import('../../module-sdk/dist/index.js');

const base = (extra = {}) => ({
  contract: 'bizcity_module@1', id: 'bizcity.mua-hang', key: 'mua-hang', kind: 'module', version: '0.1.0', label: 'Mua hàng', description: 'Phiếu mua',
  owners: ['@lane-t'], standard: '^1.0', requires: { capabilities: ['ledger.submit', 'masterdata.read'] }, actions: [], ...extra,
});
const good = {
  artifact: { file: 'mua-hang-0.1.0.tgz', sha256: `sha256:${'a'.repeat(64)}`, integrity: `sha512-${'A'.repeat(86)}==`, sourceCommit: 'b'.repeat(40) },
  owns: { paths: ['modules/mua-hang/**', 'apps/api/src/phan-he/mua-hang/'] },
  ports: { provides: [{ name: 'mua-hang.purchase', version: '1.0.0' }], requires: [{ name: 'accounting.intake', version: '^1' }] },
  degradation: { 'ledger.submit': 'block', 'accounting.intake': 'readonly' },
  libraries: [{ id: 'vn.tham-so-phap-ly', at: 'docDate', required: true, version: '1.0.0', contentHash: `sha256:${'c'.repeat(64)}` }],
};
const dirOf = (manifest) => {
  const d = mkdtempSync(path.join(tmpdir(), 'cer-a1-'));
  writeFileSync(path.join(d, 'bizcity.module.json'), JSON.stringify(manifest));
  writeFileSync(path.join(d, 'module.mjs'), 'export default {};\n');
  return d;
};
const errsOf = (m) => S.manifestFieldErrors(m);

test('manifest cũ (không trường 1.x) vẫn ĐẠT; trường 1.x đúng ⇒ ĐẠT ở inspectModuleDir và defineModule', () => {
  assert.deepEqual(errsOf(base()), []);
  const old = S.inspectModuleDir(dirOf(base()));
  assert.deepEqual(old.errors, []);
  assert.ok(old.notChecked.some((n) => /bản lõi tương thích/.test(n)), 'không khai requires.core ⇒ vẫn ghi là chưa kiểm');

  const m = base(good);
  assert.deepEqual(errsOf(m), []);
  const r = S.inspectModuleDir(dirOf(m));
  assert.deepEqual(r.errors, [], r.errors.join(' | '));
  const def = S.defineModule({ manifest: m });
  assert.equal(def.manifest.artifact.sha256, good.artifact.sha256);
});

test('ca âm: digest / integrity / commit / tên tệp sai khuôn, trường lạ trong artifact', () => {
  const e = errsOf(base({ artifact: { file: '../x.tgz', sha256: 'sha256:abc', integrity: 'sha256-xyz', sourceCommit: 'abc1234', extra: 1 } }));
  for (const s of ['artifact.file', 'artifact.sha256', 'artifact.integrity', 'artifact.sourceCommit', 'artifact.extra']) assert.ok(e.some((x) => x.startsWith(s)), `thiếu ${s}: ${e.join(' | ')}`);
  assert.ok(errsOf(base({ artifact: 'x' })).some((x) => /^artifact phải là/.test(x)));
  assert.ok(errsOf(base({ artifact: { file: 'a.tgz', sha256: `SHA256:${'a'.repeat(64)}` } })).some((x) => /artifact\.sha256/.test(x)), 'chữ hoa ⇒ sai');
});

test('ca âm: owns.paths thoát repo / tuyệt đối / "\\" / trùng', () => {
  const e = errsOf(base({ owns: { paths: ['../ngoai', 'modules/../../x', '/etc/passwd', 'C:/x', 'a\\b', 'ok/**', 'ok/**', 'a//b'] } }));
  assert.ok(e.some((x) => /"\.\.\/ngoai".*ra ngoài repo/.test(x)));
  assert.ok(e.some((x) => /"modules\/\.\.\/\.\.\/x".*ra ngoài repo/.test(x)));
  assert.ok(e.some((x) => /"\/etc\/passwd".*tương đối/.test(x)));
  assert.ok(e.some((x) => /"C:\/x".*tương đối/.test(x)));
  assert.ok(e.some((x) => /"a\\b"/.test(x)));
  assert.ok(e.some((x) => /"ok\/\*\*" khai hai lần/.test(x)));
  assert.ok(e.some((x) => /"a\/\/b".*đoạn rỗng/.test(x)));
  assert.equal(S.ownedPathError('modules/mua-hang/**'), null);
  // inspectModuleDir chặn luôn (cùng hàm)
  const r = S.inspectModuleDir(dirOf(base({ owns: { paths: ['../ngoai'] } })));
  assert.equal(r.ok, false); assert.ok(r.errors.some((x) => /owns\.paths/.test(x)));
});

test('ca âm: degradation chế độ lạ / cho thứ module không cần; cổng sai khuôn, trùng, vừa cấp vừa cần, version sai', () => {
  const e = errsOf(base({ degradation: { 'ledger.submit': 'skip', 'khong.can': 'hide' } }));
  assert.ok(e.some((x) => /degradation\.ledger\.submit: chế độ "skip" không có/.test(x)), e.join(' | '));
  assert.ok(e.some((x) => /degradation\.khong\.can: không có trong requires\.capabilities hay ports\.requires/.test(x)));
  const p = errsOf(base({ ports: { provides: [{ name: 'Sai Ten', version: '1.0.0' }, { name: 'x', version: '^1' }, { name: 'y', version: '1.0.0' }], requires: [{ name: 'y', version: '^1' }, { name: 'z', version: 'abc' }, { name: 'z', version: '^1' }] } }));
  for (const re of [/ports\.provides: tên cổng "Sai Ten"/, /ports\.provides\.x: version "\^1" phải là semver/, /ports\.requires\.z: version "abc"/, /ports\.requires: cổng "z" khai hai lần/, /cổng "y" vừa cấp vừa cần/]) assert.ok(p.some((x) => re.test(x)), `${re} ∉ ${p.join(' | ')}`);
  const l = errsOf(base({ libraries: [{ id: 'vn.x', version: '1.0', contentHash: 'sha256:zz' }, { id: 'Sai' }] }));
  for (const re of [/libraries\.vn\.x: version "1\.0"/, /libraries\.vn\.x: contentHash/, /libraries: id "Sai"/]) assert.ok(l.some((x) => re.test(x)), `${re} ∉ ${l.join(' | ')}`);
  assert.throws(() => S.defineModule({ manifest: base({ degradation: { 'ledger.submit': 'skip' } }) }), /chế độ "skip"/, 'defineModule dừng nạp cùng lỗi');
});

test('requires.core trong manifest: sai khuôn / không khớp lõi ⇒ chặn khi khám; mã + manifest lệch ⇒ defineModule chặn; chỉ manifest ⇒ ModuleDef.requires.core', () => {
  assert.ok(errsOf(base({ requires: { capabilities: [], core: 'abc' } })).some((x) => /requires\.core "abc"/.test(x)));
  const r = S.inspectModuleDir(dirOf(base({ requires: { capabilities: [], core: '^99' } })));
  assert.ok(r.errors.some((x) => /requires\.core "\^99" không khớp bản lõi/.test(x)), r.errors.join(' | '));
  const ok = S.inspectModuleDir(dirOf(base({ requires: { capabilities: [], core: `>=${S.CORE_VERSION}` } })));
  assert.deepEqual(ok.errors, []); assert.ok(!ok.notChecked.some((n) => /bản lõi tương thích/.test(n)), 'đã kiểm ⇒ không còn trong notChecked');
  const m = base({ requires: { capabilities: [], core: `>=${S.CORE_VERSION}` } });
  assert.equal(S.defineModule({ manifest: m }).requires.core, `>=${S.CORE_VERSION}`);
  assert.throws(() => S.defineModule({ manifest: m, requires: { core: '^0.1' } }), /requires\.core trong mã "\^0\.1" khác manifest/);
  assert.throws(() => S.defineModule({ manifest: base({ requires: { capabilities: [], core: '^99' } }) }), /requires\.core "\^99" không khớp bản lõi/);
});

test('ModuleDef.dir: đường dẫn hoặc URL file: ⇒ đường dẫn; không khai ⇒ không có', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cer-a1-dir-'));
  assert.equal(S.defineModule({ manifest: base(), dir: d }).dir, d);
  assert.equal(path.resolve(S.defineModule({ manifest: base(), dir: pathToFileURL(d + path.sep) }).dir), path.resolve(d));
  assert.equal('dir' in S.defineModule({ manifest: base() }), false);
});

// [2026-12-29 11:03 AM Johnny Chu - Chu Hoàng Anh] L-297 — module thật import bizcity.module.json: TypeScript mở chữ cố định thành string; kiểu manifest phải nhận, không thì typecheck của app đỏ khi nâng lõi
test('L-297 — tsc nhận manifest import từ JSON có libraries[].at và degradation', { timeout: 120_000 }, async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const { fileURLToPath } = await import('node:url');
  const sdk = fileURLToPath(new URL('../../module-sdk/', import.meta.url));
  const dir = mkdtempSync(sdk + '.l271-');
  try {
    writeFileSync(dir + '/m.json', JSON.stringify({ contract: 'bizcity_module@1', id: 'a/b', key: 'thu', kind: 'module', version: '1.0.0', label: 'Thử',
      requires: { capabilities: ['accounting'] }, degradation: { accounting: 'readonly' }, libraries: [{ id: 'vn.tham-so-phap-ly', at: 'docDate', required: true }] }));
    writeFileSync(dir + '/i.ts', "import m from './m.json' with { type: 'json' };\nimport type { ModuleManifestLike } from '../dist/index.js';\nexport const x: ModuleManifestLike = m;\n");
    const tsc = createRequire(new URL('../package.json', import.meta.url)).resolve('typescript/bin/tsc');
    const r = spawnSync(process.execPath, [tsc, '--noEmit', '--strict', '--skipLibCheck', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'es2022', '--resolveJsonModule', dir + '/i.ts'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
