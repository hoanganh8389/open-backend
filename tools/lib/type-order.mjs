// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:49 AM Johnny Chu - Chu Hoàng Anh] OB-L2 L-326 — dạng chuẩn của chữ ký in ra để so bề mặt (tools/be-mat.mjs):
//   chỉ sắp lại chỗ thứ tự KHÔNG mang nghĩa — thành viên union và thành viên kiểu đối tượng. Không bao giờ sắp tuple,
//   tham số, đối số generic hay thứ tự overload. Trình biên dịch in union / khoá enum theo thứ tự nó gặp literal lần đầu,
//   nên dời một kiểu sang tệp khác làm chữ ký "đổi" dù API không đổi.

const OPEN = { '(': ')', '[': ']', '{': '}', '<': '>' };

/** Đọc một chuỗi trong nháy (", ', `) bắt đầu ở i; trả vị trí ngay sau nháy đóng. */
function skipString(s, i) {
  const q = s[i];
  let j = i + 1;
  while (j < s.length && s[j] !== q) j += s[j] === '\\' ? 2 : 1;
  return j + 1;
}

/** Vị trí ngay sau dấu đóng khớp với dấu mở ở i (bỏ qua chuỗi và mũi tên `=>`). */
function matchClose(s, i) {
  const stack = [OPEN[s[i]]];
  let j = i + 1;
  while (j < s.length && stack.length) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') { j = skipString(s, j); continue; }
    if (c === '>' && s[j - 1] === '=') { j++; continue; }
    if (OPEN[c]) stack.push(OPEN[c]); else if (c === stack[stack.length - 1]) stack.pop();
    j++;
  }
  return j;
}

/** Tách s thành mẩu: { t: 'raw', v } hoặc { t: 'grp', open, inner }. */
export function tokens(s) {
  const out = [];
  let raw = '';
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') { const j = skipString(s, i); raw += s.slice(i, j); i = j; continue; }
    if (!OPEN[c]) { raw += c; i++; continue; }
    if (raw) out.push({ t: 'raw', v: raw });
    raw = '';
    const j = matchClose(s, i);
    out.push({ t: 'grp', open: c, inner: s.slice(i + 1, j - 1) });
    i = j;
  }
  if (raw) out.push({ t: 'raw', v: raw });
  return out;
}

const text = (toks) => toks.map((k) => (k.t === 'raw' ? k.v : k.open + k.inner + OPEN[k.open])).join('');

/** Tách ở ký tự sep chỉ ở mức ngoài cùng (không trong ngoặc, không trong chuỗi). */
export function splitTop(s, sep) {
  const parts = [[]];
  for (const k of tokens(s)) {
    if (k.t === 'grp') { parts[parts.length - 1].push(k); continue; }
    const bits = maskStrings(k.v).split(sep);
    let at = 0;
    bits.forEach((b, n) => { if (n) parts.push([]); parts[parts.length - 1].push({ t: 'raw', v: k.v.slice(at, at + b.length) }); at += b.length + sep.length; });
  }
  return parts.map((p) => text(p).trim());
}

/** Thay nội dung chuỗi bằng ký tự trung tính để tách không cắt vào literal; giữ nguyên độ dài. */
function maskStrings(v) {
  let out = '';
  for (let i = 0; i < v.length;) {
    const c = v[i];
    if (c !== '"' && c !== "'" && c !== '`') { out += c; i++; continue; }
    const j = skipString(v, i);
    out += c + '_'.repeat(Math.max(0, j - i - 2)) + v[j - 1];
    i = j;
  }
  return out;
}

/** Tách "tên: kiểu" ở dấu ':' đầu tiên ngoài cùng ⇒ [tên, kiểu] (kiểu null nếu không có). */
function splitName(item) {
  const m = maskStrings(text(tokens(item).map((k) => (k.t === 'grp' ? { t: 'raw', v: k.open + '_'.repeat(k.inner.length) + OPEN[k.open] } : k)))).indexOf(':');
  return m < 0 ? [item, null] : [item.slice(0, m).trim(), item.slice(m + 1).trim()];
}

