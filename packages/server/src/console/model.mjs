// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — pure model of the console (no React, no network): route ⇄ hash, the four states (o7),
//   locked buttons with a reason, rows of o2 / o4 / o5 / o6, console words (en default, vi). Tested in node (packages/server/test/ob08-console.test.mjs).

/** Console words. English is the default (Q1); Vietnamese through the same keys. */
export const MSG = {
  en: {
    title: 'Open Backend console', tenant: 'tenant {t}', signOut: 'Sign out', lang: 'Tiếng Việt',
    'nav.data': 'Data', 'nav.access': 'Access', 'nav.instance': 'Instance',
    'nav.collections': 'Collections', 'nav.modules': 'Modules', 'nav.users': 'Users', 'nav.roles': 'Roles', 'nav.rules': 'Rules', 'nav.settings': 'Settings', 'nav.api': 'API (OpenAPI)',
    'col.title': 'Collections', 'col.find': 'Find a collection',
    'col.hint': 'Every collection a module declares with defineEntity and you may read. Source: GET /api/v1/meta/entities (filtered by your read permission; collections of a switched-off module are not listed).',
    'col.h.collection': 'Collection', 'col.h.module': 'Module', 'col.h.fields': 'Fields', 'col.h.lifecycle': 'Lifecycle', 'col.h.perm': 'Read / write permission', 'col.h.http': 'HTTP', 'col.h.open': 'Open', 'col.h.rows': 'Rows',
    // [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 row count from the list route (count=estimate, OB-L2 G2) and o5 one column per role (core.roles.effective)
    'col.rows.est': 'about {n} (planner estimate)', 'col.rows.capped': 'at least {n}', 'col.rows.none': 'no count from this list',
    'col.empty': 'No collection you may read', 'col.emptyHint': 'Add a defineEntity to a module, or ask for a read permission.',
    records: 'Records', schema: 'Schema', rules: 'Rules',
    'rec.noScreen': 'No screen for this collection.', 'rec.noScreenHow': 'Add defineScreen({ entity, views: [\'list\', \'form\', \'detail\'] }) to its module.',
    'sch.fields': 'Fields', 'sch.actions': 'Actions and routes', 'sch.h.field': 'Field', 'sch.h.kind': 'Kind', 'sch.h.req': 'Required', 'sch.h.limit': 'Limit', 'sch.h.search': 'Search',
    'sch.h.list': 'In list', 'sch.h.flags': 'Flags', 'sch.h.verb': 'Verb', 'sch.h.action': 'Action', 'sch.h.http': 'HTTP', 'sch.ext': 'Fields added by app {app}',
    'sch.readOnly': 'Schema is code: change the defineEntity and add a migration (bizcity migrate draft), then deploy. It is not edited here.',
    'sch.routesFrom': 'Routes come from /api/v1/openapi.json (only what you may call).', 'sch.notCallable': 'not callable by you',
    'rul.who': 'Who may do what', 'rul.h.action': 'Action', 'rul.h.needs': 'Needs', 'rul.h.you': 'You',
    'rul.isolation': 'Tenant isolation is always on: every row belongs to one tenant and the database refuses rows of another tenant.',
    'rul.roles': 'A column per role needs GET /api/v1/roles/effective (users:write). Not available to you here, so only the permission codes are shown.',
    'rul.rolesFrom': 'One column per role: GET /api/v1/roles/effective (permissions after implications and Deny rules). Read only; roles are changed elsewhere.', 'rul.denied': 'denied by {by}',
    'mod.title': 'Modules', 'mod.hint': 'Modules this instance runs (GET /api/v1/modules). Installing a module is a deployment step (bizcity module install, then ops install), not done from the browser.',
    'mod.h.module': 'Module', 'mod.h.source': 'Source', 'mod.h.code': 'Code version', 'mod.h.installed': 'Installed', 'mod.h.state': 'State', 'mod.h.tenant': 'For this tenant',
    'mod.pending': 'pending', 'mod.pendingHint': 'Static or packed, lock hash and load errors need a field core.module.list does not return yet (G1).',
    'mod.on': 'on', 'mod.off': 'off', 'mod.required': 'required', 'mod.disable': 'Disable…', 'mod.enable': 'Enable…', 'mod.reason': 'Reason (written to the audit log)',
    'mod.sheetDisable': 'Disable {m} for this tenant', 'mod.sheetEnable': 'Enable {m} for this tenant', 'mod.reasonShort': 'Write at least 3 characters.',
    'mod.healthy': 'healthy', 'mod.unhealthy': 'unhealthy',
    'lock.perm': 'Needs {p}.', 'lock.permHow': 'Ask an owner for this permission.', 'lock.required': 'Required module.', 'lock.requiredHow': 'Other modules need it: {by}.',
    'st.denied': 'You do not have permission to see this', 'st.deniedHint': 'Needs {p}. Ask an owner of the tenant.',
    'st.session': 'Session ended', 'st.sessionHint': 'You were signed out (password changed, account locked or session expired). Sign in again.',
    'st.retry': 'Retry', 'st.signIn': 'Sign in again',
    'na.title': 'Not on this instance', 'na.hint': 'This screen needs the {a} actions, which this server does not mount.',
    'api.title': 'API (OpenAPI)', 'api.hint': 'Every action you may call, read from /api/v1/openapi.json with your session.',
    // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — words of the rules editor (r1…r5)
    'rr.src': 'declared with access (OB03-R2)', 'rr.iso': 'Tenant isolation', 'rr.isoOn': 'always on', 'rr.edit': 'Edit rules…', 'rr.editing': 'Editing',
    'rr.legend': '✓ granted · — not granted (deny by default) · ✗ removed by a deny rule. Source: GET /api/v1/roles/matrix.',
    'rr.op.delete': 'delete = archive', 'rr.na': 'not generated',
    'rr.place': 'Where each role holds', 'rr.placeHint': 'A person given a role at one branch lists and opens only rows of that branch; given it for the whole tenant, all rows. Assignments are edited on Users, not here.',
    'rr.cond': 'Conditions on a rule', 'rr.condBadge': 'read only', 'rr.condHint': '"Only rows I created" and "documents of the last N days" are understood by the server, in lists and on each row. Stored conditions wait for a later release; they are not edited here.',
    'rr.noAccess': 'No rules to edit here', 'rr.noAccessHint': 'This collection is declared with read / write permissions, not per operation. Its rule is {r} / {w}; edit them on Roles.',
    'rr.noCustom': 'No custom roles yet', 'rr.noCustomHint': 'Only system roles exist; they are defined in code and locked. Create a role on Roles, then give it permissions here.',
    'rr.readOnly': 'Read only for you', 'rr.pick': 'Role to change', 'rr.unsaved': '{n} changes not saved',
    'rr.lockNote': 'System roles are defined in code and locked here. A click only marks a cell; nothing is saved until you confirm.',
    'rr.sheet': 'Change {r}', 'rr.stepChoose': '① Choose', 'rr.stepConfirm': '② Confirm', 'rr.grant': 'Grant {p}', 'rr.revoke': 'Remove grant {p}',
    'rr.reason': 'Why * (3–500 characters, kept in the role history)', 'rr.reasonShort': 'Write why, 3 to 500 characters.', 'rr.nothing': 'Mark at least one cell.',
    'rr.via': 'Saved through core.roles.update (PATCH /api/v1/roles/{r}, version {v}). Needs users:write. No other write path.',
    'rr.review': 'Review {n} changes →', 'rr.confirm': 'Confirm changes to {r}', 'rr.before': 'Before', 'rr.after': 'After',
    'rr.people': '{n} people hold this role. After saving, the change applies from each person\'s next request.', 'rr.archive': 'Archive is not a hard delete; archived rows can be restored.',
    'rr.back': '← Back', 'rr.save': 'Save {n} changes',
    'rr.password': 'Your password', 'rr.passwordHint': 'This change opens a high-risk permission. Re-enter your password (valid 10 minutes), then save again.', 'rr.wrongPw': 'Wrong password. Try again.',
    'rr.saved': 'Saved: {r} is now version {v}.', 'rr.stale': 'Someone else changed this role', 'rr.staleHint': 'Nothing was saved. Reload the role, check their change, and mark yours again.', 'rr.reload': 'Reload role',
    'rr.forbidden': 'Not allowed', 'rr.forbiddenHint': 'The server refused: your role lacks this permission, or a rule exceeds what you may grant.',
    'rr.lock.na': 'This operation is not generated for the collection.', 'rr.lock.system': 'System role, defined in code: not editable here.',
    'rr.lock.deny': 'Removed by deny rule {by}: deny rules are edited on Roles.', 'rr.lock.base': 'Comes from the base role: change it on Roles.',
    'rr.lock.implied': 'Granted through another permission, not a rule of its own.', 'rr.lock.restriction': 'Restriction role: only deny rules.',
    yes: 'yes', no: 'no', cancel: 'Cancel',
  },
  vi: {
    title: 'Bảng điều khiển Open Backend', tenant: 'đơn vị {t}', signOut: 'Đăng xuất', lang: 'English',
    'nav.data': 'Dữ liệu', 'nav.access': 'Truy cập', 'nav.instance': 'Bản cài',
    'nav.collections': 'Bộ sưu tập', 'nav.modules': 'Phân hệ', 'nav.users': 'Người dùng', 'nav.roles': 'Vai', 'nav.rules': 'Luật', 'nav.settings': 'Cài đặt', 'nav.api': 'API (OpenAPI)',
    'col.title': 'Bộ sưu tập', 'col.find': 'Tìm bộ sưu tập',
    'col.hint': 'Mọi bộ sưu tập module khai bằng defineEntity mà bạn được đọc. Nguồn: GET /api/v1/meta/entities (lọc theo quyền đọc; module đã tắt không hiện).',
    'col.h.collection': 'Bộ sưu tập', 'col.h.module': 'Module', 'col.h.fields': 'Trường', 'col.h.lifecycle': 'Vòng đời', 'col.h.perm': 'Quyền đọc / ghi', 'col.h.http': 'HTTP', 'col.h.open': 'Mở', 'col.h.rows': 'Số dòng',
    'col.rows.est': 'khoảng {n} (ước lượng của CSDL)', 'col.rows.capped': 'ít nhất {n}', 'col.rows.none': 'list này không trả số dòng',
    'col.empty': 'Không có bộ sưu tập bạn được đọc', 'col.emptyHint': 'Thêm defineEntity vào một module, hoặc xin quyền đọc.',
    records: 'Bản ghi', schema: 'Lược đồ', rules: 'Luật',
    'rec.noScreen': 'Bộ sưu tập này chưa có màn.', 'rec.noScreenHow': 'Thêm defineScreen({ entity, views: [\'list\', \'form\', \'detail\'] }) vào module của nó.',
    'sch.fields': 'Trường', 'sch.actions': 'Action và route', 'sch.h.field': 'Trường', 'sch.h.kind': 'Kiểu', 'sch.h.req': 'Bắt buộc', 'sch.h.limit': 'Giới hạn', 'sch.h.search': 'Tìm',
    'sch.h.list': 'Trong danh sách', 'sch.h.flags': 'Cờ', 'sch.h.verb': 'Động từ', 'sch.h.action': 'Action', 'sch.h.http': 'HTTP', 'sch.ext': 'Trường app {app} thêm',
    'sch.readOnly': 'Lược đồ là mã: sửa defineEntity và thêm migration (bizcity migrate draft), rồi triển khai. Không sửa ở đây.',
    'sch.routesFrom': 'Route lấy từ /api/v1/openapi.json (chỉ những gì bạn được gọi).', 'sch.notCallable': 'bạn không gọi được',
    'rul.who': 'Ai được làm gì', 'rul.h.action': 'Action', 'rul.h.needs': 'Cần quyền', 'rul.h.you': 'Bạn',
    'rul.isolation': 'Cách ly đơn vị luôn bật: mỗi dòng thuộc một đơn vị và CSDL từ chối dòng của đơn vị khác.',
    'rul.roles': 'Cột theo từng vai cần GET /api/v1/roles/effective (users:write). Bạn không dùng được ở đây nên chỉ hiện mã quyền.',
    'rul.rolesFrom': 'Mỗi vai một cột: GET /api/v1/roles/effective (quyền sau khi kéo theo và trừ luật Cấm). Chỉ đọc; đổi vai ở chỗ khác.', 'rul.denied': 'bị chặn bởi {by}',
    'mod.title': 'Phân hệ', 'mod.hint': 'Phân hệ bản cài này chạy (GET /api/v1/modules). Cài module là bước triển khai (bizcity module install, rồi ops install), không làm từ trình duyệt.',
    'mod.h.module': 'Phân hệ', 'mod.h.source': 'Nguồn', 'mod.h.code': 'Bản mã', 'mod.h.installed': 'Đã cài', 'mod.h.state': 'Trạng thái', 'mod.h.tenant': 'Ở đơn vị này',
    'mod.pending': 'chờ', 'mod.pendingHint': 'Tĩnh hay đóng gói, băm lock và lỗi nạp cần trường core.module.list chưa trả (G1).',
    'mod.on': 'bật', 'mod.off': 'tắt', 'mod.required': 'bắt buộc', 'mod.disable': 'Tắt…', 'mod.enable': 'Bật…', 'mod.reason': 'Lý do (ghi vào nhật ký)',
    'mod.sheetDisable': 'Tắt {m} ở đơn vị này', 'mod.sheetEnable': 'Bật {m} ở đơn vị này', 'mod.reasonShort': 'Viết ít nhất 3 ký tự.',
    'mod.healthy': 'khoẻ', 'mod.unhealthy': 'không khoẻ',
    'lock.perm': 'Cần quyền {p}.', 'lock.permHow': 'Xin chủ đơn vị cấp quyền này.', 'lock.required': 'Phân hệ bắt buộc.', 'lock.requiredHow': 'Phân hệ khác cần nó: {by}.',
    'st.denied': 'Bạn không có quyền xem mục này', 'st.deniedHint': 'Cần quyền {p}. Hỏi chủ đơn vị.',
    'st.session': 'Phiên đã hết', 'st.sessionHint': 'Bạn đã bị đăng xuất (đổi mật khẩu, khoá tài khoản hoặc phiên hết hạn). Đăng nhập lại.',
    'st.retry': 'Thử lại', 'st.signIn': 'Đăng nhập lại',
    'na.title': 'Bản cài này không có', 'na.hint': 'Màn này cần các action {a}, máy chủ này không gắn.',
    'api.title': 'API (OpenAPI)', 'api.hint': 'Mọi action bạn được gọi, đọc từ /api/v1/openapi.json bằng phiên của bạn.',
    // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — words of the rules editor (r1…r5)
    'rr.src': 'khai theo thao tác (OB03-R2)', 'rr.iso': 'Cách ly đơn vị', 'rr.isoOn': 'luôn bật', 'rr.edit': 'Sửa luật…', 'rr.editing': 'Đang sửa',
    'rr.legend': '✓ được cấp · — không cấp (đóng mặc định) · ✗ bị luật Cấm gỡ. Nguồn: GET /api/v1/roles/matrix.',
    'rr.op.delete': 'delete = lưu trữ', 'rr.na': 'không sinh',
    'rr.place': 'Vai giữ ở đâu', 'rr.placeHint': 'Người được gán vai ở một chi nhánh chỉ thấy và mở dòng của chi nhánh đó; gán cho cả đơn vị thì thấy hết. Lần gán sửa ở màn Người dùng, không ở đây.',
    'rr.cond': 'Điều kiện của luật', 'rr.condBadge': 'chỉ đọc', 'rr.condHint': '"Chỉ dòng tôi lập" và "chứng từ N ngày gần đây" máy chủ hiểu, ở danh sách và từng dòng. Lưu điều kiện chờ bản sau; không sửa ở đây.',
    'rr.noAccess': 'Không có luật để sửa ở đây', 'rr.noAccessHint': 'Bộ sưu tập này khai quyền đọc / ghi, không theo thao tác. Luật của nó là {r} / {w}; sửa ở màn Vai.',
    'rr.noCustom': 'Chưa có vai riêng', 'rr.noCustomHint': 'Chỉ có vai hệ thống; chúng định nghĩa trong mã và bị khoá. Tạo vai ở màn Vai rồi cấp quyền ở đây.',
    'rr.readOnly': 'Bạn chỉ xem', 'rr.pick': 'Vai cần sửa', 'rr.unsaved': '{n} thay đổi chưa lưu',
    'rr.lockNote': 'Vai hệ thống định nghĩa trong mã, khoá ở đây. Bấm ô chỉ đánh dấu; chưa lưu gì cho tới khi xác nhận.',
    'rr.sheet': 'Sửa {r}', 'rr.stepChoose': '① Chọn', 'rr.stepConfirm': '② Xác nhận', 'rr.grant': 'Cấp {p}', 'rr.revoke': 'Gỡ cấp {p}',
    'rr.reason': 'Lý do * (3–500 ký tự, ghi vào lịch sử vai)', 'rr.reasonShort': 'Viết lý do, 3 đến 500 ký tự.', 'rr.nothing': 'Đánh dấu ít nhất một ô.',
    'rr.via': 'Lưu qua core.roles.update (PATCH /api/v1/roles/{r}, phiên bản {v}). Cần users:write. Không có đường ghi khác.',
    'rr.review': 'Xem lại {n} thay đổi →', 'rr.confirm': 'Xác nhận thay đổi của {r}', 'rr.before': 'Trước', 'rr.after': 'Sau',
    'rr.people': '{n} người giữ vai này. Lưu xong, thay đổi có hiệu lực từ yêu cầu kế tiếp của mỗi người.', 'rr.archive': 'Lưu trữ không phải xoá cứng; dòng đã lưu trữ khôi phục được.',
    'rr.back': '← Quay lại', 'rr.save': 'Lưu {n} thay đổi',
    'rr.password': 'Mật khẩu của bạn', 'rr.passwordHint': 'Thay đổi này mở quyền rủi ro cao. Nhập lại mật khẩu (hiệu lực 10 phút) rồi lưu lại.', 'rr.wrongPw': 'Sai mật khẩu. Thử lại.',
    'rr.saved': 'Đã lưu: {r} giờ là phiên bản {v}.', 'rr.stale': 'Người khác vừa sửa vai này', 'rr.staleHint': 'Chưa lưu gì. Tải lại vai, xem thay đổi của họ rồi đánh dấu lại.', 'rr.reload': 'Tải lại vai',
    'rr.forbidden': 'Không được phép', 'rr.forbiddenHint': 'Máy chủ từ chối: vai của bạn thiếu quyền này, hoặc luật vượt quá phần bạn được cấp.',
    'rr.lock.na': 'Bộ sưu tập không sinh thao tác này.', 'rr.lock.system': 'Vai hệ thống, định nghĩa trong mã: không sửa ở đây.',
    'rr.lock.deny': 'Bị luật Cấm {by} gỡ: luật Cấm sửa ở màn Vai.', 'rr.lock.base': 'Đến từ vai gốc: sửa ở màn Vai.',
    'rr.lock.implied': 'Có nhờ quyền khác kéo theo, không phải luật riêng.', 'rr.lock.restriction': 'Vai hạn chế: chỉ nhận luật Cấm.',
    yes: 'có', no: 'không', cancel: 'Huỷ',
  },
};

