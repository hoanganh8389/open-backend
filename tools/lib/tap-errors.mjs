// [2026-12-31 02:34 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16.retry (L-313): câu báo của assertion đỏ trong đầu ra TAP của node --test (khối YAML "error:").
export function tapErrors(tap) {
  const lines = String(tap ?? '').split(/\r?\n/); const out = []; let name = '';
  for (let i = 0; i < lines.length && out.length < 3; i++) {
    const nm = /^\s*not ok \d+ - (.*)$/.exec(lines[i]); if (nm) { name = nm[1]; continue; }
    const m = /^(\s+)error: (.*)$/.exec(lines[i]); if (!m) continue;
    let msg = m[2];
    if (/^[|>][-+]?$/.test(msg)) { const ind = m[1].length; const body = [];
      for (let j = i + 1; j < lines.length; j++) { const l = lines[j]; if (l.trim() && (l.length - l.trimStart().length) <= ind) break; body.push(l.trim()); i = j; }
      msg = body.filter(Boolean).join(' ');
    } else msg = msg.replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
    if (/^(failed|subtestsFailed)/.test(msg) || /^\d+ subtests? failed$/.test(msg)) continue;
    msg = msg.replace(/\s*\+ actual - expected[\s\S]*$/, ''); // bỏ phần diff của assert (đã có trong câu báo)
    out.push(((name ? name + ': ' : '') + msg).slice(0, 600));
  }
  return out;
}