/** Một mục có thể mang tên (tham số, phần tử tuple có nhãn, thành viên đối tượng). */
function canonItem(item) {
  const [name, type] = splitName(item);
  return type == null ? canonType(name) : `${canonSeq(name)}: ${canonType(type)}`;
}

/** Khoá để sắp thành viên đối tượng: tên (bỏ readonly); overload cùng tên giữ nguyên thứ tự nhờ sort ổn định. */
function memberKey(m) {
  const s = m.replace(/^readonly\s+/, '');
  return s.startsWith('[') ? s : s.split(/[(<?:]/)[0].trim();
}

function canonObject(inner) {
  const members = splitTop(inner, ';').filter(Boolean).map(canonItem);
  members.sort((a, b) => (memberKey(a) < memberKey(b) ? -1 : memberKey(a) > memberKey(b) ? 1 : 0));
  return members.length ? `{ ${members.join('; ')}; }` : '{}';
}

/** Dựng lại chuỗi giữ nguyên thứ tự ở mức này; chỉ chuẩn hoá bên trong từng nhóm ngoặc. */
function canonSeq(s) {
  return tokens(s).map((k) => {
    if (k.t === 'raw') return k.v.replace(/\s+/g, ' ');
    if (k.open === '{') return canonObject(k.inner);
    return k.open + splitTop(k.inner, ',').filter((x) => x !== '').map(canonItem).join(', ') + OPEN[k.open];
  }).join('').trim();
}

const hasTop = (s, re) => re.test(maskStrings(text(tokens(s).map((k) => (k.t === 'grp' ? { t: 'raw', v: ' ' } : k)))));

/** Dạng chuẩn của một kiểu: union sắp theo chữ; kiểu hàm `(…) => R` giữ tham số, chuẩn hoá R. */
export function canonType(s0) {
  const s = s0.trim();
  if (hasTop(s, /=>/)) { const i = splitTop(s, '=>'); return `${canonSeq(i[0])} => ${canonType(i.slice(1).join(' => '))}`; }
  const conditional = hasTop(s, /\?|\bextends\b/);
  const union = splitTop(s, '|').filter((x) => x !== '');
  if (union.length > 1 && !conditional) return union.map(canonType).sort().join(' | ');
  const inter = splitTop(s, '&');
  if (inter.length > 1) return inter.map(canonType).join(' & ');
  return canonSeq(s);
}

/** Mẩu bắt đầu một chữ ký gọi: `[new ]<…>?(…): R`. */
function isSigStart(p) {
  const toks = tokens(p.replace(/^new\s+/, ''));
  let i = toks[0]?.t === 'grp' && toks[0].open === '<' ? 1 : 0;
  return toks[i]?.t === 'grp' && toks[i].open === '(' && toks[i + 1]?.t === 'raw' && /^\s*:/.test(toks[i + 1].v);
}

/** Một chữ ký gọi: đầu (generic + tham số) giữ thứ tự, kiểu trả về chuẩn hoá. */
function canonCall(sig) {
  const [head, ret] = splitName(sig);
  return `${canonSeq(head)}: ${canonType(ret)}`;
}

/** Phần giá trị: các overload nối bằng " | " — giữ thứ tự overload, chỉ chuẩn hoá bên trong từng chữ ký. */
function canonValue(s) {
  const groups = [];
  for (const p of splitTop(s, '|')) {
    if (isSigStart(p) || !groups.length) groups.push([p]); else groups[groups.length - 1].push(p);
  }
  if (!groups.some((g) => isSigStart(g[0]))) return canonType(s);
  return groups.map((g) => (isSigStart(g[0]) ? canonCall(g.join(' | ')) : canonType(g.join(' | ')))).join(' | ');
}

/** Dạng chuẩn của chữ ký be-mat (`type = …`, `{ … }`, các overload, nối bằng " & "). */
export function canonSig(s) {
  return splitTop(s, '&').map((part) => {
    if (part.startsWith('type = ')) return `type = ${canonType(part.slice(7))}`;
    return canonValue(part);
  }).join(' & ');
}
