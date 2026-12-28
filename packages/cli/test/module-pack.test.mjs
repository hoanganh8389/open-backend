// [2026-12-28 06:31 PM Johnny Chu - Chu Hoàng Anh] CER-A3 (PHASE-009 doc 63 §6 A3) — `bizcity module pack | verify`, tiến trình thật, KHÔNG CSDL:
//   đóng module mẫu ⇒ verify ĐẠT; artifact.sha256 = hashModuleDir (lõi) của thư mục gốc VÀ của gói đã giải nén; cùng tệp vào ⇒ cùng byte / cùng băm;
//   sửa một byte ⇒ bị từ chối (cả khi kẻ sửa cập nhật SHA256SUMS + integrity); pack từ chối symlink, node_modules, script cài, manifest mang artifact;
//   verify từ chối mục tar thoát đường dẫn, tuyệt đối, liên kết, node_modules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { hashModuleDir } from '@bizcity/platform/core/module-registry';
import { codeDigest, deterministicTgz, packModule, RECEIPT, verifyModule } from '../src/module-pack.mjs';
import { sha256, sha512Integrity, SUMS, sumsText, tarEntries } from '../src/release-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'app');
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');

let TMP, APP, env;
function cli(args) {
  const r = spawnSync(process.execPath, [BIN, ...args, '--json'], { cwd: APP, env, encoding: 'utf8', timeout: 120_000 });
  let res = null; try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { res = null; }
  return { status: r.status, res, out: r.stdout, err: r.stderr };
}
const copyModule = (name) => { const d = path.join(TMP, name); cpSync(path.join(FIXTURE, 'modules', 'hello'), d, { recursive: true }); return d; };
const unpack = (tgz, into) => { for (const e of tarEntries(gunzipSync(readFileSync(tgz)))) { const p = path.join(into, e.name.slice('package/'.length)); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, e.body); } return into; };