/** Translate `key` with `{name}` parameters; unknown locale ⇒ English, unknown key ⇒ the key. */
export function tr(locale, key, params = {}) {
  const s = (MSG[locale] ?? MSG.en)[key] ?? MSG.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, n) => (params[n] === undefined ? `{${n}}` : String(params[n])));
}

const PAGES = new Set(['collections', 'modules', 'users', 'roles', 'rules', 'settings', 'api']);
const TABS = new Set(['records', 'schema', 'rules']);
const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_.-]*$/;

/**
 * Hash ⇒ route. `#/collections?q=x` · `#/c/<entity>/<records|schema|rules>[/new|/<id>[/edit]]` · `#/modules` · … Anything else ⇒ collections.
 * The URL is the only source of where the user is: F5 or a copied link lands on the same screen.
 */
export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#\/?/, '');
  const [pathPart, query = ''] = raw.split('?');
  const q = new URLSearchParams(query).get('q') ?? '';
  const parts = pathPart.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts[0] === 'c' && KEY.test(parts[1] ?? '') && TABS.has(parts[2] ?? 'records')) {
    const tab = parts[2] ?? 'records';
    const r = { page: 'collection', entity: parts[1], tab };
    if (tab === 'records') {
      if (parts[3] === 'new') return { ...r, view: 'form', q };
      if (parts[3] && parts[4] === 'edit') return { ...r, view: 'form', id: parts[3], q };
      if (parts[3]) return { ...r, view: 'detail', id: parts[3], q };
      return { ...r, view: 'list', q };
    }
    return r;
  }
  if (PAGES.has(parts[0])) return { page: parts[0], q };
  return { page: 'collections', q };
}

