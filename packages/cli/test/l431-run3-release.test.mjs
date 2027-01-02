// [2027-01-02 07:27 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-431 — G15 đọc hai biên nhận trên bản ĐÃ PHÁT HÀNH (`release` = thẻ đích): OB09-R2 (measure-quickstart
//   --release) và LF-05 run3. measure-run3 không có --release: nó luôn đóng gói cây hiện tại và thay URL CLI ⇒ biên nhận LF-05 không bao giờ mang `release`,
//   G15 mãi NOT_RUN ("measured on the source tree") dù bản phát hành chạy tốt. --release vX.Y.Z: chạy nguyên văn khối README, tải và kiểm tệp của release trước
//   các lượt, ghi `release` + `artifact`; từ chối trước mọi mạng / CSDL khi cây không cùng bản hoặc khối README khác RUN_COMMANDS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_COMMANDS, releaseGuard, commandArgv, substitutionText } from '../scripts/measure-run3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const SCRIPT = path.join(REPO, 'packages', 'cli', 'scripts', 'measure-run3.mjs');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const block = (ver) => `# Run\n\n\`\`\`bash\n${RUN_COMMANDS(ver).join('\n')}\n\`\`\`\n`;

test('releaseGuard: cùng bản + khối README = RUN_COMMANDS ⇒ qua; khác bản của cây hoặc khối khác ⇒ ném, nêu cách sửa', () => {
  assert.doesNotThrow(() => releaseGuard('v1.2.3', '1.2.3', block('1.2.3')));
  assert.throws(() => releaseGuard('v1.2.4', '1.2.3', block('1.2.4')), /tree is at 1\.2\.3.*checkout of v1\.2\.4/s);
  assert.throws(() => releaseGuard('v1.2.3', '1.2.3', block('1.2.2')), /README "Run Open Backend" block.*not RUN_COMMANDS/s);
  assert.throws(() => releaseGuard('v1.2.3', '1.2.3', '# no block\n'), /README "Run Open Backend" block/);
  assert.throws(() => releaseGuard('1.2.3', '1.2.3', block('1.2.3')), /vX\.Y\.Z/);
});

test('commandArgv: --release ⇒ lệnh nguyên văn (URL của release, không --core-from); có thư mục gói ⇒ thay URL như trước', () => {
  const init = { step: 'init', argv: RUN_COMMANDS('1.2.3')[0].split(' && ')[0].split(' ') };
  assert.deepEqual(commandArgv(init, null, '1.2.3'), init.argv);
  const packed = commandArgv(init, '/rel', '1.2.3');
  assert.ok(packed.includes(path.join('/rel', 'bizcity-cli-1.2.3.tgz')) && packed.at(-2) === '--core-from' && packed.at(-1) === '/rel', packed.join(' '));
  const install = { step: 'install', argv: ['npm', 'install'] };
  assert.deepEqual(commandArgv(install, null, '1.2.3'), ['npm', 'install']);
});

test('substitutionText: bản phát hành ⇒ chỉ một thay thế (npm start chạy lệnh của script start); không nói "tarball packed"', () => {
  const t = substitutionText(false, 'v1.2.3');
  assert.match(t, /published GitHub Release v1\.2\.3/);
  assert.doesNotMatch(t, /packed|--core-from/);
});

test('measure-run3 --release trên cây khác bản ⇒ thoát ≠ 0 trước mọi mạng / CSDL, nêu lý do', () => {
  const other = `v${VER.split('.').map((x, i) => (i === 2 ? Number(x) + 1 : x)).join('.')}`;
  const r = spawnSync(process.execPath, [SCRIPT, '--release', other, '--observed', 'test', '--admin-url', 'postgres://nobody@127.0.0.1:1/none'], { encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(r.status, 0);
  assert.match(`${r.stdout}${r.stderr}`, new RegExp(`tree is at ${VER.replace(/\./g, '\\.')}`));
});

// [2027-01-02 07:29 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-431 — run3 đếm một lượt khởi động khi có dòng "READY <bất kỳ>" và health/ready 200: DEGRADED (kiểm `warn`) vẫn 200,
//   nên lượt DEGRADED được tính là đạt. measure-quickstart đã chặt từ QS-EXPORTED-OWNER; run3 dùng cùng phán quyết (startVerdict), không có ngoại lệ trước v0.9.19.
test('startProblem: chỉ "READY READY" và health/ready state READY mới tính; DEGRADED (200) ⇒ nêu lý do', async () => {
  const { startProblem } = await import('../scripts/measure-run3.mjs');
  const ok = { state: 'READY', checks: { db: 'pass', role: 'pass' } };
  assert.equal(startProblem('READY', ok), null);
  assert.match(startProblem('DEGRADED', ok), /READY DEGRADED/);
  assert.match(startProblem('READY', { state: 'DEGRADED', checks: { db: 'pass', role: 'warn: login role can create roles' } }), /state DEGRADED.*role: warn/);
});
