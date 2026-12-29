# PHASE-005 · 20 — Entity Registry (Model Registry)

<!-- [2026-11-29 12:53 AM Johnny Chu - Chu Hoàng Anh] PHASE-005 — Model Registry: vai trò, API khai báo, thứ sinh ra, chặn ghi nhạy cảm. -->

## 1. Vai trò — có quan trọng không?

**Có. Đây là mảnh quan trọng nhất của L2.** Không có registry thì mỗi thực thể phải được mô tả lại **tám lần**, ở tám chỗ khác nhau:

| # | Chỗ mô tả lại | Hiện nay viết ở |
|---|---|---|
| 1 | schema kiểm dữ liệu | zod trong action |
| 2 | kiểu TS | interface trong `contracts` |
| 3 | định nghĩa danh sách | `ListDef` của `defineListAction` |
| 4 | cột / ô của form | React |
| 5 | ghép cột khi nhập | bộ nhập riêng |
| 6 | mô tả tool MCP | JSON Schema |
| 7 | nhãn tiếng Việt | rải rác |
| 8 | quyền xem / sửa | authz manifest |

Tám bản lệch nhau là nguồn lỗi lớn nhất khi làm nhanh, nhất là khi **agent viết mã** (vibe coding): agent sửa một bản, quên bảy bản còn lại.

Registry là **một bản mô tả thực thể dạng dữ liệu**. Bảy bản kia được **sinh** từ nó, và bộ kiểm đọc chính nó.

open-core cần registry vì ba lý do:
- **Trụ Danh mục (ADR-0001) cần biết hình của thực thể** để `extendEntity` của app không phá trường của chủ.
- **View Framework** ([40](40-VIEW-FRAMEWORK.md)) vẽ màn từ registry; không có registry thì `defineScreen` lại phải tự khai cột.
- **Conformance Gate** cần biết lớp của thực thể (danh mục / chứng từ / sổ cái…) để chặn CRUD sai chỗ (§5).

## 2. Khai báo

```ts
// module của chủ dữ liệu (open-ketoan) — khai một lần
export const Item = defineEntity({
  key: 'masterdata.item',                 // <module>.<thực thể>; trùng khoá ⇒ lỗi khi nạp
  label: { vi: 'Mặt hàng', en: 'Item' },
  class: 'master',                        // §4: config | record | master | replica | document | ledger
  id: { kind: 'item' },                   // newId('item') — ULID; trục khoá bằng code: { code: true, uid: true }
  storage: { table: 'items' },            // chủ: bảng của chính app; bản sao: replica do lõi sinh; record: bảng records
  fields: {
    code:     field.code({ label: 'Mã hàng', versioned: true, unique: 'tenant', search: true }),
    name:     field.text({ label: 'Tên', max: 200, search: true }),
    barcode:  field.text({ label: 'Mã vạch', search: true, optional: true }),
    category: field.ref('masterdata.item_class', { label: 'Nhóm', filter: 'tree' }),
    brand:    field.ref('masterdata.item_class', { label: 'Nhãn', where: { kind: 'brand' }, filter: 'in' }),
    uom:      field.ref('masterdata.uom', { label: 'ĐVT gốc' }),
    status:   field.enum(['draft', 'active', 'retired'], { label: 'Trạng thái', filter: 'in', default: 'draft' }),
  },
  lifecycle: 'archive',                   // không xoá cứng; ngừng = status retired (ADR-0001 MD-5)
  permissions: { read: 'catalog:read', write: 'catalog:write' },
  activities: true,                       // khối Hoạt động trên bản ghi
});
```

Bốn hàm phụ cho app **không phải chủ**, dùng để thêm vào thực thể của người khác ([30](30-ITEM-MASTER-MO-RONG.md)):