/** Route ⇒ hash (inverse of parseRoute). */
export function routeHash(r) {
  const qs = r.q ? `?q=${encodeURIComponent(r.q)}` : '';
  if (r.page !== 'collection') return `#/${r.page}${qs}`;
  const base = `#/c/${encodeURIComponent(r.entity)}/${r.tab ?? 'records'}`;
  if ((r.tab ?? 'records') !== 'records') return base;
  if (r.view === 'form') return `${base}/${r.id ? `${encodeURIComponent(r.id)}/edit` : 'new'}${qs}`;
  if (r.view === 'detail' && r.id) return `${base}/${encodeURIComponent(r.id)}${qs}`;
  return `${base}${qs}`;
}

/**
 * The four states of a block (o7) from one load: `loading` · `error` · `denied` (403) · `session` (401) · `empty` · `ready`.
 * `load` = { status: 'loading' | 'done' | 'failed', data?, error? }.
 */
export function viewState(load, isEmpty = (d) => Array.isArray(d) && d.length === 0) {
  if (!load || load.status === 'loading') return 'loading';
  if (load.status === 'failed') {
    const s = load.error?.status;
    if (s === 401 || load.error?.code === 'UNAUTHORIZED') return 'session';
    if (s === 403 || load.error?.code === 'FORBIDDEN') return 'denied';
    // [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the OpenAPI document lists only what the caller may call: an action missing from it (client-side NOT_FOUND, status 0) is not callable by this user
    if (s === 0 && load.error?.code === 'NOT_FOUND') return 'denied';
    return 'error';
  }
  return isEmpty(load.data) ? 'empty' : 'ready';
}