/** tar thô cho ca tấn công: mỗi mục { name, type, body? } (tarListing không kiểm checksum). */
function rawTgz(items) {
  const parts = [];
  for (const it of items) {
    const body = Buffer.from(it.body ?? '');
    const h = Buffer.alloc(512);
    h.write(it.name, 0, 100, 'utf8');
    h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(body.length.toString(8).padStart(11, '0') + '\0', 124); h.write('00000000000\0', 136);
    h.write(it.type ?? '0', 156); if (it.link) h.write(it.link, 157, 100, 'utf8'); h.write('ustar\0', 257); h.write('00', 263);
    h.fill(0x20, 148, 156); let s = 0; for (const b of h) s += b; h.write(s.toString(8).padStart(6, '0') + '\0 ', 148);
    parts.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}
const MANIFEST = readFileSync(path.join(FIXTURE, 'modules', 'hello', 'bizcity.module.json'), 'utf8');

before(() => {
  TMP = mkdtempSync(path.join(HERE, '.tmp-module-pack-'));
  APP = path.join(TMP, 'app');
  cpSync(FIXTURE, APP, { recursive: true, filter: (src) => !src.includes(`${path.sep}data`) });
  env = { ...process.env, NODE_ENV: 'development', OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DATABASE_URL', 'TEST_DATABASE_URL', 'DB_SET_ROLE', 'APP_RUNTIME_ROLE']) delete env[k];
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test('pack ⇒ verify ĐẠT; artifact.sha256 = hashModuleDir của thư mục gốc và của gói đã giải nén (CLI thật)', { timeout: 300_000 }, () => {
  const out = path.join(TMP, 'out-cli');
  const p = cli(['module', 'pack', 'hello', '--out', out, '--source-commit', 'a'.repeat(40)]);
  assert.equal(p.status, 0, p.out + p.err);
  const d = p.res.data;
  assert.deepEqual(d.module, { id: 'clifixture.hello', key: 'hello', version: '1.0.0' });
  assert.equal(d.artifact.file, 'hello-1.0.0.tgz');
  assert.equal(d.artifact.sourceCommit, 'a'.repeat(40));
  assert.equal(d.artifact.sha256, hashModuleDir(path.join(APP, 'modules', 'hello')), 'băm mã = hashModuleDir của thư mục nguồn');
  const unpacked = unpack(path.join(out, d.artifact.file), path.join(TMP, 'unpacked'));
  assert.equal(hashModuleDir(unpacked), d.artifact.sha256, 'băm mã = hashModuleDir của gói đã giải nén');
  const tgz = readFileSync(path.join(out, d.artifact.file));
  assert.equal(d.artifact.integrity, sha512Integrity(tgz));
  const receipt = JSON.parse(readFileSync(path.join(out, RECEIPT), 'utf8'));
  assert.equal(receipt.schema, 'bizcity_module_artifact@1');
  assert.equal(receipt.signed, false);
  assert.match(readFileSync(path.join(out, SUMS), 'utf8'), /^[0-9a-f]{64} \*hello-1\.0\.0\.tgz$/m);
  assert.equal(JSON.parse(readFileSync(path.join(out, 'sbom.cdx.json'), 'utf8')).bomFormat, 'CycloneDX');

  const v = cli(['module', 'verify', out]);
  assert.equal(v.status, 0, v.out + v.err);
  assert.equal(v.res.data.digest, d.artifact.sha256);
  const bare = cli(['module', 'verify', path.join(out, d.artifact.file)]);
  assert.equal(bare.status, 0, bare.out + bare.err);
  assert.equal(bare.res.data.receipt, false);
});

test('cùng tệp vào ⇒ cùng byte .tgz, cùng băm (khác thư mục, khác lần chạy)', () => {
  const a = packModule(copyModule('same-a'), { out: path.join(TMP, 'same-out-a') });
  const b = packModule(copyModule('same-b'), { out: path.join(TMP, 'same-out-b') });
  assert.deepEqual(a.errors, []); assert.deepEqual(b.errors, []);
  assert.equal(a.artifact.sha256, b.artifact.sha256);
  assert.equal(a.artifact.integrity, b.artifact.integrity);
  assert.ok(readFileSync(path.join(a.out, a.artifact.file)).equals(readFileSync(path.join(b.out, b.artifact.file))));
  assert.equal(readFileSync(path.join(a.out, SUMS), 'utf8'), readFileSync(path.join(b.out, SUMS), 'utf8'));
});

test('sửa một byte ⇒ verify từ chối (kể cả khi kẻ sửa cập nhật SHA256SUMS + integrity)', () => {
  const r = packModule(copyModule('tamper'), { out: path.join(TMP, 'tamper-out') });
  const file = path.join(r.out, r.artifact.file);
  const good = readFileSync(file);
  const bad = Buffer.from(good); bad[bad.length - 9] ^= 0x01; // một byte (CRC gzip)
  writeFileSync(file, bad);
  const v1 = verifyModule(r.out);
  assert.ok(v1.errors.some((e) => /sha256 của hello-1\.0\.0\.tgz không khớp/.test(e)), JSON.stringify(v1.errors));
  assert.ok(v1.errors.some((e) => /integrity sha512 không khớp/.test(e)), JSON.stringify(v1.errors));

  // kẻ sửa đổi một byte của module.mjs, đóng lại, cập nhật SUMS và integrity — băm mã vẫn lộ
  const files = tarEntries(gunzipSync(good)).map((e) => ({ rel: e.name.slice('package/'.length), body: Buffer.from(e.body) }));
  const m = files.find((f) => f.rel === 'module.mjs'); m.body[0] ^= 0x01;
  const forged = deterministicTgz(files);
  writeFileSync(file, forged);
  const receipt = JSON.parse(readFileSync(path.join(r.out, RECEIPT), 'utf8'));
  receipt.artifact.integrity = sha512Integrity(forged);
  const rt = JSON.stringify(receipt, null, 2) + '\n';
  writeFileSync(path.join(r.out, RECEIPT), rt);
  const sbom = readFileSync(path.join(r.out, 'sbom.cdx.json'));
  writeFileSync(path.join(r.out, SUMS), sumsText([{ file: r.artifact.file, sha256: sha256(forged) }, { file: RECEIPT, sha256: sha256(Buffer.from(rt)) }, { file: 'sbom.cdx.json', sha256: sha256(sbom) }]));
  const v2 = verifyModule(r.out);
  assert.ok(v2.errors.some((e) => /băm mã sha256:[0-9a-f]{64} khác artifact\.sha256/.test(e)), JSON.stringify(v2.errors));
  assert.notEqual(codeDigest(files), r.artifact.sha256);

  const cliR = cli(['module', 'verify', r.out]);
  assert.equal(cliR.status, 1, cliR.out + cliR.err);
  assert.equal(cliR.res.error.code, 'CLI_OPERATION_FAILED');
});

test('pack từ chối: symlink, node_modules, script cài đặt, manifest mang artifact; không ghi gì', () => {
  const link = copyModule('with-link');
  let linked = true;
  try { symlinkSync(path.join(TMP, 'app'), path.join(link, 'outside'), 'junction'); } catch { linked = false; }
  assert.ok(linked, 'phải tạo được liên kết (junction) để kiểm — không được bỏ qua');
  const r1 = packModule(link, { out: path.join(TMP, 'never-1') });
  assert.ok(r1.errors.some((e) => /outside: liên kết tượng trưng/.test(e)), JSON.stringify(r1.errors));

  const nm = copyModule('with-nm'); mkdirSync(path.join(nm, 'node_modules', 'x'), { recursive: true }); writeFileSync(path.join(nm, 'node_modules', 'x', 'i.js'), '1');
  assert.ok(packModule(nm, { out: path.join(TMP, 'never-2') }).errors.some((e) => /node_modules không được đóng/.test(e)));

  const sc = copyModule('with-script'); writeFileSync(path.join(sc, 'package.json'), JSON.stringify({ name: 'x', scripts: { postinstall: 'node evil.js' } }));
  assert.ok(packModule(sc, { out: path.join(TMP, 'never-3') }).errors.some((e) => /script cài đặt postinstall/.test(e)));

  const art = copyModule('with-artifact');
  const mj = JSON.parse(MANIFEST); mj.artifact = { file: 'hello-1.0.0.tgz', sha256: `sha256:${'0'.repeat(64)}` };
  writeFileSync(path.join(art, 'bizcity.module.json'), JSON.stringify(mj));
  assert.ok(packModule(art, { out: path.join(TMP, 'never-4') }).errors.some((e) => /có "artifact"/.test(e)));

  assert.ok(packModule(copyModule('bad-commit'), { sourceCommit: 'abc' }).errors.some((e) => /--source-commit/.test(e)));
  for (const n of [1, 2, 3, 4]) assert.equal(existsSync(path.join(TMP, `never-${n}`)), false, `never-${n} không được tạo`);
});

test('verify từ chối gói lạ: thoát đường dẫn, đường dẫn tuyệt đối, liên kết, node_modules, ngoài package/, thiếu manifest', () => {
  const dir = path.join(TMP, 'crafted'); mkdirSync(dir, { recursive: true });
  const ok = { name: 'package/bizcity.module.json', body: MANIFEST };
  const cases = [
    [[ok, { name: 'package/../evil.mjs', body: 'x' }], /thoát khỏi thư mục module/],
    [[ok, { name: 'package//etc/passwd', body: 'x' }], /đoạn đường dẫn rỗng|tuyệt đối/],
    [[ok, { name: 'package/link.mjs', type: '2', link: '/etc/passwd' }], /loại "2" \(liên kết\)/],
    [[ok, { name: 'package/hard.mjs', type: '1', link: 'package/bizcity.module.json' }], /loại "1" \(liên kết\)/],
    [[ok, { name: 'package/node_modules/x/i.js', body: 'x' }], /node_modules/],
    [[ok, { name: 'evil.mjs', body: 'x' }], /nằm ngoài package\//],
    [[{ name: 'package/module.mjs', body: 'x' }], /thiếu bizcity\.module\.json/],
    [[ok, { name: 'package/package.json', body: JSON.stringify({ scripts: { preinstall: 'x' } }) }], /script cài đặt preinstall/],
  ];
  for (const [i, [items, re]] of cases.entries()) {
    const f = path.join(dir, `case-${i}.tgz`); writeFileSync(f, rawTgz(items));
    const v = verifyModule(f);
    assert.ok(v.errors.some((e) => re.test(e)), `ca ${i}: ${re} ∉ ${JSON.stringify(v.errors)}`);
  }
  writeFileSync(path.join(dir, 'not-gzip.tgz'), 'not a gzip');
  assert.ok(verifyModule(path.join(dir, 'not-gzip.tgz')).errors.some((e) => /không giải nén được/.test(e)));
});
