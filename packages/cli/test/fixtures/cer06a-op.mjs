// [2026-12-29 02:52 AM Johnny Chu - Chu Hoàng Anh] CER-06A — một thao tác vòng đời trong MỘT tiến trình, như lệnh `bizcity module install` / một lần khởi động app:
//   lõi nạp module.mjs bằng import() ⇒ trong cùng tiến trình, thư mục đã thay vẫn trả mã cũ từ bộ đệm ESM. DATABASE_URL + DB_SET_ROLE do test đặt.
//   argv[2] = JSON { op: 'install' | 'add' | 'uninstall', appDir, target?, key?, tenantId?, actor?, input?, idem? }. In JSON { ok, data | error }.
import { installArtifact } from '../../src/module-install-artifact.mjs';

const arg = JSON.parse(process.argv[2]);
const L = await import('@bizcity/platform/core/module-lifecycle');
const A = await import('@bizcity/module-sdk/artifacts');
const H2 = await import('../../../../examples/h2-reference-host/host.mjs');
const { db } = await import('@bizcity/platform/db/client');
let out;
try {
  let data;
  if (arg.op === 'install') {
    data = await installArtifact({ appDir: arg.appDir, target: arg.target, by: 'cer-06a', policy: 'production' },
      { artifacts: A, hashDir: A.hashModuleDir, host: H2.startH2(), appModules: async () => ({ modules: [] }),
        install: (mods, o) => L.installModules(mods, { ...o, connectionString: process.env.DATABASE_URL }) });
  } else {
    const { loaded } = await A.loadModuleArtifacts({ appDir: arg.appDir });
    if (arg.op === 'uninstall') data = await L.uninstallModules(loaded, [arg.key], { by: 'cer-06a' });
    else {
      const { runAction } = await import('@bizcity/platform/core/actions');
      const act = loaded.find((m) => m.manifest.key === arg.key).actions[0];
      const auth = { tenantId: arg.tenantId, actor: `user:${arg.actor}`, actorName: `Người ${arg.actor}`, kind: 'user', role: null, permissions: new Set(['documents:write']) };
      data = (await runAction(act, arg.input, { auth, requestId: `req-${arg.idem}`, idempotencyKey: `cer06a-${arg.idem}` })).data;
    }
  }
  out = { ok: true, data };
} catch (e) {
  out = { ok: false, error: { code: e.code ?? e.name, message: e.message } };
}
await db.destroy().catch(() => {});
process.stdout.write(JSON.stringify(out));
process.exitCode = out.ok ? 0 : 1; // không process.exit(): thoát ngay sau khi đóng pool từng làm node trên Windows huỷ tiến trình (0xC0000409)