/** Does the caller hold `perm`? `public` always; `*` or `<area>:*` grant every action of the area. */
export function can(perms, perm) {
  if (!perm || perm === 'public') return true;
  const set = new Set(perms ?? []);
  return set.has(perm) || set.has('*') || set.has(`${perm.split(':')[0]}:*`);
}

/** null when the button is usable, else `{ why, how }` for a locked button (R-UX-8). */
export function lockReason(locale, perms, perm) {
  return can(perms, perm) ? null : { why: tr(locale, 'lock.perm', { p: perm }), how: tr(locale, 'lock.permHow') };
}

/** Rows of o2 (Collections) from `core.meta.entities`, the screens list and the route table. Filter by `q` (label or key). */
export function collectionRows(entities, screens, routes, q = '') {
  const withScreen = new Set((screens ?? []).map((s) => s.entity ?? s.key));
  const needle = q.trim().toLowerCase();
  return (entities ?? []).filter((e) => !needle || `${e.label} ${e.key}`.toLowerCase().includes(needle)).map((e) => {
    const list = e.actions?.list ? routes?.[e.actions.list] : undefined;
    return {
      key: e.key, label: e.label, module: e.key.split('.')[0], fields: (e.fields ?? []).map((f) => f.name), lifecycle: e.lifecycle ?? '—',
      read: e.permissions?.read ?? '—', write: e.permissions?.write ?? '—', http: list ? `${list.method} ${list.path}` : null, screen: withScreen.has(e.key),
    };
  });
}