```ts
extendEntity('masterdata.item', { app: 'cake', fields: { … }, relations: { … }, validators: [ … ] });  // gói cả ba
registerField('masterdata.item', 'cake.trade_name', field.text({ label: 'Tên thương mại', storage: 'meta' }));
registerRelation('masterdata.item', 'cake.posts', { to: 'cake.post', kind: 'many', via: 'cake_post_items.item_id' });
registerValidator('masterdata.item', { app: 'cake', on: ['cake.item.update'], check: (v) => … });
```

`field.*` là lớp mỏng trên zod. Mỗi kiểu trường mang sẵn:
- cách kiểm;
- kiểu SQL gợi ý;
- ô nhập;
- toán tử lọc của `bizcity_list@1`;
- cách nhập / xuất.

Các kiểu trường: `text`, `code`, `number`, `money` (R-MONEY), `qty` (đơn vị nhỏ nhất), `date`, `datetime`, `bool`, `enum`, `ref`, `refs`, `json`, `file`, `phone`, `email`, `tags`.

## 3. Thứ sinh ra từ một khai báo

| Đầu ra | Sinh từ | Người dùng | Thay cho cái đang viết tay |
|---|---|---|---|
| zod schema (tạo / sửa / bản vá) | `fields` + `optional` / `max` / `default` | action ghi, bộ nhập | zod trong từng action |
| kiểu TS (`Infer<typeof Item>`) | như trên | mã app, `action-client` | interface ở `contracts` |
| JSON Schema | zod | tool MCP, `record_types.schema`, tài liệu API | schema chép tay |
| **ListDef** `bizcity_list@1` | `search` / `filter` / `sort` của trường | `defineListAction` tự đăng ký `<key>.list` + `<key>.export` | `ListDef` viết tay |
| **API đọc** | key + permissions | `GET /api/v1/e/<key>` (danh sách, con trỏ), `GET /api/v1/e/<key>/:id`, `.../export?format=` ; MCP `<key>.list` / `<key>.get` chỉ đọc | route đọc viết tay |
| **metadata giao diện** | label, kiểu, `filter`, `search` | `GET /api/v1/meta/entities/<key>` ⇒ web-shell vẽ cột, ô, chip lọc, ô tìm | cột / ô trong React |
| **import mapping** | label + `aliases` + parser của kiểu + khoá chống trùng (`unique`) | bộ nhập chạy thử (S003-10): tự ghép cột theo tên, chuẩn hoá số / ngày / SĐT, báo dòng lỗi theo trường | bộ nhập riêng mỗi app |
| bộ chọn tham chiếu | `field.ref` | ô chọn có tìm, tra `EntityRef` qua cổng `MASTERDATA` (ADR-0001 D5) hoặc `entity_links` | ô chọn tự viết |
| nhãn i18n | `label` | toàn bộ trên | chuỗi rải rác |
| quyền | `permissions` | authz manifest, ẩn cột / action | khai lại ở manifest |
| bảng bản sao | `class: 'replica'` + `fields` | `defineAxis` (S004-DM-4) sinh bảng + nhận feed | migration bản sao viết tay |

**Không sinh:**
- migration của bảng chủ. Lược đồ là của chủ (ADR-0001 D2). Registry chỉ **so** lược đồ với khai báo, lệch thì cảnh báo ở `doctor`.
- action ghi cho lớp không an toàn (§5).
- logic nghiệp vụ.

## 3b. Quyền theo thao tác — `access` (OB03-R2) <!-- [2026-12-29 02:05 AM Johnny Chu - Chu Hoàng Anh] OB03-R2a -->

