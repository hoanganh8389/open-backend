// [2026-12-31 03:08 AM Johnny Chu - Chu Hoàng Anh] OB07-R2 typed action client (OB-L2, OB-L0 2026-12-31) — `bizcity client types`: the app's OpenAPI document ⇒ one
//   TypeScript file of types only (`Actions`: action id ⇒ { input; output }) for `createClient<Actions>()` of @bizcity/web-shell/api-client.
//   - Reads the app's own document (a file, or GET <url> of a running app); assumes no global action list (the registry is per app).
//   - Input = path parameters + query parameters + JSON body, the shape `call(id, input)` sends. Headers (Idempotency-Key) and `dryRun` are not input.
//   - Output = `data` of the 2xx answer. A schema the converter does not represent becomes `unknown`, never a guess. No new dependency.
//   - The file holds types only: no URL, token, key or example value (string literals come only from `enum` / `const` of the schema).

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const MAX_DEPTH = 12;
const lit = (v) => (typeof v === 'string' ? JSON.stringify(v) : typeof v === 'number' || typeof v === 'boolean' || v === null ? String(v) : null);
const key = (k) => (IDENT.test(k) ? k : JSON.stringify(k));
const doc = (s) => String(s).replace(/https?:\/\/\S+/g, '<url>').replace(/\*\//g, '*\\/').replace(/\s+/g, ' ').trim().slice(0, 200);
const union = (parts) => { const u = [...new Set(parts)]; return u.includes('unknown') ? 'unknown' : u.length === 1 ? u[0] : u.map((p) => (/[|&]/.test(p) && !/^[{[(]/.test(p) ? `(${p})` : p)).join(' | '); };

/**
 * One JSON Schema (draft 2020-12, as the core's OpenAPI writes it) as a TypeScript type. Anything not represented ⇒ `unknown`.
 * @param {unknown} s the schema
 * @param {string} [pad] indentation of the current line
 * @param {number} [depth]
 * @returns {string}
 */
export function schemaToTs(s, pad = '', depth = 0) {
  if (s === true || s === undefined) return 'unknown';
  if (s === false) return 'never';
  if (!s || typeof s !== 'object' || Array.isArray(s) || depth > MAX_DEPTH) return 'unknown';
  if ('$ref' in s) return 'unknown'; // the action schemas are inline; a reference is not resolved here
  if ('const' in s) return lit(s.const) ?? 'unknown';
  if (Array.isArray(s.enum)) { const l = s.enum.map(lit); return l.length && l.every((x) => x !== null) ? union(l) : 'unknown'; }
  for (const k of ['anyOf', 'oneOf']) if (Array.isArray(s[k]) && s[k].length) return union(s[k].map((x) => schemaToTs(x, pad, depth + 1)));
  if (Array.isArray(s.allOf) && s.allOf.length) { const p = s.allOf.map((x) => schemaToTs(x, pad, depth + 1)).filter((x) => x !== 'unknown'); return p.length ? [...new Set(p)].join(' & ') : 'unknown'; }
  const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : s.properties ? ['object'] : s.items ? ['array'] : [];
  if (!types.length) return 'unknown';
  return union(types.map((t) => one(t, s, pad, depth)));
}

function one(t, s, pad, depth) {
  if (t === 'string') return 'string';
  if (t === 'number' || t === 'integer') return 'number';
  if (t === 'boolean') return 'boolean';
  if (t === 'null') return 'null';
  if (t === 'array') {
    if (Array.isArray(s.prefixItems)) return `[${s.prefixItems.map((x) => schemaToTs(x, pad, depth + 1)).join(', ')}]`;
    const it = schemaToTs(s.items, pad, depth + 1);
    return /[|& ]/.test(it) ? `Array<${it}>` : `${it}[]`;
  }
  if (t === 'object') return objectTs(s, pad, depth);
  return 'unknown';
}

function objectTs(s, pad, depth) {
  const props = s.properties && typeof s.properties === 'object' ? s.properties : {};
  const req = new Set(Array.isArray(s.required) ? s.required : []);
  const inner = `${pad}  `;
  const lines = Object.keys(props).map((k) => {
    const p = props[k];
    const d = p && typeof p === 'object' && typeof p.description === 'string' && p.description.trim() ? `${inner}/** ${doc(p.description)} */\n` : '';
    return `${d}${inner}${key(k)}${req.has(k) ? '' : '?'}: ${schemaToTs(p, inner, depth + 1)};`;
  });
  const ap = s.additionalProperties;
  if (ap && ap !== false) lines.push(`${inner}[key: string]: ${ap === true ? 'unknown' : union([schemaToTs(ap, inner, depth + 1), 'unknown'])};`);
  if (!lines.length) return ap === false ? 'Record<string, never>' : 'Record<string, unknown>';
  return `{\n${lines.join('\n')}\n${pad}}`;
}

/** Input of one operation as one object schema: path + query parameters (not headers, not dryRun) + the JSON body's properties. */
function inputSchema(op) {
  const properties = {}; const required = [];
  for (const p of Array.isArray(op.parameters) ? op.parameters : []) {
    if (!p || (p.in !== 'path' && p.in !== 'query') || p.name === 'dryRun') continue;
    properties[p.name] = { ...(p.schema ?? {}), ...(typeof p.description === 'string' ? { description: p.description } : {}) };
    if (p.required) required.push(p.name);
  }
  const body = op.requestBody?.content?.['application/json']?.schema;
  if (body && typeof body === 'object') {
    if (body.type !== 'object' && !body.properties) return { body: 'unknown' }; // a body that is not an object: say so, never guess its merge
    Object.assign(properties, body.properties ?? {});
    for (const r of Array.isArray(body.required) ? body.required : []) required.push(r);
  }
  return { type: 'object', properties, required: [...new Set(required)], additionalProperties: false };
}

function outputSchema(op) {
  const ok = Object.entries(op.responses ?? {}).find(([code]) => /^2\d\d$/.test(code))?.[1];
  const env = ok?.content?.['application/json']?.schema;
  return env?.properties?.data;
}

/**
 * The app's OpenAPI document ⇒ the text of a types-only TypeScript module with `Actions` (action id ⇒ `{ input; output }`).
 * @param {any} openapi the OpenAPI 3.1 document of the app
 * @param {{ cliVersion?: string }} [o]
 * @returns {{ text: string, actions: string[] }}
 */
export function actionTypesFromOpenApi(openapi, o = {}) {
  if (!openapi || typeof openapi !== 'object' || typeof openapi.paths !== 'object' || !/^3\./.test(String(openapi.openapi ?? ''))) {
    throw Object.assign(new Error('not an OpenAPI 3.x document'), { code: 'CLI_OPENAPI_INVALID', remedy: 'pass the app\'s document: --from <file.json> or --from http(s)://<app>/api/v1/openapi.json' });
  }
  const ops = new Map();
  for (const methods of Object.values(openapi.paths)) {
    for (const op of Object.values(methods ?? {})) {
      const id = op?.['x-bizcity-action']?.id;
      if (typeof id === 'string' && !ops.has(id)) ops.set(id, op);
    }
  }
  const ids = [...ops.keys()].sort();
  const body = ids.map((id) => {
    const op = ops.get(id); const a = op['x-bizcity-action'];
    const input = inputSchema(op);
    const inTs = input.body === 'unknown' ? 'unknown' : schemaToTs(input, '    ');
    const title = typeof op.summary === 'string' && op.summary.trim() ? `${doc(op.summary)} · ` : '';
    return `  /** ${title}${a.effect ?? 'action'}, permission ${doc(a.permission ?? '?')} */\n  ${JSON.stringify(id)}: {\n    input: ${inTs};\n    output: ${schemaToTs(outputSchema(op), '    ')};\n  };`;
  });
  const v = (x) => String(x ?? '').replace(/[^\w .+-]/g, '').slice(0, 60);
  const text = [
    `// Generated by \`bizcity client types\`${o.cliVersion ? ` ${v(o.cliVersion)}` : ''} from the OpenAPI document of ${v(openapi.info?.title) || 'the app'} ${v(openapi.info?.version)}. Types only.`,
    '// Do not edit by hand: run it again after the app\'s actions change. Use: createClient<Actions>({ … }) from @bizcity/web-shell/api-client.',
    '// The document lists the actions its reader may call: generate with a token that sees every action your program uses.',
    '',
    `export type Actions = {${body.length ? `\n${body.join('\n')}\n` : ''}};`,
    '',
    'export type ActionId = keyof Actions;',
    '',
  ].join('\n');
  return { text, actions: ids };
}