/** Rows of o4 (Schema): fields, then each generated action with its route (or null: not callable by you). */
export function schemaRows(entity, routes) {
  const fields = (entity?.fields ?? []).map((f) => ({
    name: f.name, label: f.label, kind: f.kind, required: !!f.required, limit: f.max ?? null, search: !!f.search, list: f.list !== false,
    flags: [f.unique && 'unique', f.sensitive && 'sensitive', f.values && `values: ${f.values.join(', ')}`].filter(Boolean),
  }));
  const actions = Object.entries(entity?.actions ?? {}).map(([verb, id]) => ({ verb, id, route: routes?.[id] ? `${routes[id].method} ${routes[id].path}` : null }));
  return { fields, actions, extensions: entity?.extensions ?? [] };
}

const READ_VERBS = new Set(['get', 'list', 'export']);
/** Rows of o5 (Rules): each generated action, the permission it needs, and whether the signed-in user holds it. */
export function ruleRows(entity, perms) {
  return Object.entries(entity?.actions ?? {}).map(([verb, id]) => {
    const needs = READ_VERBS.has(verb) ? entity.permissions?.read : entity.permissions?.write;
    return { verb, id, needs: needs ?? '—', you: can(perms, needs) };
  });
}

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 count cell from a list page's meta (OB-L2 G2): exact · "about" (planner estimate) · "at least" (capped)
// [2026-12-29 04:00 AM Johnny Chu - Chu Hoàng Anh] OB-L4 I18N-F1 — the number is written by the caller's shared formatter (web-shell `num`), never toLocaleString here (R-STD-I18N-10)
/** Text of the o2 row-count cell from `meta` of a list page read with `count=estimate`; `null` meta (no list route, or read failed) ⇒ '—'. `fmt` writes the number in the UI language. */
export function countCell(locale, meta, fmt) {
  if (!meta || typeof meta.total !== 'number') return { text: '—', title: tr(locale, 'col.rows.none'), kind: 'none' };
  const n = fmt(meta.total);
  if (meta.totalCapped) return { text: `≥ ${n}`, title: tr(locale, 'col.rows.capped', { n }), kind: 'capped' };
  if (meta.totalExact === false) return { text: `~${n}`, title: tr(locale, 'col.rows.est', { n }), kind: 'estimate' };
  return { text: n, title: n, kind: 'exact' };
}

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o5 one column per role from core.roles.effective: granted (✓), denied by a Deny rule (✗ + rule), not held (✗)
/** Columns of o5 from `core.roles.effective` (active roles only) and, per rule row, each role's answer for the permission the row needs. */
export function roleColumns(entity, roles) {
  const cols = (roles ?? []).filter((r) => r.isActive !== false).map((r) => ({ key: r.key, label: r.label, admin: !!r.admin }));
  const rows = Object.entries(entity?.actions ?? {}).map(([verb, id]) => {
    const needs = READ_VERBS.has(verb) ? entity.permissions?.read : entity.permissions?.write;
    const by = {};
    for (const r of (roles ?? []).filter((x) => x.isActive !== false)) {
      const denied = (r.denied ?? []).find((d) => d.key === needs);
      by[r.key] = !needs ? { cell: 'na' } : denied ? { cell: 'denied', deniedBy: denied.deniedBy } : (r.permissions ?? []).some((p) => p.key === needs) ? { cell: 'yes' } : { cell: 'no' };
    }
    return { verb, id, needs: needs ?? '—', by };
  });
  return { cols, rows };
}