```ts
defineCollection({ key: 'crm.lead', class: 'record', lifecycle: 'archive', …, // 2026-12-29 02:26 AM Johnny Chu - Chu Hoàng Anh — export riêng, defineEntity giữ chữ ký
  access: { list: 'crm-lead:read', view: 'crm-lead:read', create: 'crm-lead:create', update: 'crm-lead:update', delete: 'crm-lead:delete' } });
```
- Mỗi thao tác của collection cần **một quyền** của danh mục quyền hiện có. `list` và `view` bắt buộc; thao tác ghi **không nêu thì không sinh** (đóng mặc định): không action, không route, không công cụ MCP; `def.access` ghi `null`. <!-- [2026-12-29 02:26 AM Johnny Chu - Chu Hoàng Anh] OB03-R2a-API — `defineCollection` (kiểu vào `EntityAccessInput`) thay vì đổi chữ ký `defineEntity`; `EntityInput`, `EntityDef`, `entityMeta` giữ nguyên (api-surface 0 phá vỡ) -->
- **`delete` = lưu trữ** (`<key>.archive`, cả khôi phục) và cần `lifecycle: 'archive'`. Lõi không xoá cứng bản ghi của app.
- Nhập (`import`, `import-start`, tệp mẫu) là thêm hàng loạt ⇒ theo quyền `create`. Ghi chú (`note`) theo quyền ghi dẫn xuất (`update`, không có thì `create`), không có thì `view`.
- Ai được dùng quyền, ở đâu, chỉ dòng của mình hay cả chi nhánh: việc của **vai trò** (luật + điều kiện + lần gán có phạm vi), không khai ở collection. Lọc danh sách theo nơi / người lập: OB03-R2c.
- **Kiểm theo dòng (OB03-R2b)** <!-- [2026-12-29 03:18 AM Johnny Chu - Chu Hoàng Anh] OB03-R2b -->: collection khai `access` thì xem, hoạt động, ghi chú, sửa, lưu trữ đều qua bộ tính quyền (`ctx.authz.require` ⇒ `requireDocument` / ghế) trên dòng **đã lưu**: người lập = `created_by` (lõi ghi), nơi = trường khai ở `access.place: { branch?, warehouse? }`, giờ lập = cột `access.createdAt` (không khai thì luật có `edit_window_days` từ chối). Thân yêu cầu không quyết đơn vị, người lập hay nơi. Dòng thấy qua RLS mà luật không cho ⇒ `FORBIDDEN` kèm mã lý do (`AUTHZ-*`); dòng đơn vị khác ⇒ `NOT_FOUND`.
  - Thêm: nơi lấy từ giá trị đã kiểm. Sửa đổi nơi: kiểm cả nơi cũ lẫn nơi mới (không chuyển dòng sang nơi mình không có quyền).
  - Nhập ngay: từng dòng như một lần thêm (một dòng bị từ chối ⇒ không ghi dòng nào). Nhập nền: không khai `place` thì kiểm một lần lúc bắt đầu; khai `place` thì từ chối (nơi khác nhau theo dòng, việc nền chưa kiểm được) — dùng nhập ngay.
  - Collection khai `permissions` cũ: không đổi (không kiểm theo dòng).
