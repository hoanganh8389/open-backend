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
// [2026-12-31 03:55 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CODE — split into small steps (kiem-lean-code: complexity ≤ 10, cognitive ≤ 15); same output
export function schemaToTs(s, pad = '', depth = 0) {
  const early = trivialTs(s, depth);
  if (early !== null) return early;
  const sub = (x) => schemaToTs(x, pad, depth + 1);
  const c = compositeTs(s, sub);
  if (c !== null) return c;
  const types = typesOf(s);
  return types.length ? union(types.map((t) => one(t, s, pad, depth))) : 'unknown';
}

/** `true` / missing ⇒ unknown, `false` ⇒ never, not a schema object / too deep / `$ref` (not resolved here) ⇒ unknown; else null. */
function trivialTs(s, depth) {
  if (s === true || s === undefined) return 'unknown';
  if (s === false) return 'never';
  const bad = !s || typeof s !== 'object' || Array.isArray(s) || depth > MAX_DEPTH || '$ref' in s;
  return bad ? 'unknown' : null;
}

const listOf = (x) => (Array.isArray(x) && x.length ? x : null);
/** const · enum · anyOf / oneOf (union) · allOf (intersection); null when the schema is none of them. */
function compositeTs(s, sub) {
  if ('const' in s) return lit(s.const) ?? 'unknown';
  if (Array.isArray(s.enum)) return enumTs(s.enum);
  const alt = listOf(s.anyOf) ?? listOf(s.oneOf);
  if (alt) return union(alt.map(sub));
  const all = listOf(s.allOf);
  if (!all) return null;
  const p = all.map(sub).filter((x) => x !== 'unknown');
  return p.length ? [...new Set(p)].join(' & ') : 'unknown';
}
function enumTs(values) {
  const l = values.map(lit);
  return l.length && l.every((x) => x !== null) ? union(l) : 'unknown';
}
function typesOf(s) {
  if (Array.isArray(s.type)) return s.type;
  if (s.type) return [s.type];
  if (s.properties) return ['object'];
  return s.items ? ['array'] : [];
}

const SCALAR = { string: 'string', number: 'number', integer: 'number', boolean: 'boolean', null: 'null' };
function one(t, s, pad, depth) {
  if (Object.hasOwn(SCALAR, t)) return SCALAR[t];
  if (t === 'array') return arrayTs(s, pad, depth);
  return t === 'object' ? objectTs(s, pad, depth) : 'unknown';
}
function arrayTs(s, pad, depth) {
  if (Array.isArray(s.prefixItems)) return `[${s.prefixItems.map((x) => schemaToTs(x, pad, depth + 1)).join(', ')}]`;
  const it = schemaToTs(s.items, pad, depth + 1);
  return /[|& ]/.test(it) ? `Array<${it}>` : `${it}[]`;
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
  const params = inputParams(op);
  const properties = Object.fromEntries(params.map((p) => [p.name, paramSchema(p)]));
  const required = params.filter((p) => p.required).map((p) => p.name);
  const body = op.requestBody?.content?.['application/json']?.schema;
  if (body && typeof body === 'object') {
    if (body.type !== 'object' && !body.properties) return { body: 'unknown' }; // a body that is not an object: say so, never guess its merge
    Object.assign(properties, body.properties ?? {});
    required.push(...(Array.isArray(body.required) ? body.required : []));
  }
  return { type: 'object', properties, required: [...new Set(required)], additionalProperties: false };
}
const paramSchema = (p) => ({ ...(p.schema ?? {}), ...(typeof p.description === 'string' ? { description: p.description } : {}) });
/** Path and query parameters; headers (Idempotency-Key) and `dryRun` are not input. */
const inputParams = (op) => (Array.isArray(op.parameters) ? op.parameters : []).filter((p) => p && (p.in === 'path' || p.in === 'query') && p.name !== 'dryRun');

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
  assertOpenApi(openapi);
  const ops = actionOps(openapi);
  const ids = [...ops.keys()].sort();
  const body = ids.map((id) => entryTs(id, ops.get(id)));
  return { text: moduleText(openapi, body, o), actions: ids };
}

function assertOpenApi(openapi) {
  const ok = openapi && typeof openapi === 'object' && typeof openapi.paths === 'object' && /^3\./.test(String(openapi.openapi ?? ''));
  if (!ok) throw Object.assign(new Error('not an OpenAPI 3.x document'), { code: 'CLI_OPENAPI_INVALID', remedy: 'pass the app\'s document: --from <file.json> or --from http(s)://<app>/api/v1/openapi.json' });
}
/** action id ⇒ its first operation (one id may sit on several paths). */
function actionOps(openapi) {
  const ops = new Map();
  const all = Object.values(openapi.paths).flatMap((methods) => Object.values(methods ?? {}));
  for (const op of all) {
    const id = op?.['x-bizcity-action']?.id;
    if (typeof id === 'string' && !ops.has(id)) ops.set(id, op);
  }
  return ops;
}
function entryTs(id, op) {
  const a = op['x-bizcity-action'];
  const input = inputSchema(op);
  const inTs = input.body === 'unknown' ? 'unknown' : schemaToTs(input, '    ');
  const title = typeof op.summary === 'string' && op.summary.trim() ? `${doc(op.summary)} · ` : '';
  return `  /** ${title}${a.effect ?? 'action'}, permission ${doc(a.permission ?? '?')} */\n  ${JSON.stringify(id)}: {\n    input: ${inTs};\n    output: ${schemaToTs(outputSchema(op), '    ')};\n  };`;
}
function moduleText(openapi, body, o) {
  const v = (x) => String(x ?? '').replace(/[^\w .+-]/g, '').slice(0, 60);
  return [
    `// Generated by \`bizcity client types\`${o.cliVersion ? ` ${v(o.cliVersion)}` : ''} from the OpenAPI document of ${v(openapi.info?.title) || 'the app'} ${v(openapi.info?.version)}. Types only.`,
    '// Do not edit by hand: run it again after the app\'s actions change. Use: createClient<Actions>({ … }) from @bizcity/web-shell/api-client.',
    '// The document lists the actions its reader may call: generate with a token that sees every action your program uses.',
    '',
    `export type Actions = {${body.length ? `\n${body.join('\n')}\n` : ''}};`,
    '',
    'export type ActionId = keyof Actions;',
    '',
  ].join('\n');
}