/** Rows of o6 (Modules) from `core.module.list`; Source / State stay pending until the API returns them (G1). Lock reasons for the toggle. */
export function moduleRows(locale, modules, perms) {
  return (modules ?? []).map((m) => {
    const lock = m.required ? { why: tr(locale, 'lock.required'), how: tr(locale, 'lock.requiredHow', { by: (m.requiredBy ?? []).join(', ') || '—' }) } : lockReason(locale, perms, 'settings:write');
    return {
      key: m.key, label: m.label, version: m.version, installed: m.installed ?? '—', registry: m.registryStatus ?? '—', enabled: !!m.enabled, required: !!m.required,
      health: m.health ? (m.health.ok ? 'ok' : 'bad') : null, healthDetail: m.health?.detail ?? null, source: null, lock,
    };
  });
}

/** Route table from an OpenAPI document of the core (`x-bizcity-action` on each operation). */
export function apiRows(routes) {
  return Object.entries(routes ?? {}).map(([id, r]) => ({ id, method: r.method, path: r.path })).sort((a, b) => a.id.localeCompare(b.id));
}

// ---- OB03-R3 rules editor (docs/ui/CONSOLE-RULES.md, frames r1…r5) ------------------------------------------------------------------------
// [2026-12-29 11:04 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — pure model of the rules editor: operations × roles from core.meta.entities `access` (G4) and
//   core.roles.matrix; which cell may be marked and why not; one role per save (Q3); the core.roles.update input; outcomes; step-up then retry (R-USER-29, L-270).