- **Lọc danh sách (OB03-R2c)** <!-- [2026-12-29 03:48 AM Johnny Chu - Chu Hoàng Anh] OB03-R2c -->: danh sách, xuất ngay và tìm (`core.search.query`) của collection khai `access` chỉ trả dòng người gọi xem được, lọc **trước** đếm, sắp, phân trang (`ListDef.rowWhere`, `collectionWhere` ở `core/workspace/bind.ts`).
  - Nơi: như `workspaceWhere` (từng ghế của người gọi, hoặc ghế đã chọn; Cấm ở một nơi loại nơi đó). Không khai `place`: ghế toàn đơn vị thấy hết, ghế theo chi nhánh không thấy dòng nào (dòng không nơi).
  - Người lập: `creatorLimit` ở `core/authz` hỏi bộ tính với một dòng của mình và một dòng của người khác (không chép luật): `creator: self` ⇒ chỉ dòng `created_by` = mình; tách nhiệm `not_creator` ⇒ chỉ dòng người khác lập.
  - Khoá API, phiên không có danh sách vai trò, ghế toàn đơn vị không điều kiện: không lọc (như trước). Danh sách khớp `get` cho từng người × từng dòng (test `ob03-r2c-list`).
  - Xuất nền khi người gọi có lọc theo dòng ⇒ `FORBIDDEN`, dùng xuất ngay (≤ 10 000 dòng): việc nền chạy không có người gọi.
  - Cửa sổ xem `view_window_days` <!-- [2026-12-29 04:12 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-VW -->: khai `access.docDate` (trường kiểu `date` đã khai) là ngày chứng từ của dòng. `get` đọc nó từ dòng đã lưu; danh sách lọc `cột >= ngày địa phương (hôm nay − N)` với N do `listLimits` ở `core/authz` tìm bằng cách hỏi `explain` (chia đôi theo ngày, không chép luật), riêng cho dòng của mình và dòng người khác. Hai cửa sổ: rộng hơn thắng. Không khai `docDate`: luật có cửa sổ từ chối mọi dòng, ở `get` lẫn danh sách. Test `ob03-r2-view-window` kiểm danh sách == `get` cho từng người × từng dòng, có biên 30 / 31 ngày.
  - Chưa lọc: `edit_window_days` trên luật của quyền xem (danh sách coi giờ lập là bây giờ khi collection khai `createdAt`; luật cửa sổ sửa thường đặt trên quyền sửa, không trên quyền xem).
- **Metadata (OB03-R3 G4)** <!-- [2026-12-29 10:37 AM Johnny Chu - Chu Hoàng Anh] OB03-R3 G4 -->: `core.meta.entities` nêu thêm `access` (năm quyền, `null` = thao tác không có, cùng `place` và `docDate` nếu khai) cho collection khai `access`; thực thể khai `permissions` cũ không có trường này. `createdAt` là tên cột nên không nêu. `entityMeta` không đổi.
- `permissions: { read, write }` cũ giữ nguyên nghĩa: list = view = read; create = update = delete = write. Không khai cùng `access`.
- **Ghép với RLS và các điểm còn lại của thiết kế #1108** <!-- [2026-12-29 04:00 AM Johnny Chu - Chu Hoàng Anh] OB03-R2c — chuyển phần còn lại của #1108 vào đây trước khi đóng -->:
  - RLS (0038 / 0039) là ranh giới đơn vị, luôn bật, đóng khi thiếu đơn vị. Luật collection chỉ **thu hẹp** trong đơn vị, không bao giờ mở rộng RLS: hai lớp đều phải cho phép. Mọi bước chạy trong giao dịch của action (đơn vị đã gắn từ ngữ cảnh yêu cầu), không dùng `withSystemScope`.
  - Quyền khai trong `access` phải được đăng ký vào danh mục quyền (`registerModulePermissions`): quyền lạ ⇒ bộ tính trả `AUTHZ-PERM-UNKNOWN` ở mọi kiểm theo dòng.
  - Cột người lập cố định là `created_by` (lõi ghi lúc thêm); thiết kế có ý `owner` khai được, chưa làm vì chưa có collection cần cột khác.
  - Khoá API: chỉ quyền toàn đơn vị, không ghế, không lọc người lập (khoá không phải người), như mọi nơi trong lõi.
  - Điều kiện người lập lưu ở `tenant_role_rules.conditions`: CHECK của 0001 chỉ cho `{}`, nên hôm nay `creator: self` chưa có nguồn trong CSDL; nới CHECK là việc chờ chủ quyết, và chỉ nới cùng PR thực thi điều kiện (#1134 đã đọc và kiểm khuôn điều kiện).
  - <!-- [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R2 — quyết định (B) -->Chủ quyết 2026-12-29: bước (B) **hoãn tới sau 0.9.18**, làm cùng open-ketoan. Tới lúc đó giữ CHECK, `core.roles.update` không nhận `conditions`, màn sửa luật (OB03-R3) hiện điều kiện chỉ đọc.
  - Mã: lát a #1109 + #1117, lát b #1140, lát c #1144. Bảng trưởng thành OB03-R2 (lát d): điều phối.

## 4. Sáu lớp thực thể

| `class` | Là gì | Ví dụ | Ai ghi |
|---|---|---|---|
| `config` | danh mục nhỏ của chính app, không ai khác tham chiếu xuyên app | kênh bán, lý do trả hàng | app, **CRUD sinh được** |
| `record` | bản ghi mềm (lớp `records` của open-cake 0103, lõi hoá S003-2) | ghi chú chăm sóc, mẫu tin | app, **CRUD sinh được** |
| `master` | danh mục mà app **là chủ** | `masterdata.item` ở kế toán; `catalog.item` (Common Catalog) ở app đứng riêng <!-- [2026-11-29 01:27 AM Johnny Chu - Chu Hoàng Anh] YC-P5-16 — ba lớp danh mục, ADR-0002 --> | **chỉ action của chủ** (kế toán: luật SKU, nhóm, thuế; Common Catalog: service trung lập ngành viết một lần ở open-core — [35](35-BA-LOP-DANH-MUC.md)); không sinh CRUD |
| `replica` | bản chiếu danh mục của chủ ở app khác | `masterdata.item` ở Cake sau khi nối kế toán | **không ai ghi tay**; chỉ feed. Sửa = chứng từ `catalog.proposal` |
| `document` | loại chứng từ (`defineDocumentType`) | `ban-hang.don` | chỉ `documentSpine.create / update (nháp) / transition` |
| `ledger` | sổ cái, bút toán | `ledger_entries` | chỉ cổng sổ của kế toán (`ctx.port(LEDGER)`) |

Một thực thể đổi lớp ở app khác nhau: `masterdata.item` là `master` ở kế toán, là `replica` ở Cake đã nối. Khi Cake còn đứng riêng, nó là `master` với `data_authority.state = local` (ADR-0001 D4).

**Lớp ở runtime lấy từ `data_authority`**, không cứng trong mã. Sau khi chuyển chủ, cùng một khai báo tự thành `replica`.

## 5. Ghi nhạy cảm: Action + Conformance Gate

**Luật sinh ghi (Q-P5-4 ①):**

| `class` | `create` / `edit` / `archive` sinh tự động? |
|---|---|
| `config`, `record` | **có** — sinh thành `defineAction` (`<key>.create`…), mang đủ idempotency, authz, audit, sự kiện `<key>.changed` |
| `master` (đang là chủ, `local`) | **không** — app viết action của mình; registry chỉ cấp sẵn kiểm + tra trùng + sự kiện |
| `replica`, `document`, `ledger` | **không bao giờ** |

**Conformance Gate** gồm các luật `SC-ENT-*`. Chúng chạy hai lần:
- lúc nạp module: lỗi thì module đó không nạp, các module khác vẫn chạy;
- trong `pnpm test` / CI.

| Luật | Chặn |
|---|---|
| SC-ENT-1 | thực thể `document` / `ledger` / `replica` có action ghi sinh tự động, hoặc route ghi không qua `defineAction` |
| SC-ENT-2 | action ghi vào thực thể `master` mà không gọi `dataAuthority.assertWritable` (trục đã chuyển chủ sẽ ghi lén) |
| SC-ENT-3 | `extendEntity` của app B đổi kiểu / bỏ / đổi ràng buộc trường của chủ; khoá trường mở rộng không có tiền tố app (`cake.`) |
| SC-ENT-4 | `defineScreen` gắn nút ghi (`create`, `edit`, `archive`) cho thực thể không có action tương ứng; nút duyệt chứng từ không đi qua `transition` của workflow |
| SC-ENT-5 | trường `money` / `qty` không theo R-MONEY / đơn vị nhỏ nhất; trường tiền / số lượng / trạng thái chứng từ / quyền / bí mật đặt ở `meta` (R-DATA-2 của open-cake) |
| SC-ENT-6 | thực thể có `search` / `filter` trên trường không có chỉ mục (cảnh báo, không chặn); quá 5 khoá `meta` có chỉ mục mỗi app |

**Đọc cũng có cổng:**
- API đọc sinh tự động vẫn qua authz + phạm vi vai (chi nhánh / kho qua `MASTERDATA.orgSubtree`) + RLS tenant.
- Trường đánh dấu `sensitive` (SĐT, MST cá nhân) được che theo quyền, giống ảnh mockup `0909•••567`.

## 6. Registry ở runtime

- `defineEntity` / `extend*` chạy lúc **nạp module**, cùng chỗ với `defineAction`. Không có đường khai báo từ CSDL: không có "tạo thực thể trên giao diện", trừ `record` qua `record_types`.
- `GET /api/v1/meta/entities` trả toàn bộ registry đã gộp phần mở rộng, lọc theo module đang bật cho tenant và theo quyền người gọi. Web-shell, MCP, agent và `cli doctor` đều đọc ở đây.
- Mỗi thực thể có `schemaVersion`. Đổi trường theo kiểu **chỉ thêm** thì cùng phiên bản. Bỏ / đổi kiểu thì tăng phiên bản, kèm bộ chuyển đổi `meta` (R-DATA-7 của open-cake).
- Không đọc CSDL lúc khai báo. Registry thuần trong bộ nhớ, dựng lại được trong test không cần Postgres.

## 6b. Lưu giá trị trường mở rộng (S005-F1-3) <!-- [2026-11-29 10:14 AM Johnny Chu - Chu Hoàng Anh] S005-F1-3 — giá trị trường mở rộng, migration 0008 -->

- **`storage: 'meta'`** ⇒ bảng lõi **`entity_field_values`** (migration 0008):
  - mỗi dòng = (thực thể, bản ghi, trường `<app>.<cột>`, phạm vi `tenant` / `org` / `branch`, giá trị JSON);
  - đọc giải **chi nhánh > tổ chức > tenant**, trả kèm **nguồn**;
  - `null` = xoá giá trị ở phạm vi đó.
- **`storage: 'extension'`** ⇒ bảng 1-1 của app, khai ở `extendEntity({ app, table })`:
  - cột `tenant_id`, `entity_id`, một cột cho mỗi trường, `updated_at`;
  - chỉ phạm vi tenant.
- **API:**
  - `entityValues.get / set`;
  - `extensionActions(key, app, { read, write })` ⇒ `<app>.<thực-thể>-ext.get / .set`, `GET / PUT /api/v1/<app>/<thực-thể>/:id/ext`, có sự kiện `.changed`.
- **Ghi:** kiểm kiểu theo khai báo, bản ghi chủ phải tồn tại, validator **của app đó** chạy, không ghi được trường của chủ hay của app khác.
- **Vì sao không dùng tên `entity_meta`:**
  - trình chạy migration sắp mọi nguồn theo tên tệp, nên lõi 0008 chạy **trước** `0103_flex.sql` của open-cake trên CSDL mới;
  - nếu lõi tạo `entity_meta`, lệnh tạo bảng của Cake sẽ hỏng, tức Cake vỡ khi nâng lõi (trái LANES §7 T-2);
  - open-cake dời dữ liệu `entity_meta` sang `entity_field_values` theo khuôn expand → backfill → so khớp → chuyển → bỏ, ở repo open-cake (bàn giao LANES §8).

## 7. Quan hệ với cái đã có

| Đã có | Sau phase này |
|---|---|
| `defineListAction(ListDef)` (S003-4) | vẫn dùng được trực tiếp; `defineEntity` **sinh** `ListDef` rồi gọi nó |
| `defineDocumentType` (S003-14) | đăng ký thêm một thực thể `class: 'document'` vào registry để màn / tìm / MCP dùng chung |
| `record_types` + `records` + `entity_meta` của open-cake (0103) | lõi hoá (S003-2): `class: 'record'` và `storage: 'meta'` |
| `bizcity_item_master@1`, `entity-codes`, `dvt` ở contracts | giữ nguyên (ADR-0001 D6); `field.code({ versioned: true })` và `field.qty` dùng chúng |
| authz manifest | quyền đọc / ghi khai ở `permissions`, sinh vào manifest |