/** The five operations of a collection, in the order of the mockup. */
export const OPERATIONS = ['list', 'view', 'create', 'update', 'delete'];

/** Rows of r1: one per operation with the permission it needs (`null` = the operation is not generated). `null` when the collection has no per-operation `access`. */
export function accessRows(entity) {
  const a = entity?.access;
  if (!a) return null;
  return OPERATIONS.map((op) => ({ op, needs: a[op] ?? null }));
}

/** Role columns of r1 from `core.roles.matrix`: active roles; system roles are locked (defined in code). */
export function ruleCols(matrix) {
  return (matrix?.roles ?? []).filter((r) => r.isActive !== false).map((r) => ({
    key: r.key, label: r.label, system: r.type === 'system', admin: !!r.admin, kind: r.kind ?? null, version: r.version ?? null, holders: r.holders ?? 0,
  }));
}

/** One cell: `yes` granted · `no` not granted (deny by default) · `denied` removed by a deny rule · `na` operation not generated. */
export function ruleCell(matrix, needs, roleKey) {
  if (!needs) return { cell: 'na' };
  const c = (matrix?.permissions ?? []).find((p) => p.key === needs)?.cells?.[roleKey];
  if (!c) return { cell: 'no', from: null };
  if (c.deniedBy) return { cell: 'denied', deniedBy: c.deniedBy, from: c.from };
  return c.granted ? { cell: 'yes', from: c.from } : { cell: 'no', from: null };
}

/**
 * Why a cell of `col` for permission `needs` may not be marked, or `null` when it may.
 * `rules` = active rules of the role (core.roles.get), `perms` = the editor's own permissions (an allow rule needs the editor to hold it, server side too).
 */
export function cellLock(locale, { col, needs, cell, rules, perms }) {
  if (!needs || cell.cell === 'na') return { why: tr(locale, 'rr.lock.na') };
  if (col.system) return { why: tr(locale, 'rr.lock.system') };
  if (cell.cell === 'denied') return { why: tr(locale, 'rr.lock.deny', { by: cell.deniedBy }) };
  if (cell.cell === 'yes') {
    if (cell.from === 'base') return { why: tr(locale, 'rr.lock.base') };
    if (!(rules ?? []).some((r) => r.effect === 'allow' && r.permission === needs)) return { why: tr(locale, 'rr.lock.implied') };
    return null;
  }
  if (col.kind === 'restriction') return { why: tr(locale, 'rr.lock.restriction') };
  if (!can(perms, needs)) return { why: tr(locale, 'lock.perm', { p: needs }) };
  return null;
}

/** Toggle a mark: `marks` is `{ [permission]: 'add' | 'remove' }`; a cell already granted is marked `remove`, one not granted `add`; a second click clears it. */
export function toggleMark(marks, needs, cell) {
  const next = { ...marks };
  if (next[needs]) delete next[needs];
  else next[needs] = cell.cell === 'yes' ? 'remove' : 'add';
  return next;
}

/**
 * The core.roles.update input for one role (Q3) and the changes to show in the confirm step (r3).
 * `role` = core.roles.get of the role (version + active rules). Reason 3–500 characters (also the reason of each removed rule).
 * Returns `{ error }` when there is nothing to save or the reason is too short.
 */
export function planChange(locale, entity, role, marks, reason) {
  const perms = Object.keys(marks ?? {});
  if (!perms.length) return { error: tr(locale, 'rr.nothing') };
  const why = String(reason ?? '').trim();
  if (why.length < 3 || why.length > 500) return { error: tr(locale, 'rr.reasonShort') };
  const rows = accessRows(entity) ?? [];
  const opsOf = (p) => rows.filter((r) => r.needs === p).map((r) => r.op);
  const addRules = []; const removeRules = []; const changes = [];
  for (const p of perms.sort()) {
    if (marks[p] === 'add') addRules.push({ permission: p, effect: 'allow' });
    else {
      const rule = (role?.rules ?? []).find((r) => r.effect === 'allow' && r.permission === p);
      if (!rule) return { error: tr(locale, 'rr.lock.implied') };
      removeRules.push({ ruleId: String(rule.id), reason: why });
    }
    changes.push({ permission: p, change: marks[p], ops: opsOf(p) });
  }
  return {
    input: { key: role.key, version: role.version, ...(addRules.length ? { addRules } : {}), ...(removeRules.length ? { removeRules } : {}), reason: why },
    changes,
  };
}

/** What a failed save means for the screen: `stale` (someone else changed the role) · `stepUp` (re-enter password) · `forbidden` · `session` · `error`. */
export function saveOutcome(e) {
  const reason = e?.details?.reason;
  if (e?.status === 401 || e?.code === 'UNAUTHORIZED') return 'session';
  if (e?.code === 'CONFLICT' && reason === 'VERSION_STALE') return 'stale';
  if (e?.code === 'FORBIDDEN' && reason === 'AUTH_STEP_UP_REQUIRED') return 'stepUp';
  if (e?.status === 403 || e?.code === 'FORBIDDEN') return 'forbidden';
  return 'error';
}

/**
 * Save one plan through `call(id, input)` — core.roles.update only. When the server asks for a fresh password (AUTH_STEP_UP_REQUIRED, L-270):
 * without `password` ⇒ `{ status: 'needPassword' }` (the sheet shows the password field); with it ⇒ core.auth.step-up, then the same update once more.
 * Returns `{ status: 'saved', role }` or `{ status: <saveOutcome>, error }`.
 */
export async function saveRules(call, plan, { password } = {}) {
  const once = () => call('core.roles.update', plan.input);
  try { return { status: 'saved', role: await once() }; } catch (e) {
    const k = saveOutcome(e);
    if (k !== 'stepUp') return { status: k, error: e };
    if (!password) return { status: 'needPassword', error: e };
    try { await call('core.auth.step-up', { password }); } catch (e2) { const k2 = saveOutcome(e2); return { status: k2 === 'stepUp' ? 'needPassword' : k2, error: e2, wrongPassword: k2 === 'stepUp' }; }
    try { return { status: 'saved', role: await once() }; } catch (e3) { return { status: saveOutcome(e3), error: e3 }; }
  }
}
