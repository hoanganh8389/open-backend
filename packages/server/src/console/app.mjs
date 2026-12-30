// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the console app: frames o1…o8 of docs/ui/mockup-src/console.html, built from @bizcity/web-shell
//   (sign-in, change password, ScreenRenderer, ui-kit State / Btn / Locked / Sheet / Badge / Chip / Search). Only public API routes, with the signed-in user's token,
//   kept in memory (the refresh token is an HttpOnly cookie of the core). No admin or service key exists in the browser; the server checks every call.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@bizcity/web-shell/api-client';
import { createHttpCall } from '@bizcity/web-shell/action-client';
// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — sign-in moved to the neutral sign-in page; the console only ever runs for a user the server let in
import { InspectorBar } from '@bizcity/web-shell/inspector-bar';
// [2026-12-29 03:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 opens a trace in the inspector bar through its own URL parameter
import { soiHref, SOI_EVENT } from '@bizcity/web-shell/inspector-model';
import { ScreenRenderer } from '@bizcity/web-shell/components';
// [2026-12-29 04:00 AM Johnny Chu - Chu Hoàng Anh] OB-L4 I18N-F1 — numbers go through the shared web-shell formatter (R-STD-I18N-10), not toLocaleString
import { num, intlLocale, dateTime } from '@bizcity/web-shell/format';
import { ScreenStyles } from '@bizcity/web-shell/screen-css';
// [2026-12-31 01:57 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — the Users screen is the core's web-shell screen (u2 list, u4 one user, u3 add, u7 lock): no second copy in the console
import { UsersScreen, UsersStyles } from '@bizcity/web-shell/users-screen';
import { UserDetail, UserDetailStyles } from '@bizcity/web-shell/user-detail';
import { InviteUserSheet, InviteStyles } from '@bizcity/web-shell/invite-sheet';
// [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — the Roles screen is the core's web-shell screen (u5: list, permission matrix, edit, create, archive)
import { RolesScreen, RolesStyles } from '@bizcity/web-shell/roles-screen';
import { I18nProvider } from '@bizcity/web-shell/i18n';
import { UiKitStyles, State, Btn, Locked, Badge, Chip, Search, Sheet, toUiError } from '@bizcity/web-shell/ui-kit';
import { tr, parseRoute, routeHash, viewState, can, collectionRows, schemaRows, ruleRows, moduleRows, notLoadedRows, apiRows, countCell, roleColumns,
  opsAvailability, notMountedLock, deadRows, deadHref, recentRows, FIELD_KINDS, blankField, blankForm, tableOfKey, formFromEntity, specOf, previewCode, migCall, migMessage, planRows, verdictTone, draftTable, pollState, RECENT_POLL_MS, jobRows, cancelRequest, cancelError, consumerRows, runRequest, replayRequest, parseSse, liveStart, liveStep, liveChip, retryDelay, streamHeaders,
  logRows, modeText, sampleControl, sampleRequest, evidenceId, evidenceVerdict, traceFacts, evidenceFilters, evidenceListInput, evidenceListRows, actorText,
  playgroundOps, bodyFields, bodyTemplate, buildRequest, curlOf, writeSend, sendHeaders, prettyBody,
  sizeText, filesOpen, uploadError, LINK_TTLS, linkRequest, revokeRequest,
  accessRows, ruleCols, ruleCell, cellLock, toggleMark, planChange, saveRules, lockReason, navVisible, NAV, callWithStepUp } from './model.mjs'; // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — rules editor

const h = React.createElement;
const { useState, useEffect, useCallback, useMemo, createContext, useContext } = React;
const Ctx = createContext(null);
const useCtx = () => useContext(Ctx);

// ---- session: one client, token in memory, refresh token in the core's HttpOnly cookie ------------------------------------
let client = null;
const newClient = (token) => createClient({ refreshTransport: 'cookie', ...(token ? { token } : {}) });
// [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — me / change-password go straight to their fixed routes: with a temporary password the core refuses everything else, the OpenAPI document included
const AUTH = { 'core.auth.me': { method: 'GET', path: '/api/v1/auth/me' }, 'core.auth.change-password': { method: 'POST', path: '/api/v1/auth/change-password' } };
const authCall = createHttpCall(AUTH, { headers: () => (client?.token() ? { authorization: `Bearer ${client.token()}` } : {}) });
const call = (id, input = {}) => (id === 'core.auth.login' ? client.login(input) : AUTH[id] ? authCall(id, input) : client.call(id, input));

function useLoad(fn, deps) {
  const [load, setLoad] = useState({ status: 'loading' });
  const run = useCallback(() => {
    let live = true;
    setLoad({ status: 'loading' });
    Promise.resolve().then(fn).then((data) => { if (live) setLoad({ status: 'done', data }); }, (error) => { if (live) setLoad({ status: 'failed', error }); });
    return () => { live = false; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(run, [run]);
  return [load, run];
}

/** One block in one of its states (o7). `children(data)` renders `ready`. */
function Block({ load, isEmpty, empty, perm, reload, children }) {
  const { t, signOut } = useCtx();
  const st = viewState(load, isEmpty);
  if (st === 'loading') return h(State, { kind: 'loading' });
  if (st === 'session') return h(State, { kind: 'error', title: t('st.session'), desc: t('st.sessionHint'), error: toUiError(load.error) ?? undefined, action: h(Btn, { tone: 'primary', onClick: signOut }, t('st.signIn')) });
  if (st === 'denied') return h(State, { kind: 'denied', title: t('st.denied'), desc: perm ? t('st.deniedHint', { p: perm }) : undefined, error: toUiError(load.error) ?? undefined });
  if (st === 'error') return h(State, { kind: 'error', error: toUiError(load.error) ?? undefined, action: reload ? h(Btn, { onClick: reload }, t('st.retry')) : undefined });
  if (st === 'empty') return h(State, { kind: 'empty', title: empty?.title, desc: empty?.desc, action: empty?.action });
  return children(load.data);
}

const go = (r) => { location.hash = routeHash(r); };
const mono = (s) => h('span', { className: 'mono' }, s);
const small = (s) => h('small', null, s);

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 row count: one read of the list route with count=estimate (planner estimate, exact when
//   small; OB-L2 G2), limit=1, same read permission as the list. A failed read shows '—', never blocks the table.
function RowCount({ listId }) {
  const { locale } = useCtx();
  const [load] = useLoad(() => (listId ? call(listId, { count: 'estimate', limit: 1 }).then((out) => out?.meta ?? null, () => null) : Promise.resolve(null)), [listId]);
  if (load.status === 'loading') return h('span', { className: 'oc-hint' }, '…');
  const c = countCell(locale, load.data, (n) => num(n, { locale: intlLocale(locale) }));
  return h('span', { className: c.kind === 'exact' ? 'mono' : 'mono oc-hint', title: c.title }, c.text);
}

// ---- o2 Collections ---------------------------------------------------------------------------------------------------------
function Collections({ route }) {
  const { t, perms } = useCtx();
  const [load, reload] = useLoad(async () => {
    const [ents, scr, routes] = await Promise.all([call('core.meta.entities'), call('core.meta.screens').catch(() => ({ screens: [] })), client.routes()]);
    return { entities: ents.entities, screens: scr.screens, routes };
  }, []);
  const q = route.q ?? '';
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('col.title')), h('div', { className: 'oc-find' }, h(Search, { value: q, onChange: (v) => go({ page: 'collections', q: v }), placeholder: t('col.find'), label: t('col.find') }))),
    h('p', { className: 'oc-hint' }, t('col.hint')),
    h(Block, { load, reload, isEmpty: (d) => d.entities.length === 0, empty: { title: t('col.empty'), desc: t('col.emptyHint') } }, (d) => {
      const rows = collectionRows(d.entities, d.screens, d.routes, q);
      return h('div', { className: 'oc-card' }, h('table', { className: 'oc-tb oc-cards' },
        h('thead', null, h('tr', null, ['collection', 'module', 'rows', 'fields', 'lifecycle', 'perm', 'http', 'open'].map((k) => h('th', { key: k }, t(`col.h.${k}`))))),
        h('tbody', null, rows.map((r) => h('tr', { key: r.key },
          h('td', { 'data-l': t('col.h.collection') }, h('b', null, r.label), small(mono(r.key))),
          h('td', { 'data-l': t('col.h.module') }, r.module),
          h('td', { 'data-l': t('col.h.rows') }, h(RowCount, { listId: r.http ? d.entities.find((e) => e.key === r.key)?.actions?.list : null })),
          h('td', { 'data-l': t('col.h.fields') }, String(r.fields.length), small(r.fields.join(', '))),
          h('td', { 'data-l': t('col.h.lifecycle') }, r.lifecycle),
          h('td', { 'data-l': t('col.h.perm') }, mono(r.read), ' / ', mono(r.write)),
          h('td', { 'data-l': t('col.h.http') }, r.http ? mono(r.http) : '—'),
          h('td', { className: 'oc-acts' },
            r.screen ? h(Btn, { size: 'sm', tone: 'primary', onClick: () => go({ page: 'collection', entity: r.key, tab: 'records', view: 'list' }) }, t('records'))
              : h(Locked, { label: t('records'), why: t('rec.noScreen'), how: t('rec.noScreenHow') }),
            h(Btn, { size: 'sm', onClick: () => go({ page: 'collection', entity: r.key, tab: 'schema' }) }, t('schema')),
            h(Btn, { size: 'sm', onClick: () => go({ page: 'collection', entity: r.key, tab: 'rules' }) }, t('rules'))))))));
    }));
}

// ---- o3 / o4 / o5: one collection ---------------------------------------------------------------------------------------------
function Collection({ route }) {
  const { t, perms } = useCtx();
  const [load, reload] = useLoad(async () => {
    const [ents, scr, routes] = await Promise.all([call('core.meta.entities'), call('core.meta.screens').catch(() => ({ screens: [] })), client.routes()]);
    const entity = ents.entities.find((e) => e.key === route.entity) ?? null;
    if (!entity) throw Object.assign(new Error(`${route.entity}: not found or you may not read it`), { code: 'NOT_FOUND', status: 404 });
    return { entity, screen: scr.screens.find((s) => s.entity === route.entity || s.key === route.entity) ?? null, routes };
  }, [route.entity]);
  const tab = (k) => h(Chip, { key: k, on: route.tab === k, onClick: () => go({ page: 'collection', entity: route.entity, tab: k, view: 'list' }) }, t(k));
  return h(Block, { load, reload, isEmpty: () => false, perm: null }, (d) => h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, d.entity.label, ' ', h('small', { className: 'mono oc-hint' }, d.entity.key)), tab('records'), tab('schema'), tab('rules')),
    route.tab === 'schema' ? h(Schema, { entity: d.entity, routes: d.routes })
      : route.tab === 'rules' ? (d.entity.access ? h(RulesEditor, { entity: d.entity }) : h(React.Fragment, null, h('div', { className: 'oc-card oc-st' }, h('b', null, t('rr.noAccess')), h('span', { className: 'oc-hint' }, t('rr.noAccessHint', { r: d.entity.permissions?.read ?? '—', w: d.entity.permissions?.write ?? '—' }))), h(Rules, { entity: d.entity }))) // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — per-operation access ⇒ r1…r5
        : d.screen ? h(ScreenRenderer, { meta: d.screen, call, route: { view: route.view ?? 'list', id: route.id, search: route.q ?? '' },
          onRoute: (r) => go({ page: 'collection', entity: route.entity, tab: 'records', view: r.view, id: r.id, q: r.search }) })
          : h(State, { kind: 'empty', title: t('rec.noScreen'), desc: t('rec.noScreenHow') })));
}

function Schema({ entity, routes }) {
  const { t } = useCtx();
  const s = schemaRows(entity, routes);
  // [2026-12-30 07:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — Q4: change an existing collection from its Schema tab (same three steps), only when the server mounts the migration actions
  const change = routes?.['core.migrations.plan'] ? h('div', { className: 'oc-acts', style: { marginBottom: 8 } }, h(Btn, { size: 'sm', onClick: () => go({ page: 'migrations', collection: entity.key }) }, t('mig.change'))) : null;
  const yes = (b) => (b ? t('yes') : '—');
  const fieldTable = (fields) => h('table', { className: 'oc-tb oc-cards' },
    h('thead', null, h('tr', null, ['field', 'kind', 'req', 'limit', 'search', 'list', 'flags'].map((k) => h('th', { key: k }, t(`sch.h.${k}`))))),
    h('tbody', null, fields.map((f) => h('tr', { key: f.name },
      h('td', { 'data-l': t('sch.h.field') }, h('b', null, f.label), small(mono(f.name))), h('td', { 'data-l': t('sch.h.kind') }, f.kind),
      h('td', { 'data-l': t('sch.h.req') }, yes(f.required)), h('td', { 'data-l': t('sch.h.limit') }, f.limit ?? '—'), h('td', { 'data-l': t('sch.h.search') }, yes(f.search)),
      h('td', { 'data-l': t('sch.h.list') }, yes(f.list)), h('td', { 'data-l': t('sch.h.flags') }, f.flags.join(' · ') || '—')))));
  return h(React.Fragment, null, change, h('div', { className: 'oc-grid2' },
    h('div', { className: 'oc-card' }, h('div', { className: 'oc-sec' }, h('h3', null, t('sch.fields')), h(Badge, null, `class ${entity.class}`), h(Badge, null, `lifecycle ${entity.lifecycle ?? '—'}`)),
      fieldTable(s.fields),
      s.extensions.map((x) => h('div', { key: x.app }, h('div', { className: 'oc-sec' }, h('h3', null, t('sch.ext', { app: x.app }))), fieldTable(schemaRows({ fields: x.fields }, routes).fields))),
      h('div', { className: 'oc-sec oc-foot' }, h('span', { className: 'oc-hint' }, t('sch.readOnly')))),
    h('div', { className: 'oc-card' }, h('div', { className: 'oc-sec' }, h('h3', null, t('sch.actions'))),
      h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['verb', 'action', 'http'].map((k) => h('th', { key: k }, t(`sch.h.${k}`))))),
        h('tbody', null, s.actions.map((a) => h('tr', { key: a.id }, h('td', { 'data-l': t('sch.h.verb') }, a.verb), h('td', { 'data-l': t('sch.h.action') }, mono(a.id)),
          h('td', { 'data-l': t('sch.h.http') }, a.route ? mono(a.route) : h('span', { className: 'oc-hint' }, t('sch.notCallable'))))))),
      h('div', { className: 'oc-sec oc-foot' }, h('span', { className: 'oc-hint' }, t('sch.routesFrom'))))));
}

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o5 one column per role (core.roles.effective, users:write, read only) next to "You";
//   without that route (older core, or not mounted) it stays the "You" column and says why
function Rules({ entity }) {
  const { t, perms } = useCtx();
  const rows = ruleRows(entity, perms);
  const [load] = useLoad(async () => {
    const routes = await client.routes();
    if (!routes['core.roles.effective']) return null;
    return call('core.roles.effective').then((out) => out?.roles ?? null, () => null);
  }, [entity.key]);
  const roles = load.status === 'done' ? load.data : null;
  const rc = roles ? roleColumns(entity, roles) : null;
  const mark = (c) => (c.cell === 'yes' ? h('span', { className: 'oc-yes' }, '✓') : c.cell === 'denied' ? h('span', { className: 'oc-no', title: t('rul.denied', { by: c.deniedBy }) }, '✗', small(c.deniedBy))
    : c.cell === 'na' ? '—' : h('span', { className: 'oc-no' }, '✗'));
  return h('div', { className: 'oc-card' }, h('div', { className: 'oc-sec' }, h('h3', null, t('rul.who'))),
    h('div', { className: 'oc-scroll' }, h('table', { className: 'oc-tb oc-cards' },
      h('thead', null, h('tr', null, h('th', null, t('rul.h.action')), h('th', null, t('rul.h.needs')), h('th', { className: 'oc-cc' }, t('rul.h.you')),
        ...(rc ? rc.cols.map((c) => h('th', { key: c.key, className: 'oc-cc', title: c.key }, c.label, c.admin ? ' ' : null, c.admin ? small('admin') : null)) : []))),
      h('tbody', null, rows.map((r, i) => h('tr', { key: r.id }, h('td', { 'data-l': t('rul.h.action') }, h('b', null, r.verb), small(mono(r.id))), h('td', { 'data-l': t('rul.h.needs') }, mono(r.needs)),
        h('td', { className: 'oc-cc', 'data-l': t('rul.h.you') }, r.you ? h('span', { className: 'oc-yes' }, '✓') : h('span', { className: 'oc-no' }, '✗')),
        ...(rc ? rc.cols.map((c) => h('td', { key: c.key, className: 'oc-cc', 'data-l': c.label }, mark(rc.rows[i].by[c.key] ?? { cell: 'no' }))) : [])))))),
    h('div', { className: 'oc-sec oc-foot' }, h('span', { className: 'oc-hint' }, t('rul.isolation'))),
    load.status === 'loading' ? null : h('div', { className: 'oc-sec oc-foot' }, h('span', { className: 'oc-hint' }, t(rc ? 'rul.rolesFrom' : 'rul.roles'))));
}


// [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — r1…r5 of docs/ui/CONSOLE-RULES.md: read view first (operations × roles from core.roles.matrix and the
//   collection's access), "Edit rules…" only with users:write; one role per save (Q3); marks → reason → confirm (before → after, people) → core.roles.update only;
//   VERSION_STALE ⇒ reload; AUTH_STEP_UP_REQUIRED ⇒ password, core.auth.step-up, same save again (L-270); conditions read only (Q5, (B) after 0.9.18).
function RulesEditor({ entity }) {
  const { t, perms, locale, signOut } = useCtx();
  const rows = accessRows(entity);
  const [load, reload] = useLoad(async () => {
    const routes = await client.routes();
    if (!routes['core.roles.matrix']) return { matrix: null };
    return call('core.roles.matrix').then((matrix) => ({ matrix }), (e) => { if (e?.status === 401) throw e; return { matrix: null }; });
  }, [entity.key]);
  const [pick, setPick] = useState(null);
  const [editing, setEditing] = useState(false);
  const [marks, setMarks] = useState({});
  const [detail, setDetail] = useState(null);
  const [sheet, setSheet] = useState(null); // 'choose' | 'confirm'
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [needPw, setNeedPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [result, setResult] = useState(null);
  const matrix = load.status === 'done' ? load.data.matrix : null;
  const cols = matrix ? ruleCols(matrix) : [];
  const custom = cols.filter((c) => !c.system);
  const sel = cols.find((c) => c.key === pick) ?? custom[0] ?? cols[0] ?? null;
  const editLock = !matrix ? lockReason(locale, perms, 'users:write') : !custom.length ? { why: t('rr.noCustom'), how: t('rr.noCustomHint') } : null;
  useEffect(() => {
    if (!editing || !sel || sel.system) { setDetail(null); return undefined; }
    let live = true;
    call('core.roles.get', { key: sel.key }).then((d) => { if (live) setDetail(d); }, (e) => { if (live) setErr(toUiError(e)?.message ?? String(e)); });
    return () => { live = false; };
  }, [editing, sel?.key, sel?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Object.keys(marks).length;
  const plan = sheet && detail ? planChange(locale, entity, detail, marks, reason) : null;
  const choose = (key) => { setPick(key); setMarks({}); setResult(null); };
  const stop = () => { setEditing(false); setMarks({}); setSheet(null); setReason(''); setPassword(''); setNeedPw(false); setErr(null); };
  const save = async () => {
    if (!plan?.input) { setErr(plan?.error ?? t('rr.nothing')); return; }
    setBusy(true); setErr(null);
    const out = await saveRules(call, plan, needPw ? { password } : {});
    setBusy(false);
    if (out.status === 'saved') { setResult({ kind: 'saved', role: sel.label, v: out.role?.version }); stop(); reload(); return; }
    if (out.status === 'needPassword') { setNeedPw(true); setPassword(''); setErr(out.wrongPassword ? t('rr.wrongPw') : t('rr.passwordHint')); return; }
    if (out.status === 'session') { signOut(); return; }
    setSheet(null);
    setResult({ kind: out.status, code: [out.error?.code, out.error?.details?.reason].filter(Boolean).join(' · ') });
  };
  const label = (op) => (op === 'delete' ? t('rr.op.delete') : op);
  const mark = (c) => (c.cell === 'yes' ? h('span', { className: 'oc-yes' }, '✓') : c.cell === 'denied' ? h('span', { className: 'oc-no', title: t('rul.denied', { by: c.deniedBy }) }, '✗', small(c.deniedBy))
    : c.cell === 'na' ? h('span', { className: 'oc-hint' }, '—') : h('span', { className: 'oc-hint' }, '—'));
  const cellOf = (r, c) => {
    const cell = matrix ? ruleCell(matrix, r.needs, c.key) : { cell: r.needs ? (can(perms, r.needs) ? 'yes' : 'no') : 'na' };
    const m = r.needs ? marks[r.needs] : undefined;
    const mine = editing && sel && c.key === sel.key;
    const lock = mine ? cellLock(locale, { col: c, needs: r.needs, cell, rules: detail?.rules, perms }) : null;
    const shown = m === 'add' ? h('span', { className: 'oc-yes' }, '✓', small('add')) : m === 'remove' ? h('span', { className: 'oc-no' }, '—', small('remove')) : mark(cell);
    const cls = `oc-cc oc-rc${sel && c.key === sel.key ? ' sel' : ''}${m ? ' oc-chg' : ''}`;
    if (!mine) return h('td', { key: c.key, className: cls, 'data-l': c.label }, c.system && editing ? '🔒' : shown);
    if (lock || !detail) return h('td', { key: c.key, className: cls, 'data-l': c.label, title: lock?.why }, shown, lock ? small('🔒') : null);
    return h('td', { key: c.key, className: cls, 'data-l': c.label }, h('button', { type: 'button', className: 'oc-cellbtn', 'aria-pressed': !!m, title: lock?.why,
      onClick: () => { setMarks(toggleMark(marks, r.needs, cell)); setResult(null); } }, shown));
  };
  return h(Block, { load, reload, isEmpty: () => false, perm: 'users:write' }, () => h('div', { className: 'oc-grid2 oc-rules-wrap' },
    h('div', { className: 'oc-card' },
      h('div', { className: 'oc-sec' }, h('h3', null, t('rul.who')), h(Badge, null, editing ? t('rr.editing') : t('rr.src')),
        editing ? (n ? h(Badge, { tone: 'warning' }, t('rr.unsaved', { n })) : null)
          : editLock ? h(Locked, { label: t('rr.edit'), why: editLock.why, how: editLock.how }) : h(Btn, { size: 'sm', tone: 'primary', onClick: () => { setEditing(true); setResult(null); } }, t('rr.edit'))),
      cols.length ? h('div', { className: 'oc-sec oc-picks', role: 'group', 'aria-label': t('rr.pick') }, small(t('rr.pick')),
        cols.map((c) => h(Chip, { key: c.key, on: sel?.key === c.key, onClick: () => choose(c.key) }, c.label, c.system ? ' 🔒' : ''))) : null,
      h('div', { className: 'oc-scroll' }, h('table', { className: 'oc-tb oc-cards oc-rules' },
        h('thead', null, h('tr', null, h('th', null, t('rul.h.action')), h('th', null, t('rul.h.needs')),
          ...(matrix ? cols.map((c) => h('th', { key: c.key, className: `oc-cc oc-rc${sel?.key === c.key ? ' sel' : ''}` }, c.label, small(c.system ? 'system' : c.key))) : [h('th', { key: 'you', className: 'oc-cc' }, t('rul.h.you'))]))),
        h('tbody', null, rows.map((r) => h('tr', { key: r.op }, h('td', { 'data-l': t('rul.h.action') }, h('b', null, label(r.op))),
          h('td', { 'data-l': t('rul.h.needs') }, r.needs ? mono(r.needs) : h('span', { className: 'oc-hint' }, t('rr.na'))),
          ...(matrix ? cols.map((c) => cellOf(r, c)) : [cellOf(r, { key: 'you', label: t('rul.h.you'), system: true })])))))),
      h('div', { className: 'oc-sec oc-foot' }, h('span', { className: 'oc-hint' }, editing ? t('rr.lockNote') : t('rr.legend'))),
      editing ? h('div', { className: 'oc-sec oc-foot oc-acts' }, h(Btn, { onClick: stop }, t('cancel')),
        h(Btn, { tone: 'primary', disabled: !n || !detail, onClick: () => { setSheet('choose'); setErr(null); } }, t('rr.review', { n }))) : null),
    h('div', { className: 'oc-page' },
      result ? h('div', { className: 'oc-card oc-st', role: 'status' }, result.kind === 'saved' ? h('b', { className: 'oc-yes' }, t('rr.saved', { r: result.role, v: result.v ?? '?' }))
        : result.kind === 'stale' ? h(React.Fragment, null, h('b', { className: 'oc-no' }, t('rr.stale')), h('span', { className: 'oc-hint' }, t('rr.staleHint')), mono(result.code), h(Btn, { size: 'sm', onClick: () => { setResult(null); reload(); } }, t('rr.reload')))
          : h(React.Fragment, null, h('b', { className: 'oc-no' }, t(result.kind === 'forbidden' ? 'rr.forbidden' : 'st.retry')), h('span', { className: 'oc-hint' }, t('rr.forbiddenHint')), mono(result.code))) : null,
      !matrix ? h('div', { className: 'oc-card oc-st' }, h('b', null, t('rr.readOnly')), h('span', { className: 'oc-hint' }, t('rul.roles'))) : null,
      h('div', { className: 'oc-card oc-st' }, h('b', null, t('rr.place')), sel && !sel.system ? h('span', { className: 'oc-hint' }, `${sel.label}: ${sel.holders}`) : null, h('span', { className: 'oc-hint' }, t('rr.placeHint'))),
      h('div', { className: 'oc-card oc-st' }, h('b', null, t('rr.cond')), h(Badge, null, t('rr.condBadge')), h('span', { className: 'oc-hint' }, t('rr.condHint'))),
      h('div', { className: 'oc-card oc-st' }, h('b', null, t('rr.iso')), h(Badge, { tone: 'success' }, t('rr.isoOn')), h('span', { className: 'oc-hint' }, t('rul.isolation')))),
    h(Sheet, { open: !!sheet, busy, error: err, onClose: () => setSheet(null),
      title: sel ? t(sheet === 'confirm' ? 'rr.confirm' : 'rr.sheet', { r: sel.label }) : '',
      footer: sheet === 'confirm'
        ? h(React.Fragment, null, h(Btn, { onClick: () => { setSheet('choose'); setErr(null); }, disabled: busy }, t('rr.back')), h(Btn, { tone: 'primary', busy, onClick: save }, t('rr.save', { n })))
        : h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
          h(Btn, { tone: 'primary', onClick: () => { if (plan?.input) { setSheet('confirm'); setErr(null); } else setErr(plan?.error ?? t('rr.nothing')); } }, t('rr.review', { n }))) },
      h('p', { className: 'oc-hint' }, sheet === 'confirm' ? h(React.Fragment, null, t('rr.stepChoose'), ' · ', h('b', null, t('rr.stepConfirm'))) : h(React.Fragment, null, h('b', null, t('rr.stepChoose')), ' · ', t('rr.stepConfirm'))),
      sheet === 'confirm' && plan?.changes ? h('div', { className: 'oc-diff' }, h('b', null, t('rr.before')), h('span'), h('b', null, t('rr.after')),
        plan.changes.flatMap((c) => [h('span', { key: `${c.permission}-b` }, `${c.ops.join(' · ') || c.permission}: ${c.change === 'add' ? '—' : '✓'}`), h('span', { key: `${c.permission}-a` }, '→'),
          h('span', { key: `${c.permission}-c`, className: c.change === 'add' ? 'oc-yes' : 'oc-no' }, `${c.ops.join(' · ') || c.permission}: ${c.change === 'add' ? '✓' : '—'}`)])) : null,
      sheet === 'choose' ? h('ul', { className: 'oc-changes' }, Object.entries(marks).map(([p, m]) => h('li', { key: p, className: m === 'add' ? 'oc-yes' : 'oc-no' }, m === 'add' ? '＋ ' : '－ ', t(m === 'add' ? 'rr.grant' : 'rr.revoke', { p })))) : null,
      sheet === 'confirm' && sel ? h('p', { className: 'oc-warn' }, t('rr.people', { n: sel.holders })) : null,
      sheet === 'confirm' && marks[entity.access?.delete] ? h('p', { className: 'oc-hint' }, t('rr.archive')) : null,
      h('label', { className: 'oc-field' }, t('rr.reason'), h('textarea', { value: reason, rows: 3, maxLength: 500, readOnly: sheet === 'confirm', onChange: (e) => setReason(e.target.value) })),
      needPw && sheet === 'confirm' ? h('label', { className: 'oc-field' }, t('rr.password'), h('input', { type: 'password', autoComplete: 'current-password', value: password, onChange: (e) => setPassword(e.target.value) })) : null,
      sel ? h('p', { className: 'oc-hint' }, t('rr.via', { r: sel.key, v: detail?.version ?? sel.version ?? '?' })) : null)));
}

// ---- o6 Modules ---------------------------------------------------------------------------------------------------------------
function Modules() {
  const { t, perms, locale } = useCtx();
  const [load, reload] = useLoad(() => call('core.module.list'), []);
  const [sheet, setSheet] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const open = (m) => { setSheet(m); setReason(''); setErr(null); };
  const save = async () => {
    if (reason.trim().length < 3) { setErr(t('mod.reasonShort')); return; }
    setBusy(true); setErr(null);
    try { await call(sheet.enabled ? 'core.module.disable' : 'core.module.enable', { key: sheet.key, reason: reason.trim() }); setSheet(null); reload(); }
    catch (e) { setErr(toUiError(e)?.message ?? String(e)); } finally { setBusy(false); }
  };
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('mod.title'))),
    h('p', { className: 'oc-hint' }, t('mod.hint')),
    // [2026-12-31 12:47 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — a server whose only modules failed to load is not "empty": the not-loaded rows show
    h(Block, { load, reload, perm: 'conformance:read', isEmpty: (d) => d.modules.length === 0 && !d.notLoaded?.length }, (d) => h('div', { className: 'oc-card' },
      h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['module', 'source', 'code', 'installed', 'state', 'tenant'].map((k) => h('th', { key: k }, t(`mod.h.${k}`))), h('th', null))),
        h('tbody', null, moduleRows(locale, d.modules, perms).map((m) => h('tr', { key: m.key },
          h('td', { 'data-l': t('mod.h.module') }, h('b', null, m.label), small(mono(m.key))),
          // [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — Source: static, or packed with its short digest and lock date; an older core says it does not know
          h('td', { 'data-l': t('mod.h.source') }, m.source === 'artifact' ? h(React.Fragment, null, h(Badge, { tone: 'info' }, t('mod.packed')), small(mono(`${m.digest ?? '—'}${m.lockedAt ? ` · ${t('mod.lock', { d: when(m.lockedAt, locale) })}` : ''}`)))
            : m.source === 'static' ? h(Badge, null, t('mod.static')) : h('span', { title: t('mod.noSourceHint') }, h(Badge, null, t('mod.noSource')))),
          h('td', { 'data-l': t('mod.h.code') }, m.version), h('td', { 'data-l': t('mod.h.installed') }, m.installed),
          h('td', { 'data-l': t('mod.h.state') }, m.registry, ' ', m.health ? h(Badge, { tone: m.health === 'ok' ? 'success' : 'danger' }, t(m.health === 'ok' ? 'mod.healthy' : 'mod.unhealthy')) : null,
            m.healthDetail ? small(m.healthDetail) : null,
            m.degraded.length ? h(React.Fragment, null, ' ', h(Badge, { tone: 'warning' }, t('mod.degraded')), m.degraded.map((w) => h('small', { key: w }, w))) : null),
          h('td', { 'data-l': t('mod.h.tenant') }, h(Badge, { tone: m.enabled ? 'success' : 'warning' }, t(m.enabled ? 'mod.on' : 'mod.off')), m.required ? ' ' : null, m.required ? h(Badge, null, t('mod.required')) : null),
          h('td', { className: 'oc-acts' }, m.lock ? h(Locked, { label: t(m.enabled ? 'mod.disable' : 'mod.enable'), why: m.lock.why, how: m.lock.how })
            : h(Btn, { size: 'sm', tone: m.enabled ? 'danger' : 'primary', onClick: () => open(m) }, t(m.enabled ? 'mod.disable' : 'mod.enable'))))),
          // [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — modules the server did not load at start: the reason under "not loaded" and how to fix it; no tenant switch (nothing runs)
          notLoadedRows(locale, d.notLoaded).map((x) => h('tr', { key: `nl:${x.key}`, className: 'oc-notloaded' },
            h('td', { 'data-l': t('mod.h.module') }, h('b', null, x.key), small(mono(x.key))),
            h('td', { 'data-l': t('mod.h.source') }, x.source === 'artifact' ? h(React.Fragment, null, h(Badge, { tone: 'info' }, t('mod.packed')), x.digest ? small(mono(x.digest)) : null) : h(Badge, null, t('mod.static'))),
            h('td', { 'data-l': t('mod.h.code') }, '—'), h('td', { 'data-l': t('mod.h.installed') }, x.version ?? '—'),
            h('td', { 'data-l': t('mod.h.state') }, h(Badge, { tone: 'danger' }, t('mod.notLoaded')), small(x.reason), small(x.fix)),
            h('td', { 'data-l': t('mod.h.tenant') }, '—'), h('td', null))))),
        d.notLoaded?.length ? h('p', { className: 'oc-hint' }, t('mod.notLoadedHint')) : null)),
    h(Sheet, { open: !!sheet, title: sheet ? t(sheet.enabled ? 'mod.sheetDisable' : 'mod.sheetEnable', { m: sheet.label }) : '', onClose: () => setSheet(null), busy, error: err,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')), h(Btn, { tone: sheet?.enabled ? 'danger' : 'primary', busy, onClick: save }, sheet ? t(sheet.enabled ? 'mod.disable' : 'mod.enable').replace('…', '') : '')) },
      h('label', { className: 'oc-field' }, t('mod.reason'), h('textarea', { value: reason, onChange: (e) => setReason(e.target.value), rows: 3, maxLength: 500 }))));
}

// [2026-12-29 11:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs and p3 Events (docs/ui/CONSOLE-OPS.md, approved 2026-12-29, Q6 first). Read core.jobs.list / core.events.status;
//   "Run now" / "Replay" call core.jobs.run / core.events.replay only after the confirmation box, with one Idempotency-Key per opened sheet (a retry in the sheet runs once).
//   The console mounts none of these: an app that does not mount JOBS_ACTIONS / EVENTS_ACTIONS gets a screen that says how; the server decides every call.
const when = (iso, locale) => (iso ? dateTime(iso, { locale: intlLocale(locale) }) : '—');
const newKey = () => globalThis.crypto.randomUUID();

/** Loads routes once, then the read action when the caller may use it; `gate` = 'ok' | 'denied' | 'absent'. */
function useOps(readId, perm, input) {
  const { perms } = useCtx();
  return useLoad(async () => {
    const routes = await client.routes();
    const gate = opsAvailability(routes, perms, readId, perm);
    return { routes, gate, data: gate === 'ok' ? await call(readId, input) : null };
  }, [readId, perms]);
}

function OpsGate({ load, readId, perm, reload, isEmpty, empty, children }) {
  const { t, locale } = useCtx();
  if (load.status === 'done' && load.data.gate === 'denied') return h(State, { kind: 'denied', title: t('st.denied'), desc: t('st.deniedHint', { p: perm }) });
  if (load.status === 'done' && load.data.gate === 'absent') { const l = notMountedLock(locale, readId); return h(State, { kind: 'empty', title: t('na.title'), desc: `${l.why} ${l.how}` }); }
  return h(Block, { load, reload, perm, isEmpty: (d) => isEmpty(d.data), empty }, (d) => children(d));
}

function Confirm({ checked, onChange }) {
  const { t } = useCtx();
  return h('label', { className: 'oc-check' }, h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }), ' ', t('ops.confirm'));
}

function Jobs() {
  const { t, perms, locale } = useCtx();
  const [load, reload] = useOps('core.jobs.list', 'documents:read');
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  // [2026-12-30 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — one sheet state for both writes: { kind: 'run' | 'cancel', … }; Run now leaves a line with the event id and "Cancel this run…"
  const [done, setDone] = useState(null);
  const open = (r) => { setSheet({ kind: 'run', id: r.id, label: r.label, key: newKey(), confirmed: false }); setErr(null); };
  const openCancel = (r, eventId = '') => { setSheet({ kind: 'cancel', id: r.id, label: r.label, eventId, slot: '', key: newKey(), confirmed: false }); setErr(null); };
  const save = async () => {
    const req = runRequest(sheet);
    if (!req) return;
    setBusy(true); setErr(null);
    try { const out = await client.call(req.action, req.input, { idempotencyKey: req.idempotencyKey }); setDone({ id: sheet.id, label: sheet.label, eventId: out?.eventId ?? null, cancelled: false }); setSheet(null); reload(); }
    catch (e) { setErr(toUiError(e)?.message ?? String(e)); } finally { setBusy(false); }
  };
  const cancelCheck = sheet?.kind === 'cancel' ? cancelRequest(locale, sheet) : { error: null, request: null };
  const saveCancel = async () => {
    const req = cancelCheck.request;
    if (!req) return;
    setBusy(true); setErr(null);
    try { const out = await client.call(req.action, req.input, { idempotencyKey: req.idempotencyKey }); setDone({ id: sheet.id, label: sheet.label, eventId: out?.eventId ?? null, cancelled: true }); setSheet(null); reload(); }
    catch (e) { setErr(cancelError(locale, e)); } finally { setBusy(false); }
  };
  const setC = (k) => (e) => setSheet({ ...sheet, [k]: e.target.value });
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('job.title'))), h('p', { className: 'oc-hint' }, t('job.hint')),
    done ? h('p', { className: 'oc-hint oc-acts', role: 'status' }, done.cancelled ? t('job.cancelled', { e: done.eventId, j: done.label }) : t('job.ran', { e: done.eventId, j: done.label }),
      !done.cancelled && done.eventId && load.status === 'done' && load.data.routes?.['core.jobs.cancel'] && can(perms, 'settings:write')
        ? h(Btn, { size: 'sm', tone: 'danger', onClick: () => openCancel(done, done.eventId) }, t('job.cancelThis')) : null) : null,
    h(OpsGate, { load, reload, readId: 'core.jobs.list', perm: 'documents:read', isEmpty: (d) => d.items.length === 0, empty: { title: t('job.empty'), desc: t('job.emptyHint') } }, (d) => h('div', { className: 'oc-card' },
      h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['job', 'kind', 'every', 'pending', 'retry', 'dead', 'last', 'error'].map((k) => h('th', { key: k }, t(`job.h.${k}`))), h('th', null))),
        h('tbody', null, jobRows(locale, d.data.items, perms, d.routes).map((r) => h('tr', { key: r.id },
          h('td', { 'data-l': t('job.h.job') }, h('b', null, r.label), small(mono(r.id))),
          h('td', { 'data-l': t('job.h.kind') }, h(Badge, null, t(r.kind === 'schedule' ? 'job.schedule' : 'job.job'))),
          h('td', { 'data-l': t('job.h.every') }, r.every),
          h('td', { 'data-l': t('job.h.pending') }, mono(num(r.pending, { locale: intlLocale(locale) }))),
          h('td', { 'data-l': t('job.h.retry') }, r.retry ? h(Badge, { tone: 'warning' }, num(r.retry, { locale: intlLocale(locale) })) : mono('0')),
          h('td', { 'data-l': t('job.h.dead') }, r.dead ? h(DeadBadge, { n: r.dead, consumer: r.id }) : mono('0')), // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — the badge opens the Dead tab filtered to this job
          h('td', { 'data-l': t('job.h.last') }, when(r.lastDoneAt, locale)),
          h('td', { 'data-l': t('job.h.error') }, r.lastError ? small(r.lastError) : '—'),
          h('td', { className: 'oc-acts' }, !r.run ? h('span', { className: 'oc-hint', title: t('job.byEnqueue') }, '—')
            : r.run.lock ? h(Locked, { label: t('job.run'), why: r.run.lock.why, how: r.run.lock.how })
              : h(Btn, { size: 'sm', tone: 'primary', onClick: () => open(r) }, t('job.run')),
            !r.cancel ? null : r.cancel.lock ? h(Locked, { label: t('job.cancel'), why: r.cancel.lock.why, how: r.cancel.lock.how })
              : h(Btn, { size: 'sm', tone: 'danger', onClick: () => openCancel(r) }, t('job.cancel'))))))))),
    h(Sheet, { open: sheet?.kind === 'cancel', title: sheet?.kind === 'cancel' ? t('job.cancelSheet', { j: sheet.label }) : '', onClose: () => setSheet(null), busy, error: err ?? cancelCheck.error,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
        h(Btn, { tone: 'danger', busy, disabled: !cancelCheck.request, onClick: saveCancel }, t('job.cancelDo'))) },
      sheet?.kind === 'cancel' ? h(React.Fragment, null, h('p', null, t('job.cancelBody')), h('p', { className: 'oc-hint' }, t('job.whichHint')),
        h('label', { className: 'oc-field' }, t('job.byEvent'), h('input', { value: sheet.eventId, onChange: setC('eventId'), spellCheck: false })),
        h('label', { className: 'oc-field' }, t('job.bySlot'), h('input', { value: sheet.slot, onChange: setC('slot'), placeholder: 'YYYY-MM-DDTHH:MM' })),
        h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) })) : null),
    h(Sheet, { open: sheet?.kind === 'run', title: sheet?.kind === 'run' ? t('job.runSheet', { j: sheet.label }) : '', onClose: () => setSheet(null), busy, error: err,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
        h(Btn, { tone: 'primary', busy, disabled: !runRequest(sheet), onClick: save }, t('job.run').replace('…', ''))) },
      sheet?.kind === 'run' ? h('p', null, t('job.runBody', { j: sheet.id })) : null,
      sheet?.kind === 'run' ? h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) }) : null));
}

// [2026-12-29 12:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p3 Live chip: the signed-in person's notification stream, read with fetch + Bearer (EventSource cannot send one), resumed with
//   Last-Event-ID; "end reconnect" or a dropped connection ⇒ try again with back-off; reset ⇒ reload the receiver counts; 404 ⇒ the chip says how to mount it.
function LiveChip({ onReload }) {
  const { locale } = useCtx();
  const [s, setS] = useState(liveStart);
  useEffect(() => {
    let stop = false; let ctl = null; let timer = null; let tries = 0; let cur = liveStart();
    const set = (x) => { cur = liveStep(cur, x); setS(cur); if (cur.reload) { cur = { ...cur, reload: false }; onReload?.(); } };
    const again = () => { if (stop || cur.status === 'off') return; timer = setTimeout(open, retryDelay(tries)); tries += 1; };
    async function open() {
      if (stop) return;
      ctl = new AbortController();
      try {
        const r = await fetch('/api/v1/notifications/stream', { headers: streamHeaders(client.token(), cur.cursor), credentials: 'same-origin', signal: ctl.signal });
        set({ http: r.status });
        if (r.status !== 200 || !r.body) { again(); return; }
        const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { value, done } = await rd.read();
          if (done) break;
          const p = parseSse(buf + dec.decode(value, { stream: true })); buf = p.rest;
          for (const e of p.events) { set(e); if (e.event === 'ready') tries = 0; }
        }
        set({ closed: true });
      } catch (e) { if (!stop) set({ error: 'network' }); }
      again();
    }
    open();
    return () => { stop = true; clearTimeout(timer); ctl?.abort(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const c = liveChip(locale, s);
  return h('span', { title: c.title, 'aria-live': 'polite' }, h(Badge, { tone: c.tone ?? undefined }, c.text));
}

// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — "dead N": a link to the Dead tab filtered to that receiver
function DeadBadge({ n, consumer }) {
  const { t, locale } = useCtx();
  const c = num(n, { locale: intlLocale(locale) });
  return h('a', { href: deadHref(consumer), className: 'oc-dead', title: t('dead.open', { n: c, c: consumer }), 'aria-label': t('dead.open', { n: c, c: consumer }) }, h(Badge, { tone: 'danger' }, c));
}

/** Why Replay is locked for this caller on this server, or null. */
function replayLockOf(t, locale, perms, routes) {
  if (!routes?.['core.events.replay']) return can(perms, 'settings:write') ? notMountedLock(locale, 'core.events.replay') : { why: t('lock.perm', { p: 'settings:write' }), how: t('lock.permHow') };
  return can(perms, 'settings:write') ? null : { why: t('lock.perm', { p: 'settings:write' }), how: t('lock.permHow') };
}

// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b: core.events.dead, filtered by receiver (in the URL), 50 per page with "Load 50 more", Details sheet (whole last error, never the payload), "Replay this receiver…"
function DeadList({ route, onReplay }) {
  const { t, perms, locale } = useCtx();
  const consumer = route.consumer ?? null;
  const [load, reload] = useLoad(async () => {
    const routes = await client.routes();
    const gate = opsAvailability(routes, perms, 'core.events.dead', 'reports:read');
    return { routes, gate, data: gate === 'ok' ? await call('core.events.dead', consumer ? { consumer } : {}) : null };
  }, [consumer, perms]);
  const [more, setMore] = useState({ items: [], next: undefined, busy: false, err: null });
  const [open, setOpen] = useState(null);
  useEffect(() => { setMore({ items: [], next: undefined, busy: false, err: null }); setOpen(null); }, [load]);
  const first = load.status === 'done' ? load.data.data : null;
  const next = more.next === undefined ? first?.nextCursor ?? null : more.next;
  const loadMore = async () => {
    setMore((m) => ({ ...m, busy: true, err: null }));
    try { const out = await call('core.events.dead', { ...(consumer ? { consumer } : {}), cursor: next }); setMore((m) => ({ items: [...m.items, ...out.items], next: out.nextCursor, busy: false, err: null })); }
    catch (e) { setMore((m) => ({ ...m, busy: false, err: toUiError(e)?.message ?? String(e) })); }
  };
  const lock = load.status === 'done' ? replayLockOf(t, locale, perms, load.data.routes) : null;
  const filter = h('div', { className: 'oc-acts', style: { marginBottom: 8 } },
    consumer ? h(Chip, { on: true, onClick: () => go({ page: 'events', tab: 'dead' }) }, t('dead.filter', { c: consumer }), ' ×') : h('span', { className: 'oc-hint' }, t('dead.all')));
  return h(React.Fragment, null, h('p', { className: 'oc-hint' }, t('dead.hint')), filter,
    h(OpsGate, { load, reload, readId: 'core.events.dead', perm: 'reports:read', isEmpty: (d) => d.items.length === 0,
      empty: { title: consumer ? t('dead.emptyOne', { c: consumer }) : t('dead.empty'), desc: t('dead.emptyHint') } }, (d) => {
      const rows = deadRows(locale, [...d.data.items, ...more.items]);
      return h('div', { className: 'oc-card' },
        h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['at', 'consumer', 'type', 'subject', 'attempts', 'error'].map((k) => h('th', { key: k }, t(`dead.h.${k}`))), h('th', null))),
          h('tbody', null, rows.map((r) => h('tr', { key: r.key },
            h('td', { 'data-l': t('dead.h.at') }, r.deadAt ? when(r.deadAt, locale) : small(r.at)),
            h('td', { 'data-l': t('dead.h.consumer') }, mono(r.consumer)),
            h('td', { 'data-l': t('dead.h.type') }, mono(r.type), small(mono(r.eventId))),
            h('td', { 'data-l': t('dead.h.subject') }, mono(r.subject)),
            h('td', { 'data-l': t('dead.h.attempts') }, mono(num(r.attempts, { locale: intlLocale(locale) }))),
            h('td', { 'data-l': t('dead.h.error') }, r.errorShort ? small(r.errorShort) : '—'),
            h('td', { className: 'oc-acts' }, h(Btn, { size: 'sm', onClick: () => setOpen(r) }, t('dead.details'))))))),
        h('div', { className: 'oc-sec oc-foot oc-acts' }, next ? h(Btn, { size: 'sm', busy: more.busy, onClick: loadMore }, t('dead.more')) : h('span', { className: 'oc-hint' }, t('dead.end')),
          more.err ? h('span', { className: 'oc-err', role: 'alert' }, more.err) : null));
    }),
    h(Sheet, { open: !!open, title: t('dead.sheet'), onClose: () => setOpen(null),
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setOpen(null) }, t('close')),
        open ? (lock ? h(Locked, { label: t('dead.replay'), why: lock.why, how: lock.how }) : h(Btn, { tone: 'danger', onClick: () => { const c = open.consumer; setOpen(null); onReplay(c); } }, t('dead.replay'))) : null) },
      open ? h('table', { className: 'oc-tb' }, h('tbody', null,
        [['dead.h.consumer', mono(open.consumer)], ['dead.h.type', mono(open.type)], ['dead.event', mono(open.eventId)], ['dead.h.subject', mono(open.subject)],
          ['dead.h.attempts', mono(String(open.attempts))], ['dead.h.at', open.deadAt ? when(open.deadAt, locale) : open.at], ['dead.h.error', open.error ? h('pre', { className: 'mono oc-pre' }, open.error) : '—']]
          .map(([k, v]) => h('tr', { key: k }, h('th', null, t(k)), h('td', null, v))))) : null,
      open ? h('p', { className: 'oc-hint' }, t('dead.noPayload')) : null));
}

// [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c: core.events.recent, page one polled every RECENT_POLL_MS (no stream contract, owner option B). The poll stops on Pause, while the browser tab is
//   hidden, and after an error (Retry runs it again); older pages come from "Load 50 more" and are not polled. The type filter lives in the URL.
function RecentList({ route }) {
  const { t, perms, locale } = useCtx();
  const type = route.type ?? null;
  const [load, reload] = useLoad(async () => {
    const routes = await client.routes();
    const gate = opsAvailability(routes, perms, 'core.events.recent', 'reports:read');
    return { routes, gate, data: gate === 'ok' ? await call('core.events.recent', type ? { type } : {}) : null };
  }, [type, perms]);
  const [fresh, setFresh] = useState(null);
  const [at, setAt] = useState(null);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(null);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [tick, setTick] = useState(0);
  const [more, setMore] = useState({ items: [], next: undefined, busy: false, err: null });
  useEffect(() => { setFresh(null); setFailed(null); setAt(load.status === 'done' ? new Date() : null); setMore({ items: [], next: undefined, busy: false, err: null }); }, [load]);
  useEffect(() => { const on = () => setHidden(document.hidden); document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, []);
  const ready = load.status === 'done' && load.data.gate === 'ok';
  useEffect(() => {
    if (!ready || paused || failed || hidden) return undefined;
    let stop = false;
    const id = setTimeout(async () => {
      try { const out = await call('core.events.recent', type ? { type } : {}); if (!stop) { setFresh(out); setAt(new Date()); setTick((n) => n + 1); } }
      catch (e) { if (!stop) setFailed(e); }
    }, RECENT_POLL_MS);
    return () => { stop = true; clearTimeout(id); };
  }, [ready, paused, failed, hidden, type, tick, load]);
  const base = load.status === 'done' ? load.data.data : null;
  const next = more.next === undefined ? base?.nextCursor ?? null : more.next;
  const loadMore = async () => {
    setMore((m) => ({ ...m, busy: true, err: null }));
    try { const out = await call('core.events.recent', { ...(type ? { type } : {}), cursor: next }); setMore((m) => ({ items: [...m.items, ...out.items], next: out.nextCursor, busy: false, err: null })); }
    catch (e) { setMore((m) => ({ ...m, busy: false, err: toUiError(e)?.message ?? String(e) })); }
  };
  const ps = pollState(paused, !!failed, hidden);
  const fe = failed ? toUiError(failed) : null;
  // [2026-12-30 08:04 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — "updated at" goes through the shared web-shell dateTime formatter (R-STD-I18N-10)
  const bar = h('div', { className: 'oc-acts oc-poll', style: { marginBottom: 8 } },
    type ? h(Chip, { on: true, onClick: () => go({ page: 'events', tab: 'recent' }) }, t('recent.filter', { t: type }), ' ×') : h('span', { className: 'oc-hint' }, t('recent.all')),
    ready ? h('span', { className: 'oc-hint', role: 'status', 'data-poll': ps }, t(`recent.${ps}`), at ? ` · ${t('recent.updated', { t: dateTime(at, { locale: intlLocale(locale) }) })}` : '') : null,
    ready && !failed ? h(Btn, { tone: paused ? 'primary' : undefined, onClick: () => setPaused(!paused), 'aria-pressed': paused }, paused ? t('recent.resume') : t('recent.pause')) : null);
  return h(React.Fragment, null, h('p', { className: 'oc-hint' }, t('recent.hint')), bar,
    failed ? h(State, { kind: 'error', error: fe ?? undefined, action: h(Btn, { onClick: () => { setFailed(null); setTick((n) => n + 1); } }, t('st.retry')) }) : null,
    h(OpsGate, { load, reload, readId: 'core.events.recent', perm: 'reports:read', isEmpty: (d) => d.items.length === 0,
      empty: { title: type ? t('recent.emptyOne', { t: type }) : t('recent.empty'), desc: t('recent.emptyHint') } }, (d) => {
      const rows = recentRows(locale, (fresh ?? d.data).items, more.items);
      const n = (x) => num(x, { locale: intlLocale(locale) });
      return h('div', { className: 'oc-card' },
        h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['at', 'type', 'subject', 'source', 'actor', 'deliveries'].map((k) => h('th', { key: k }, t(`recent.h.${k}`))))),
          h('tbody', null, rows.map((r) => h('tr', { key: r.eventId },
            h('td', { 'data-l': t('recent.h.at') }, when(r.occurredAt, locale)),
            h('td', { 'data-l': t('recent.h.type') }, type ? mono(r.type) : h('a', { href: routeHash({ page: 'events', tab: 'recent', type: r.type }), title: t('recent.byType', { t: r.type }) }, mono(r.type)), small(mono(r.eventId))),
            h('td', { 'data-l': t('recent.h.subject') }, mono(r.subject)),
            h('td', { 'data-l': t('recent.h.source') }, mono(r.source)),
            h('td', { 'data-l': t('recent.h.actor') }, mono(r.actor)),
            h('td', { 'data-l': t('recent.h.deliveries') }, r.total === 0 ? small(t('recent.none')) : h('span', { className: 'oc-acts' },
              r.d.pending ? h(Badge, { tone: 'warning' }, t('recent.pending', { n: n(r.d.pending) })) : null,
              r.d.done ? h(Badge, null, t('recent.done', { n: n(r.d.done) })) : null,
              r.d.dead ? h('a', { href: deadHref(), className: 'oc-dead' }, h(Badge, { tone: 'danger' }, t('recent.dead', { n: n(r.d.dead) }))) : null,
              r.d.skipped ? h(Badge, null, t('recent.skipped', { n: n(r.d.skipped) })) : null)))))),
        h('div', { className: 'oc-sec oc-foot oc-acts' }, next ? h(Btn, { size: 'sm', busy: more.busy, onClick: loadMore }, t('dead.more')) : h('span', { className: 'oc-hint' }, t('dead.end')),
          more.err ? h('span', { className: 'oc-err', role: 'alert' }, more.err) : null));
    }));
}

function Events({ route }) {
  const { t, perms, locale } = useCtx();
  const dead = route?.tab === 'dead'; const recent = route?.tab === 'recent'; // [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — tabs: receivers (#/events) · dead (#/events?tab=dead&consumer=)
  const [load, reload] = useOps('core.events.status', 'reports:read');
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const open = (c) => { setSheet({ consumer: c, from: '', to: '', type: '', subject: '', key: newKey(), confirmed: false }); setErr(null); setDone(null); };
  const set = (k) => (e) => setSheet({ ...sheet, [k]: e.target.value });
  const check = sheet ? replayRequest(locale, sheet) : { error: null, request: null };
  const save = async () => {
    if (check.error) { setErr(check.error); return; }
    if (!check.request) return;
    setBusy(true); setErr(null);
    try { const out = await client.call(check.request.action, check.request.input, { idempotencyKey: check.request.idempotencyKey }); setSheet(null); setDone(t('evt.replayed', { n: num(out?.replayed ?? 0, { locale: intlLocale(locale) }) })); reload(); }
    catch (e) { setErr(toUiError(e)?.message ?? String(e)); } finally { setBusy(false); }
  };
  const tabs = h('div', { className: 'oc-tabs', role: 'tablist' }, h(Chip, { on: !dead && !recent, onClick: () => go({ page: 'events' }) }, t('evt.tab.receivers')),
    h(Chip, { on: recent, onClick: () => go({ page: 'events', tab: 'recent' }) }, t('evt.tab.recent')),
    h(Chip, { on: dead, onClick: () => go({ page: 'events', tab: 'dead', ...(route?.consumer ? { consumer: route.consumer } : {}) }) }, t('evt.tab.dead')));
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('evt.title')), h(LiveChip, { onReload: reload })), tabs,
    done ? h('p', { className: 'oc-hint', role: 'status' }, done) : null,
    recent ? h(RecentList, { route }) : dead ? h(DeadList, { route, onReplay: open }) : h(React.Fragment, null, h('p', { className: 'oc-hint' }, t('evt.hint')), h(OpsGate, { load, reload, readId: 'core.events.status', perm: 'reports:read', isEmpty: (d) => consumerRows(d).length === 0, empty: { title: t('evt.empty'), desc: t('evt.emptyHint') } }, (d) => {
      const replayLock = replayLockOf(t, locale, perms, d.routes); // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — one helper for both tabs
      return h('div', { className: 'oc-card' }, h('table', { className: 'oc-tb oc-cards' },
        h('thead', null, h('tr', null, ['consumer', 'on', 'pending', 'done', 'dead', 'oldest'].map((k) => h('th', { key: k }, t(`evt.h.${k}`))), h('th', null))),
        h('tbody', null, consumerRows(d.data).map((r) => h('tr', { key: r.consumer },
          h('td', { 'data-l': t('evt.h.consumer') }, mono(r.consumer), r.registered ? null : small(t('evt.gone'))),
          h('td', { 'data-l': t('evt.h.on') }, r.on.length ? r.on.map((x) => h(Badge, { key: x }, x)) : '—'),
          h('td', { 'data-l': t('evt.h.pending') }, mono(num(r.pending, { locale: intlLocale(locale) }))),
          h('td', { 'data-l': t('evt.h.done') }, mono(num(r.done, { locale: intlLocale(locale) }))),
          h('td', { 'data-l': t('evt.h.dead') }, r.dead ? h(DeadBadge, { n: r.dead, consumer: r.consumer }) : mono('0')), // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5
          h('td', { 'data-l': t('evt.h.oldest') }, when(r.oldestPendingAt, locale)),
          h('td', { className: 'oc-acts' }, !r.registered ? '—' : replayLock ? h(Locked, { label: t('evt.replay'), why: replayLock.why, how: replayLock.how })
            : h(Btn, { size: 'sm', onClick: () => open(r.consumer) }, t('evt.replay'))))))));
    })),
    h(Sheet, { open: !!sheet, title: sheet ? t('evt.replaySheet', { c: sheet.consumer }) : '', onClose: () => setSheet(null), busy, error: err ?? check.error,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
        h(Btn, { tone: 'danger', busy, disabled: !check.request, onClick: save }, t('evt.replay').replace('…', ''))) },
      sheet ? h(React.Fragment, null, h('p', null, t('evt.replayBody', { c: sheet.consumer })),
        h('label', { className: 'oc-field' }, t('evt.from'), h('input', { type: 'datetime-local', value: sheet.from, onChange: set('from') })),
        h('label', { className: 'oc-field' }, t('evt.to'), h('input', { type: 'datetime-local', value: sheet.to, onChange: set('to') })),
        h('label', { className: 'oc-field' }, t('evt.type'), h('input', { value: sheet.type, onChange: set('type'), maxLength: 200 })),
        h('label', { className: 'oc-field' }, t('evt.subject'), h('input', { value: sheet.subject, onChange: set('subject'), maxLength: 200 })),
        h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) })) : null));
}

// ---- p4 Logs -------------------------------------------------------------------------------------------------------------------------------
// [2026-12-29 03:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4: recent requests (core.inspect.traces), one trace with its events and evidence (core.inspect.trace + links), the trace pack,
//   the sampling flag (Q8: only from a ticked sheet, only when the app mounts core.inspect.sample and the inspector is sampled) and one evidence record by id.
const timeOf = (iso, locale) => (iso ? dateTime(iso, { locale: intlLocale(locale) }) : '—');
function Logs({ route }) {
  const { t } = useCtx();
  const tab = (k) => h(Chip, { key: k, on: route.tab === k, onClick: () => go({ page: 'logs', tab: k }) }, t(`log.${k}`));
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('log.title')), h('div', { className: 'oc-tabs' }, tab('requests'), tab('evidence'))),
    route.tab === 'evidence' ? h(EvidenceTab, { route }) : h(RequestsTab, { route }));
}

function RequestsTab({ route }) {
  const { t, perms, locale } = useCtx();
  const [load, reload] = useOps('core.inspect.traces', 'devtools:read', { limit: 50 });
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const save = async () => {
    const req = sampleRequest(sheet);
    if (!req) return;
    setBusy(true); setErr(null);
    try { await client.call(req.action, req.input, { idempotencyKey: req.idempotencyKey }); setSheet(null); reload(); }
    catch (e) { setErr(toUiError(e)?.message ?? String(e)); } finally { setBusy(false); }
  };
  return h(React.Fragment, null, h('p', { className: 'oc-hint' }, t('log.hint')),
    h(OpsGate, { load, reload, readId: 'core.inspect.traces', perm: 'devtools:read', isEmpty: () => false }, (d) => {
      if (!d.data.enabled) return h(State, { kind: 'empty', title: t('log.off'), desc: t('log.offHint') });
      const ctl = sampleControl(locale, d.data, d.routes, perms);
      const label = ctl ? t(ctl.action === 'stop' ? 'log.stop' : 'log.sample') : '';
      const rows = logRows(locale, d.data.traces);
      return h(React.Fragment, null,
        h('div', { className: 'oc-pg-head oc-acts' }, h(Badge, { tone: d.data.sampling ? 'info' : undefined }, modeText(locale, d.data, Date.now(), (ms) => dateTime(new Date(ms).toISOString(), { locale: intlLocale(locale) }))),
          ctl ? (ctl.lock ? h(Locked, { label, why: ctl.lock.why, how: ctl.lock.how }) : h(Btn, { size: 'sm', onClick: () => { setSheet({ action: ctl.action, key: newKey(), confirmed: false }); setErr(null); } }, label)) : null,
          h(Btn, { size: 'sm', tone: 'ghost', onClick: reload }, t('st.retry'))),
        h('div', { className: route.trace ? 'oc-pg' : undefined },
          rows.length === 0 ? h(State, { kind: 'empty', title: t('log.empty'), desc: t('log.emptyHint') })
            : h('div', { className: 'oc-card' }, h('table', { className: 'oc-tb oc-cards' },
              h('thead', null, h('tr', null, ['when', 'request', 'result', 'time', 'sql'].map((k) => h('th', { key: k }, t(`log.h.${k}`))))),
              h('tbody', null, rows.map((r) => h('tr', { key: r.traceId, className: r.traceId === route.trace ? 'on' : undefined },
                h('td', { 'data-l': t('log.h.when') }, timeOf(r.startedAt, locale)),
                h('td', { 'data-l': t('log.h.request') }, h('a', { href: routeHash({ page: 'logs', tab: 'requests', trace: r.traceId }) }, mono(r.request))),
                h('td', { 'data-l': t('log.h.result') }, h(Badge, { tone: r.result.tone ?? undefined }, r.result.text)),
                h('td', { 'data-l': t('log.h.time') }, mono(`${num(r.ms, { locale: intlLocale(locale) })} ms`)),
                h('td', { 'data-l': t('log.h.sql') }, mono(num(r.sql, { locale: intlLocale(locale) })))))))),
          route.trace ? h(TraceCard, { key: route.trace, traceId: route.trace }) : null));
    }),
    h(Sheet, { open: !!sheet, title: sheet ? t(sheet.action === 'stop' ? 'log.stopSheet' : 'log.sampleSheet') : '', onClose: () => setSheet(null), busy, error: err,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
        h(Btn, { tone: 'primary', busy, disabled: !sampleRequest(sheet), onClick: save }, sheet ? t(sheet.action === 'stop' ? 'log.stop' : 'log.sample') : '')) },
      sheet ? h('p', null, t(sheet.action === 'stop' ? 'log.stopBody' : 'log.sampleBody')) : null,
      sheet ? h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) }) : null));
}

function TraceCard({ traceId }) {
  const { t, locale } = useCtx();
  const [load, reload] = useLoad(async () => {
    const [d, links] = await Promise.all([call('core.inspect.trace', { traceId }), call('core.inspect.links', { traceId }).catch(() => ({ events: [], audit: [] }))]);
    return { d, links };
  }, [traceId]);
  const [packErr, setPackErr] = useState(null);
  const pack = async () => {
    setPackErr(null);
    try {
      const p = await call('core.inspect.pack', { traceId });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }));
      a.download = `trace-${traceId}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { setPackErr(toUiError(e)?.message ?? String(e)); }
  };
  const inBar = () => { history.pushState(history.state, '', soiHref(location.href, traceId)); dispatchEvent(new Event(SOI_EVENT)); };
  const close = h(Btn, { size: 'sm', tone: 'ghost', onClick: () => go({ page: 'logs', tab: 'requests' }) }, t('log.close'));
  if (load.status === 'failed' && (load.error?.code === 'NOT_FOUND' || load.error?.status === 404)) return h('div', { className: 'oc-card oc-pg-op' }, h(State, { kind: 'empty', title: t('log.gone') }), close);
  return h('div', { className: 'oc-card oc-pg-op' }, h(Block, { load, reload, isEmpty: () => false }, ({ d, links }) => {
    const f = traceFacts(d);
    return h(React.Fragment, null,
      h('div', { className: 'oc-pg-head' }, mono(String(d.root ?? '')), ' ', f.status !== null ? h(Badge, { tone: f.status >= 500 ? 'danger' : f.status >= 400 ? 'warning' : 'success' }, String(f.status)) : null,
        ' · ', mono(`${num(f.ms, { locale: intlLocale(locale) })} ms`)),
      h('table', { className: 'oc-tb oc-kv' }, h('tbody', null,
        h('tr', null, h('th', null, t('log.trace', { t: '' })), h('td', null, mono(traceId))),
        h('tr', null, h('th', null, t('log.action')), h('td', null, f.actions.length ? f.actions.map((a, i) => h('div', { key: i }, mono(a.action), ' ', small(`${a.outcome}${a.code ? ` · ${a.code}` : ''} · ${num(a.ms, { locale: intlLocale(locale) })} ms`))) : t('log.none'))),
        h('tr', null, h('th', null, t('log.spans')), h('td', null, mono(`${f.spans} · SQL ${f.sql}`))),
        h('tr', null, h('th', null, t('log.events')), h('td', null, links.events.length ? links.events.map((e) => h('div', { key: e.id }, mono(e.type), ' ',
          small((e.deliveries ?? []).map((x) => `${x.consumer}: ${x.status ?? '—'}`).join(' · ')))) : t('log.none'))),
        h('tr', null, h('th', null, t('log.audit')), h('td', null, links.audit.length ? links.audit.map((a) => h('div', { key: a.id }, h('a', { href: routeHash({ page: 'logs', tab: 'evidence', ev: String(a.id) }) }, mono(`#${a.id}`)), ' ', small(`${a.action}${a.ok ? '' : ` · ${a.code ?? 'error'}`}`))) : t('log.none'))))),
      packErr ? h('p', { className: 'oc-err', role: 'alert' }, packErr) : null,
      h('div', { className: 'oc-acts' }, h(Btn, { size: 'sm', onClick: pack }, t('log.pack')), h(Btn, { size: 'sm', onClick: inBar }, t('log.inBar')), close),
      small(t('log.packHint')));
  }));
}

// [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b: the evidence list with its filters in the URL (core.evidence.list, devtools:read), newest first, "Load 50 more" by cursor;
//   a row opens it below with core.evidence.get (changes + hash check). A filter change replaces the history entry (R-ROUTE); opening a record pushes one.
function EvidenceList({ route }) {
  const { t, perms, locale } = useCtx();
  const f = evidenceFilters(route);
  const key = JSON.stringify(f);
  const [form, setForm] = useState(f);
  useEffect(() => { setForm(f); }, [key]);
  const q = evidenceListInput(locale, route);
  const [load, reload] = useLoad(async () => {
    const routes = await client.routes();
    const gate = opsAvailability(routes, perms, 'core.evidence.list', 'devtools:read');
    if (gate !== 'ok') return { gate, data: null };
    if (q.error) throw Object.assign(new Error(q.error), { code: 'VALIDATION_ERROR' });
    return { gate, data: await call('core.evidence.list', q.input) };
  }, [key, perms]);
  const [more, setMore] = useState({ items: [], next: undefined, busy: false, err: null });
  useEffect(() => { setMore({ items: [], next: undefined, busy: false, err: null }); }, [load]);
  const first = load.status === 'done' ? load.data.data : null;
  const next = more.next === undefined ? first?.nextCursor ?? null : more.next;
  const loadMore = async () => {
    setMore((m) => ({ ...m, busy: true, err: null }));
    try { const out = await call('core.evidence.list', evidenceListInput(locale, route, next).input); setMore((m) => ({ items: [...m.items, ...out.items], next: out.nextCursor, busy: false, err: null })); }
    catch (e) { setMore((m) => ({ ...m, busy: false, err: toUiError(e)?.message ?? String(e) })); }
  };
  const base = { page: 'logs', tab: 'evidence' };
  const apply = (e) => { e.preventDefault(); location.replace(routeHash({ ...base, ...Object.fromEntries(Object.entries(form).filter(([, v]) => v)) })); };
  const set = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const field = (k, input) => h('label', { className: 'oc-field' }, t(`evl.${k}`), input);
  const filters = h('form', { className: 'oc-acts oc-evf', onSubmit: apply },
    field('action', h('input', { name: 'action', value: form.action ?? '', placeholder: 'hello.note.update', onChange: set('action') })),
    field('actor', h('input', { name: 'actor', value: form.actor ?? '', placeholder: t('evl.actorHint'), onChange: set('actor') })),
    field('ok', h('select', { name: 'ok', value: form.ok ?? '', onChange: set('ok') }, h('option', { value: '' }, t('evl.any')), h('option', { value: 'true' }, t('evl.okTrue')), h('option', { value: 'false' }, t('evl.okFalse')))),
    field('from', h('input', { name: 'from', type: 'datetime-local', value: form.from ?? '', onChange: set('from') })),
    field('to', h('input', { name: 'to', type: 'datetime-local', value: form.to ?? '', onChange: set('to') })),
    h(Btn, { tone: 'primary', type: 'submit' }, t('evl.apply')),
    Object.keys(f).length ? h(Btn, { onClick: () => location.replace(routeHash({ ...base, ...(route.ev ? { ev: route.ev } : {}) })) }, t('evl.clear')) : null);
  if (load.status === 'done' && load.data.gate === 'denied') return h('p', { className: 'oc-hint' }, t('evl.listDenied'));
  return h(React.Fragment, null, h('p', { className: 'oc-hint' }, t('evl.hint')), filters,
    q.error ? h('p', { className: 'oc-err', role: 'alert' }, q.error) : h(OpsGate, { load, reload, readId: 'core.evidence.list', perm: 'devtools:read', isEmpty: (d) => d.items.length === 0,
      empty: { title: Object.keys(f).length ? t('evl.emptyOne') : t('evl.empty'), desc: t('evl.emptyHint') } }, (d) => {
      const rows = evidenceListRows([...d.data.items, ...more.items]);
      const open = (id) => go({ ...base, ...f, ev: id });
      // [2026-12-30 11:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — the list table is marked oc-evlist so the opened record's tables below are not counted as list rows
      return h('div', { className: 'oc-card' },
        h('table', { className: 'oc-tb oc-cards oc-evlist' }, h('thead', null, h('tr', null, ['seq', 'at', 'actor', 'action', 'object', 'result'].map((k) => h('th', { key: k }, t(`evl.h.${k}`))), h('th', null))),
          h('tbody', null, rows.map((r) => h('tr', { key: r.key, className: route.ev === r.id ? 'oc-sel' : undefined },
            h('td', { 'data-l': t('evl.h.seq') }, mono(r.seq)),
            h('td', { 'data-l': t('evl.h.at') }, when(r.at, locale)),
            h('td', { 'data-l': t('evl.h.actor') }, mono(r.actor)),
            h('td', { 'data-l': t('evl.h.action') }, mono(r.action)),
            h('td', { 'data-l': t('evl.h.object') }, mono(r.object)),
            h('td', { 'data-l': t('evl.h.result') }, h(Badge, { tone: r.ok ? 'success' : 'danger' }, r.code)),
            h('td', { className: 'oc-acts' }, h('a', { className: 'oc-evopen', href: routeHash({ ...base, ...f, ev: r.id }), onClick: (e) => { e.preventDefault(); open(r.id); } }, t('evl.open'))))))),
        h('div', { className: 'oc-sec oc-foot oc-acts' }, next ? h(Btn, { size: 'sm', busy: more.busy, onClick: loadMore }, t('evl.more')) : h('span', { className: 'oc-hint' }, t('evl.end')),
          more.err ? h('span', { className: 'oc-err', role: 'alert' }, more.err) : null));
    }));
}

function EvidenceTab({ route }) {
  const { t, perms, locale } = useCtx();
  const [text, setText] = useState(route.ev ?? '');
  const [err, setErr] = useState(null);
  const [gate] = useLoad(async () => opsAvailability(await client.routes(), perms, 'core.evidence.get', 'documents:read'), [perms]);
  const [load, reload] = useLoad(async () => (route.ev ? call('core.evidence.get', { id: route.ev }) : null), [route.ev]);
  const open = (e) => { e.preventDefault(); const r = evidenceId(locale, text); setErr(r.error ?? null); if (r.id) go({ page: 'logs', tab: 'evidence', ...evidenceFilters(route), ev: r.id }); };
  const list = h(EvidenceList, { route }); // [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — the list stands on its own gate (devtools:read); open by id keeps core.evidence.get's
  if (gate.status === 'done' && gate.data === 'denied') return h(React.Fragment, null, list, h(State, { kind: 'denied', title: t('st.denied'), desc: t('st.deniedHint', { p: 'documents:read' }) }));
  if (gate.status === 'done' && gate.data === 'absent') { const l = notMountedLock(locale, 'core.evidence.get'); return h(React.Fragment, null, list, h(State, { kind: 'empty', title: t('na.title'), desc: `${l.why} ${l.how}` })); }
  return h(React.Fragment, null, list, h('p', { className: 'oc-hint' }, t('ev.hint')),
    h('form', { className: 'oc-acts', onSubmit: open }, h('label', { className: 'oc-field' }, t('ev.find'), h('input', { value: text, inputMode: 'numeric', onChange: (e) => setText(e.target.value) })),
      h(Btn, { tone: 'primary', type: 'submit' }, t('ev.open'))),
    err ? h('p', { className: 'oc-err', role: 'alert' }, err) : null,
    route.ev ? h(Block, { load, reload, isEmpty: (d) => !d }, (ev) => {
      const v = evidenceVerdict(locale, ev);
      const row = (k, val) => h('tr', null, h('th', null, t(`ev.h.${k}`)), h('td', null, val));
      return h('div', { className: 'oc-card oc-pg-op' }, h('div', { className: 'oc-pg-head' }, mono(`#${ev.id}`), ' ', h(Badge, { tone: v.tone ?? undefined }, v.text)),
        h('table', { className: 'oc-tb oc-kv' }, h('tbody', null,
          // [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — actor as written (no "user:user:4")
          row('at', timeOf(ev.at, locale)), row('actor', mono(actorText(ev.actor))), row('action', mono(ev.action)),
          row('object', mono(`${ev.object.type}${ev.object.id ? ` ${ev.object.id}` : ''}`)), row('request', mono(ev.requestId ?? '—')),
          row('result', h(Badge, { tone: ev.result.ok ? 'success' : 'danger' }, ev.result.ok ? 'ok' : (ev.result.code ?? 'error'))),
          row('chain', mono(`seq ${ev.chain.seq ?? '—'} · ${(ev.chain.hash ?? '—').slice(0, 16)}`)))),
        h('h3', null, t('ev.h.changes')), h('pre', { className: 'oc-pre' }, prettyBody(locale, JSON.stringify(ev.changes))));
    }) : null);
}

// ---- p5 · p6 API Playground --------------------------------------------------------------------------------------------------------------
// [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6: operations from the caller's own OpenAPI document; a call runs with the session token (memory only, never rendered or copied);
//   "Copy as curl" writes $TOKEN; a write opens the p6 confirmation and each send carries a new Idempotency-Key. No key field, no new write path: the server decides.
const authHeader = () => (client.token() ? { authorization: `Bearer ${client.token()}` } : {});
async function loadOpenApi() {
  const r = await fetch('/api/v1/openapi.json', { headers: { accept: 'application/json', ...authHeader() }, credentials: 'same-origin' });
  // [2026-12-30 01:31 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 — a refused or failed document keeps the server's own code, message and request id (p7 "error with code"); found by the browser test
  if (!r.ok) {
    const e = (await r.json().catch(() => null))?.error ?? {};
    throw Object.assign(new Error(e.message ?? `HTTP ${r.status}`), { status: r.status, requestId: e.requestId, code: e.code ?? (r.status === 401 ? 'UNAUTHORIZED' : r.status === 403 ? 'FORBIDDEN' : 'HTTP_ERROR') });
  }
  return r.json();
}

function Playground({ route, me }) {
  const { t } = useCtx();
  const [load, reload] = useLoad(loadOpenApi, []);
  const q = route.q ?? '';
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('pg.title')), h('div', { className: 'oc-find' }, h(Search, { value: q, onChange: (v) => go({ page: 'playground', q: v, op: route.op }), placeholder: t('pg.find'), label: t('pg.find') }))),
    h('p', { className: 'oc-hint' }, t('pg.hint')),
    h(Block, { load, reload, isEmpty: (d) => playgroundOps(d).total === 0, empty: { title: t('pg.none') } }, (doc) => {
      const all = playgroundOps(doc); const shown = playgroundOps(doc, q);
      const op = all.ops.find((o) => o.id === route.op) ?? null;
      return h('div', { className: 'oc-pg' },
        h('div', { className: 'oc-card oc-pg-list' }, h('p', { className: 'oc-hint oc-pg-count' }, t('pg.count', { n: shown.ops.length, m: all.total })),
          shown.ops.length === 0 ? h(State, { kind: 'empty', title: t('pg.empty'), desc: t('pg.emptyHint') })
            : shown.ops.map((o) => h('a', { key: `${o.id} ${o.method}`, href: routeHash({ page: 'playground', q, op: o.id }), className: o.id === route.op ? 'on' : undefined },
              h('span', { className: `mono oc-m oc-m-${o.method.toLowerCase()}` }, o.method), ' ', mono(o.path), ' ',
              h(Badge, { tone: o.effect === 'write' ? 'warning' : undefined }, t(o.effect === 'write' ? 'pg.write' : 'pg.read')), small(mono(o.id))))),
        op ? h(OpForm, { key: op.id, op, me }) : h('div', { className: 'oc-card oc-pg-op' }, h(State, { kind: 'empty', title: t('pg.pick') })));
    }));
}

function OpForm({ op, me }) {
  const { t, locale } = useCtx();
  const [values, setValues] = useState({});
  const [bodyText, setBodyText] = useState(() => bodyTemplate(op.body));
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [curl, setCurl] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [sheetErr, setSheetErr] = useState(null);
  const write = op.effect === 'write';
  const built = () => buildRequest(locale, op, values, bodyText);
  async function send(req) {
    const t0 = performance.now();
    const r = await fetch(req.url, { method: req.method, headers: sendHeaders(client.token(), req), body: req.body !== undefined ? JSON.stringify(req.body) : undefined, credentials: 'same-origin' });
    const text = await r.text();
    setResult({ status: r.status, ms: Math.round(performance.now() - t0), id: r.headers.get('x-request-id') ?? '—', text });
  }
  const go1 = async () => {
    const b = built(); setErr(b.error); setCurl(null);
    if (!b.request) return;
    if (write) { setSheet({ request: b.request, key: newKey(), confirmed: false }); setSheetErr(null); return; }
    setBusy(true);
    try { await send(b.request); } catch (e) { setErr(String(e?.message ?? e)); } finally { setBusy(false); }
  };
  const sendWrite = async () => {
    const w = writeSend(sheet);
    if (!w) return;
    setBusy(true); setSheetErr(null);
    try { await send(w); setSheet(null); }
    // a send that did not reach an answer still used its key: the next try gets a new one and must be ticked again
    catch (e) { setSheetErr(String(e?.message ?? e)); setSheet({ ...sheet, key: newKey(), confirmed: false }); } finally { setBusy(false); }
  };
  const copy = () => {
    const b = built(); setErr(b.error);
    if (!b.request) return;
    const line = curlOf(location.origin, b.request, op.effect);
    setCurl(line);
    navigator.clipboard?.writeText(line).catch(() => {});
  };
  const fields = bodyFields(op.body);
  const okStatus = result && result.status >= 200 && result.status < 300;
  return h('div', { className: 'oc-card oc-pg-op' },
    h('div', { className: 'oc-pg-head' }, h('span', { className: `mono oc-m oc-m-${op.method.toLowerCase()}` }, op.method), ' ', mono(op.path), ' ',
      h(Badge, { tone: write ? 'warning' : undefined }, t(write ? 'pg.write' : 'pg.read'))),
    h('p', null, h('b', null, op.summary || op.id), ' · ', mono(op.id)),
    h('p', { className: 'oc-hint' }, op.permission === 'public' ? t('pg.public') : h(React.Fragment, null, t('pg.perm', { p: '' }), mono(op.permission), ' · ', t('pg.permYou'))),
    op.params.length ? h('div', { className: 'oc-pg-sec' }, h('h3', null, t('pg.params')), op.params.map((p) => h('label', { key: `${p.in}:${p.name}`, className: 'oc-field' },
      h('span', null, mono(p.name), ' ', small(`${p.in}${p.required ? ' *' : ''}${p.description ? ` · ${p.description}` : ''}`)),
      h('input', { value: values[p.name] ?? '', placeholder: Array.isArray(p.schema?.enum) ? p.schema.enum.join(' | ') : '', onChange: (e) => setValues({ ...values, [p.name]: e.target.value }) })))) : null,
    op.body ? h('div', { className: 'oc-pg-sec' }, h('label', { className: 'oc-field' }, t('pg.body'),
      h('textarea', { className: 'mono', rows: Math.min(14, Math.max(4, bodyText.split('\n').length + 1)), value: bodyText, spellCheck: false, onChange: (e) => setBodyText(e.target.value) })),
      fields.optional.length ? small(t('pg.optional', { f: fields.optional.join(', ') })) : null) : null,
    h('p', { className: 'oc-hint' }, t('pg.auth')),
    err ? h('p', { className: 'oc-err', role: 'alert' }, err) : null,
    h('div', { className: 'oc-acts' }, h(Btn, { tone: write ? 'danger' : 'primary', busy: busy && !sheet, onClick: go1 }, t(write ? 'pg.sendWrite' : 'pg.send')),
      h(Btn, { onClick: copy }, t('pg.curl')), small(t('pg.curlHint'))),
    curl ? h('pre', { className: 'oc-pre', 'aria-label': 'curl' }, curl) : null,
    result ? h('div', { className: 'oc-pg-sec' }, h('h3', null, t('pg.response'), ' ', h(Badge, { tone: okStatus ? 'success' : 'danger' }, String(result.status))),
      h('p', { className: 'oc-hint' }, t('pg.status', { s: result.status, ms: result.ms, id: result.id })),
      h('pre', { className: 'oc-pre' }, prettyBody(locale, result.text))) : null,
    h(Sheet, { open: !!sheet, title: t('pg.confirmTitle', { a: op.id }), onClose: () => setSheet(null), busy, error: sheetErr,
      footer: h(React.Fragment, null, h(Btn, { onClick: () => setSheet(null), disabled: busy }, t('cancel')),
        h(Btn, { tone: 'danger', busy, disabled: !writeSend(sheet), onClick: sendWrite }, t('pg.sendNow'))) },
      sheet ? h(React.Fragment, null,
        h('table', { className: 'oc-tb oc-kv' }, h('tbody', null,
          h('tr', null, h('th', null, t('pg.c.request')), h('td', null, mono(`${sheet.request.method} ${sheet.request.url}`))),
          h('tr', null, h('th', null, t('pg.c.action')), h('td', null, mono(op.id), ' · ', mono(op.permission))),
          h('tr', null, h('th', null, t('pg.c.tenant')), h('td', null, me?.tenant?.code ?? me?.tenantCode ?? '—')),
          h('tr', null, h('th', null, t('pg.c.as')), h('td', null, me?.user?.email ?? '—')),
          h('tr', null, h('th', null, t('pg.c.key')), h('td', null, mono(sheet.key), ' ', small(t('pg.c.keyNew')))))),
        sheet.request.body !== undefined ? h('pre', { className: 'oc-pre' }, JSON.stringify(sheet.request.body, null, 2)) : null,
        h('p', { className: 'oc-warn' }, t('pg.c.warn')),
        h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) })) : null));
}

// ---- API page and screens this instance does not mount ------------------------------------------------------------------------
// [2026-12-30 12:52 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files: targets + list through core.files.targets / core.files.list (documents:read); upload = the existing multipart route,
//   signed link = core.files.link (read), revoke = the existing route behind a confirmation. Buttons a person may not use are locked with the reason.
async function fileHttp(method, path, body) {
  const r = await fetch(path, { method, credentials: 'same-origin', headers: { accept: 'application/json', ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...authHeader() },
    body: body instanceof FormData ? body : JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.ok === false) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { status: r.status, code: j?.error?.code ?? 'HTTP_ERROR', details: j?.error?.details ?? {} });
  return j?.data ?? j;
}

function Files({ route }) {
  const { t, locale } = useCtx();
  const fmt = (n) => num(n, { locale: intlLocale(locale) });
  const [load, reload] = useOps('core.files.targets', 'documents:read');
  const [form, setForm] = useState({ target: route.target ?? '', id: route.id ?? '' });
  const [formErr, setFormErr] = useState(null);
  useEffect(() => { setForm({ target: route.target ?? '', id: route.id ?? '' }); }, [route.target, route.id]);
  const [list, reloadList] = useLoad(async () => (route.target && route.id ? call('core.files.list', { target: route.target, id: route.id }) : null), [route.target, route.id]);
  const [sheet, setSheet] = useState(null); // { kind: 'upload' | 'link' | 'revoke', … }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const close = () => { setSheet(null); setErr(null); };
  const open = (e, targets) => {
    e.preventDefault();
    const o = filesOpen(locale, form.target || targets[0]?.key, form.id);
    setFormErr(o.error ?? null); if (o.route) go(o.route);
  };
  const run = async (fn) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(uploadError(locale, e, fmt)); } finally { setBusy(false); } };
  const doUpload = () => run(async () => {
    const fd = new FormData(); fd.set('target', route.target); fd.set('id', route.id); fd.set('file', sheet.file, sheet.file.name);
    await fileHttp('POST', '/api/v1/files/upload', fd); close(); reloadList(); reload();
  });
  const doLink = () => run(async () => { const req = linkRequest(sheet); setSheet({ ...sheet, link: await call(req.action, req.input) }); });
  const doRevoke = () => run(async () => { const req = revokeRequest(sheet); await fileHttp(req.method, req.path, req.body); close(); });
  if (load.status === 'done' && load.data.gate === 'absent') return h('div', { className: 'oc-page' }, h('div', { className: 'oc-h' }, h('h1', null, t('fil.title'))), h(State, { kind: 'empty', title: t('na.title'), desc: t('fil.absent') }));
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('fil.title')), load.status === 'done' && load.data.data ? h(Chip, null, t('fil.quota', { u: sizeText(load.data.data.usedBytes, fmt), q: sizeText(load.data.data.quotaBytes, fmt) })) : null),
    h('p', { className: 'oc-hint' }, t('fil.hint')),
    h(OpsGate, { load, reload, readId: 'core.files.targets', perm: 'documents:read', isEmpty: (d) => d.targets.length === 0, empty: { title: t('fil.noTargets'), desc: t('fil.noTargetsHint') } }, (d) => {
      const targets = d.data.targets;
      const tg = targets.find((x) => x.key === route.target) ?? null;
      const upLock = tg && !tg.canUpload ? { why: t('fil.readOnly', { p: tg.permission }), how: t('lock.permHow') } : null;
      return h(React.Fragment, null,
        h('form', { className: 'oc-acts oc-files-pick', onSubmit: (e) => open(e, targets) },
          h('label', { className: 'oc-field' }, t('fil.target'), h('select', { value: form.target || targets[0].key, onChange: (e) => setForm({ ...form, target: e.target.value }) },
            targets.map((x) => h('option', { key: x.key, value: x.key }, `${x.key} · ${x.docType}`)))),
          h('label', { className: 'oc-field' }, t('fil.record'), h('input', { value: form.id, onChange: (e) => setForm({ ...form, id: e.target.value }) })),
          h(Btn, { tone: 'primary', type: 'submit' }, t('fil.open'))),
        formErr ? h('p', { className: 'oc-err', role: 'alert' }, formErr) : null,
        !route.target || !route.id ? h(State, { kind: 'empty', title: t('fil.pick'), desc: t('fil.pickHint') })
          : h('div', { className: 'oc-card' },
            h('div', { className: 'oc-h' }, h('h3', null, t('fil.of', { d: `${tg?.docType ?? route.target}:${route.id}` })),
              upLock ? h(Locked, { label: t('fil.upload'), why: upLock.why, how: upLock.how }) : h(Btn, { tone: 'primary', disabled: !tg, onClick: () => { setSheet({ kind: 'upload', file: null }); setErr(null); } }, t('fil.upload'))),
            h(Block, { load: list, reload: reloadList, perm: 'documents:read', isEmpty: (x) => !x || x.items.length === 0, empty: { title: t('fil.empty'), desc: tg?.canUpload ? t('fil.emptyHint') : undefined } }, (x) => h(React.Fragment, null,
              h('table', { className: 'oc-tb oc-cards' }, h('thead', null, h('tr', null, ['file', 'type', 'size', 'added'].map((k) => h('th', { key: k }, t(`fil.h.${k}`))), h('th', null))),
                h('tbody', null, x.items.map((f) => h('tr', { key: f.id },
                  h('td', { 'data-l': t('fil.h.file') }, h('b', null, f.fileName), small(mono(`${f.kind} ${f.id}`))),
                  h('td', { 'data-l': t('fil.h.type') }, mono(f.contentType)),
                  h('td', { 'data-l': t('fil.h.size') }, mono(sizeText(f.sizeBytes, fmt))),
                  h('td', { 'data-l': t('fil.h.added') }, when(f.createdAt, locale)),
                  h('td', { className: 'oc-acts' },
                    h(Btn, { size: 'sm', onClick: () => { setSheet({ kind: 'link', attachmentId: f.id, fileName: f.fileName, ttlSec: 300, inline: false, link: null }); setErr(null); } }, t('fil.link')),
                    upLock ? h(Locked, { label: t('fil.revoke'), why: upLock.why, how: upLock.how })
                      : h(Btn, { size: 'sm', tone: 'danger', onClick: () => { setSheet({ kind: 'revoke', attachmentId: f.id, fileName: f.fileName, confirmed: false }); setErr(null); } }, t('fil.revoke'))))))),
              x.truncated ? h('p', { className: 'oc-hint' }, t('fil.truncated')) : null))),
        h(Sheet, { open: sheet?.kind === 'upload', title: t('fil.uploadSheet', { d: `${tg?.docType ?? ''}:${route.id ?? ''}` }), onClose: close, busy, error: err,
          footer: h(React.Fragment, null, h(Btn, { onClick: close, disabled: busy }, t('cancel')), h(Btn, { tone: 'primary', busy, disabled: !sheet?.file, onClick: doUpload }, t('fil.send'))) },
          tg ? h('p', { className: 'oc-hint' }, t('fil.uploadHint', { m: sizeText(tg.maxBytes, fmt), a: tg.allow.join(', ') })) : null,
          h('label', { className: 'oc-field' }, t('fil.file'), h('input', { type: 'file', onChange: (e) => setSheet({ ...sheet, file: e.target.files?.[0] ?? null }) }))),
        h(Sheet, { open: sheet?.kind === 'link', title: sheet?.kind === 'link' ? t('fil.linkSheet', { f: sheet.fileName }) : '', onClose: close, busy, error: err,
          footer: h(React.Fragment, null, h(Btn, { onClick: close, disabled: busy }, t('cancel')), h(Btn, { tone: 'primary', busy, disabled: !linkRequest(sheet), onClick: doLink }, t('fil.get'))) },
          sheet?.kind === 'link' ? h(React.Fragment, null,
            h('label', { className: 'oc-field' }, t('fil.ttl'), h('select', { value: sheet.ttlSec, onChange: (e) => setSheet({ ...sheet, ttlSec: Number(e.target.value), link: null }) },
              LINK_TTLS.map((s2) => h('option', { key: s2, value: s2 }, t(`fil.s${s2}`))))),
            h('label', { className: 'oc-check' }, h('input', { type: 'checkbox', checked: sheet.inline, onChange: (e) => setSheet({ ...sheet, inline: e.target.checked, link: null }) }), ' ', t('fil.inline')),
            sheet.link ? h('div', { className: 'oc-card' }, h('p', null, t('fil.linkReady', { t: when(sheet.link.expiresAt, locale) })),
              h('div', { className: 'oc-acts' }, h('a', { href: sheet.link.url, className: 'mono' }, sheet.link.url.slice(0, 48) + '…'),
                h(Btn, { size: 'sm', onClick: () => navigator.clipboard?.writeText(new URL(sheet.link.url, location.href).href).catch(() => {}) }, t('fil.copy')))) : null,
            h('p', { className: 'oc-hint' }, t('fil.linkHint'))) : null),
        h(Sheet, { open: sheet?.kind === 'revoke', title: sheet?.kind === 'revoke' ? t('fil.revokeSheet', { f: sheet.fileName }) : '', onClose: close, busy, error: err,
          footer: h(React.Fragment, null, h(Btn, { onClick: close, disabled: busy }, t('cancel')), h(Btn, { tone: 'danger', busy, disabled: !revokeRequest(sheet), onClick: doRevoke }, t('fil.revoke').replace('…', ''))) },
          sheet?.kind === 'revoke' ? h(React.Fragment, null, h('p', null, t('fil.revokeBody')), h(Confirm, { checked: sheet.confirmed, onChange: (v) => setSheet({ ...sheet, confirmed: v }) })) : null));
    }));
}

function Api() {
  const { t } = useCtx();
  const [load, reload] = useLoad(() => client.routes(), []);
  return h('div', { className: 'oc-page' }, h('div', { className: 'oc-h' }, h('h1', null, t('api.title'))), h('p', { className: 'oc-hint' }, t('api.hint')),
    h(Block, { load, reload, isEmpty: (d) => Object.keys(d).length === 0 }, (d) => h('div', { className: 'oc-card' }, h('table', { className: 'oc-tb oc-cards' },
      h('tbody', null, apiRows(d).map((r) => h('tr', { key: r.id }, h('td', { 'data-l': 'action' }, mono(r.id)), h('td', { 'data-l': 'HTTP' }, mono(`${r.method} ${r.path}`)))))))));
}
// [2026-12-31 01:57 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — the Users screen on core.users.* (mounted by createServer({ auth: true }), #1293). Admin only: the console itself is served only with
//   the console pass, and the screen needs users:write (no users:write ⇒ the menu hides it and the page says why; the core refuses every call anyway).
//   Writes go through the web-shell sheets, which ask for the admin's password when the core answers AUTH_STEP_UP_REQUIRED (create with a temporary
//   password, lock, reset password). No unit scoping: the screens get no scope options, so a role is given for the whole tenant only (units wait on the owner).
function Users({ route, me }) {
  const { t, perms, signOut, locale } = useCtx();
  const [load, reload] = useLoad(() => client.routes(), []);
  const [add, setAdd] = useState(null); // 'invite' | 'create'
  const [tick, setTick] = useState(0);
  if (!can(perms, 'users:write')) return h('div', { className: 'oc-page' }, h(State, { kind: 'denied', title: t('st.denied'), desc: t('st.deniedHint', { p: 'users:write' }) }));
  return h(Block, { load, reload, isEmpty: () => false, perm: 'users:write' }, (routes) => {
    if (!routes['core.users.list']) return h(NotMounted, { actions: 'core.users.*' });
    const format = { locale: intlLocale(locale) };
    return h('div', { className: 'oc-page oc-users' }, h(UsersStyles), h(UserDetailStyles), h(InviteStyles),
      route.id
        ? h(UserDetail, { call, id: route.id, meId: me?.user?.id, onBack: () => go({ page: 'users' }), onSignIn: signOut, reloadKey: tick, format })
        : h(UsersScreen, { call, search: route.search ?? '', onSearch: (s) => { const x = routeHash({ page: 'users', search: s }); if (location.hash !== x) history.replaceState(null, '', x); dispatchEvent(new HashChangeEvent('hashchange')); },
          meId: me?.user?.id, onOpen: (id) => go({ page: 'users', id }), onSignIn: signOut, reloadKey: tick, format, viewsKey: false,
          ...(routes['core.users.invite'] ? { onInvite: () => setAdd('invite') } : {}), ...(routes['core.users.create'] ? { onCreate: () => setAdd('create') } : {}) }),
      h(InviteUserSheet, { open: !!add, call, mode: add ?? 'create', format, onClose: () => setAdd(null),
        onDone: () => { setTick((n) => n + 1); }, onOpenExisting: () => setAdd(null) }));
  });
}

// [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — the Roles screen on core.roles.* (mounted with auth, #1293). Admin only like Users (users:write gates every core.roles.*).
//   The web-shell screen shows the core's answer but has no password field: when the core asks for step-up (a change that opens a high-risk permission,
//   #1163), the console wraps `call`: it asks for the password here, sends core.auth.step-up, then the same call again (callWithStepUp). Roles only, whole
//   tenant: role rules have no unit scope, and assignments stay on the Users screen.
function StepUpSheet({ ask, onAnswer }) {
  const { t } = useCtx();
  const [pw, setPw] = useState('');
  useEffect(() => { setPw(''); }, [ask]);
  return h(Sheet, { open: !!ask, title: t('su.title'), onClose: () => onAnswer(null), error: ask?.wrong ? t('rr.wrongPw') : null,
    footer: h(React.Fragment, null, h(Btn, { onClick: () => onAnswer(null) }, t('cancel')), h(Btn, { tone: 'primary', disabled: !pw, onClick: () => onAnswer(pw) }, t('su.go'))) },
    h('p', { className: 'oc-hint' }, t('rr.passwordHint')),
    h('label', { className: 'oc-field' }, t('rr.password'), h('input', { type: 'password', name: 'stepUpPassword', autoComplete: 'current-password', value: pw, onChange: (e) => setPw(e.target.value) })));
}
function Roles({ route }) {
  const { t, perms, signOut } = useCtx();
  const [load, reload] = useLoad(() => client.routes(), []);
  const [ask, setAsk] = useState(null); // { wrong, resolve }
  const askPw = useCallback((o) => new Promise((resolve) => setAsk({ ...o, resolve })), []);
  const wrapped = useCallback((id, input) => callWithStepUp(call, id, input, askPw), [askPw]);
  if (!can(perms, 'users:write')) return h('div', { className: 'oc-page' }, h(State, { kind: 'denied', title: t('st.denied'), desc: t('st.deniedHint', { p: 'users:write' }) }));
  return h(Block, { load, reload, isEmpty: () => false, perm: 'users:write' }, (routes) => {
    if (!routes['core.roles.list']) return h(NotMounted, { actions: 'core.roles.*' });
    return h('div', { className: 'oc-page oc-roles' }, h(RolesStyles),
      h(RolesScreen, { call: wrapped, search: route.search ?? '', hrefBase: '#/roles', onSignIn: signOut,
        onSearch: (next, how) => { const x = routeHash({ page: 'roles', search: next }); if (location.hash === x) return; if (how === 'push') location.hash = x; else { history.replaceState(null, '', x); dispatchEvent(new HashChangeEvent('hashchange')); } } }),
      h(StepUpSheet, { ask, onAnswer: (pw) => { const r = ask?.resolve; setAsk(null); r?.(pw); } }));
  });
}

function NotMounted({ actions }) {
  const { t } = useCtx();
  return h('div', { className: 'oc-page' }, h(State, { kind: 'empty', title: t('na.title'), desc: t('na.hint', { a: actions }) }));
}

// ---- shell with the menu of the mockup (o1 sign-in is the neutral sign-in page, signin.mjs) -----------------------------------------------------------
// [2026-12-30 07:11 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — the collection draft (docs/ui/CONSOLE-COLLECTION-DRAFT.md §7, owner approved 2026-12-30). Reads core.migrations.plan;
//   writes only through core.migrations.draft / apply (devtools:write + step-up: the password goes inline as confirmPassword). Production: no Apply, the command instead.
//   Step ① writes nothing (draft with write: false); step ③ writes the draft file, then promotes and applies it with the plan fingerprint the draft returned.
const copyText = (text) => navigator.clipboard?.writeText(text);
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };

/** The error of a migration call, with its code and reason (m3, m4). */
function MigError({ out }) {
  const { locale } = useCtx();
  if (!out || out.status === 'ok') return null;
  const e = toUiError(out.error); const reason = out.error?.details?.reason;
  const lines = Array.isArray(out.error?.details) ? out.error.details : [];
  return h('div', { className: 'oc-err', role: 'alert' }, h('p', null, migMessage(locale, out) || e?.message), lines.length ? h('ul', null, lines.map((l, i) => h('li', { key: i }, String(l)))) : null,
    h('small', null, mono([e?.code, reason, e?.requestId].filter(Boolean).join(' · '))));
}

function PasswordField({ value, onChange }) {
  const { t } = useCtx();
  return h('label', { className: 'oc-field' }, t('mig.password'), h('input', { type: 'password', name: 'confirmPassword', autoComplete: 'current-password', value, onChange: (e) => onChange(e.target.value) }));
}

/** The result of an apply (m3): applied files, then how the collection becomes live (restart with the written file, or the code to copy). */
function Applied({ data, collection, code }) {
  const { t } = useCtx();
  return h('div', { className: 'oc-ok', role: 'status' }, h('p', null, data.applied.length ? t('mig.applied', { f: data.applied.join(', ') }) : t('mig.appliedNone')),
    collection ? h('p', null, t('mig.restart', { f: collection })) : code ? h(React.Fragment, null, h('p', null, t('mig.copyCode')), h('pre', { className: 'mono oc-pre' }, code),
      h(Btn, { size: 'sm', onClick: () => copyText(code) }, t('mig.copy'))) : null);
}

function DraftSheet({ editKey, plan, onClose }) {
  const { t, perms, locale } = useCtx();
  const [form, setForm] = useState(() => blankForm());
  const [loaded, setLoaded] = useState(!editKey);
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const [needPw, setNeedPw] = useState(false); const [pw, setPw] = useState('');
  const [draft, setDraft] = useState(null);
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(null);
  useEffect(() => { if (!editKey) return; call('core.meta.entities').then((m) => { const e = m.entities.find((x) => x.key === editKey); if (e) setForm(formFromEntity(e)); setLoaded(true); }, () => setLoaded(true)); }, [editKey]);
  const checked = specOf(locale, form);
  const table = tableOfKey(form.key);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setF = (i, k) => (e) => setForm({ ...form, fields: form.fields.map((f, j) => (j === i ? { ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } : f)) });
  const err = (k) => (errors[k] ? h('small', { className: 'oc-err' }, errors[k]) : null);
  const writeLock = can(perms, 'devtools:write') ? null : { why: t('mig.writeLock'), how: t('lock.permHow') };
  const handle = (r) => { setOut(r); if (r.status === 'needPassword') setNeedPw(true); return r.status === 'ok'; };
  const build = async () => {
    if (checked.errors && Object.keys(checked.errors).length) { setErrors(checked.errors); return; }
    setErrors({}); setBusy(true);
    try { const r = await migCall(call, 'core.migrations.draft', { collection: checked.spec, write: false }, needPw ? pw : ''); if (handle(r)) { setDraft(r.data); setStep(2); setOut(null); } }
    finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const w = await migCall(call, 'core.migrations.draft', { collection: checked.spec, write: true }, needPw ? pw : '');
      if (!handle(w)) return;
      const a = await migCall(call, 'core.migrations.apply', { planHash: w.data.planHash, ...(w.data.files.draft ? { promote: w.data.files.draft, confirm: table } : { confirm: 'apply' }) }, needPw ? pw : '');
      if (handle(a)) { setDone({ data: a.data, collection: w.data.files.collection, code: w.data.code }); setOut(null); }
    } finally { setBusy(false); }
  };
  const refusals = draft?.refusals ?? [];
  const steps = h('div', { className: 'oc-tabs', 'aria-label': 'steps' }, [1, 2, 3].map((n) => h(Chip, { key: n, on: step === n }, t(`mig.step${n}`))));
  const kindSel = (f, i) => h('select', { value: f.kind, onChange: setF(i, 'kind'), 'aria-label': t('mig.f.kind') }, FIELD_KINDS.map((k) => h('option', { key: k, value: k }, k)));
  const body = !loaded ? h(State, { kind: 'loading' }) : done ? h(Applied, done)
    : step === 1 ? h(React.Fragment, null, steps, h('p', { className: 'oc-hint' }, t('mig.defineHint')),
      h('label', { className: 'oc-field' }, t('mig.key'), h('input', { name: 'key', value: form.key, onChange: set('key'), readOnly: !!editKey, spellCheck: false, placeholder: 'support.feedback' }), err('key')),
      h('label', { className: 'oc-field' }, t('mig.label'), h('input', { name: 'label', value: form.label, onChange: set('label') }), err('label')),
      h('label', { className: 'oc-field' }, t('mig.table'), h('input', { value: table, readOnly: true })),
      h('label', { className: 'oc-check' }, h('input', { type: 'checkbox', name: 'archive', checked: form.archive, onChange: set('archive') }), ' ', t('mig.archive')),
      h('div', { className: 'oc-sec' }, h('h3', null, t('mig.fields'))), err('fields'),
      h('table', { className: 'oc-tb oc-cards oc-fields' }, h('thead', null, h('tr', null, ['name', 'kind', 'label', 'required', 'search', 'default'].map((k) => h('th', { key: k }, t(`mig.f.${k}`))), h('th', null))),
        h('tbody', null, form.fields.map((f, i) => h('tr', { key: i },
          h('td', { 'data-l': t('mig.f.name') }, h('input', { name: `f${i}.name`, value: f.name, onChange: setF(i, 'name'), spellCheck: false, 'aria-label': t('mig.f.name') }), err(`fields.${i}.name`)),
          h('td', { 'data-l': t('mig.f.kind') }, kindSel(f, i),
            f.kind === 'enum' ? h('input', { name: `f${i}.values`, value: f.values, onChange: setF(i, 'values'), placeholder: t('mig.f.values'), 'aria-label': t('mig.f.values') }) : null,
            f.kind === 'ref' ? h('input', { name: `f${i}.to`, value: f.to, onChange: setF(i, 'to'), placeholder: t('mig.f.to'), 'aria-label': t('mig.f.to') }) : null, err(`fields.${i}.values`), err(`fields.${i}.to`)),
          h('td', { 'data-l': t('mig.f.label') }, h('input', { name: `f${i}.label`, value: f.label, onChange: setF(i, 'label'), 'aria-label': t('mig.f.label') })),
          h('td', { 'data-l': t('mig.f.required') }, h('input', { type: 'checkbox', name: `f${i}.required`, checked: f.required, onChange: setF(i, 'required'), 'aria-label': t('mig.f.required') })),
          h('td', { 'data-l': t('mig.f.search') }, h('input', { type: 'checkbox', name: `f${i}.search`, checked: f.search, onChange: setF(i, 'search'), 'aria-label': t('mig.f.search') })),
          h('td', { 'data-l': t('mig.f.default') }, h('input', { name: `f${i}.def`, value: f.def, onChange: setF(i, 'def'), 'aria-label': t('mig.f.default') }), err(`fields.${i}.def`)),
          h('td', { className: 'oc-acts' }, form.fields.length > 1 ? h(Btn, { size: 'sm', onClick: () => setForm({ ...form, fields: form.fields.filter((_, j) => j !== i) }), 'aria-label': t('mig.f.remove', { n: f.name || i + 1 }) }, '✕') : null))))),
      h('div', { className: 'oc-acts' }, h(Btn, { size: 'sm', onClick: () => setForm({ ...form, fields: [...form.fields, blankField()] }) }, t('mig.addField')), h('span', { className: 'oc-hint' }, t('mig.system'))),
      h('label', { className: 'oc-field' }, t('mig.read'), h('input', { name: 'read', value: form.read, onChange: set('read'), spellCheck: false }), err('read')),
      h('label', { className: 'oc-field' }, t('mig.write'), h('input', { name: 'write', value: form.write, onChange: set('write'), spellCheck: false }), err('write')),
      h('div', { className: 'oc-sec' }, h('h3', null, t('mig.code'))), h('pre', { className: 'mono oc-pre', 'data-code': 'preview' }, previewCode(checked.spec) || '—'), h('small', { className: 'oc-hint' }, t('mig.codeHint')),
      needPw ? h(PasswordField, { value: pw, onChange: setPw }) : null, h(MigError, { out }))
    : step === 2 ? h(React.Fragment, null, steps,
      !draft.changed ? h(State, { kind: 'empty', title: t('mig.noChange') }) : h('p', { className: 'oc-hint' }, t('mig.statements', { n: draft.statements.length })),
      refusals.length ? h('div', { className: 'oc-err', role: 'alert' }, h('b', null, t('mig.refusals')), h('ul', null, refusals.map((r, i) => h('li', { key: i }, mono(`${r.table}${r.column ? `.${r.column}` : ''} [${r.kind}]`), ' ', r.reason))),
        h('p', null, t('mig.refusalsLock', { n: refusals.length }))) : null,
      draft.notes.length ? h('div', null, h('b', null, t('mig.notes')), h('ul', null, draft.notes.map((n, i) => h('li', { key: i }, n)))) : null,
      draft.sql ? h(React.Fragment, null, h('div', { className: 'oc-sec' }, h('h3', null, t('mig.sql'))), h('pre', { className: 'mono oc-pre', 'data-code': 'sql' }, draft.sql), h('small', { className: 'oc-hint' }, t('mig.sqlHint')),
        h('div', { className: 'oc-acts' }, h(Btn, { size: 'sm', onClick: () => copyText(draft.sql) }, t('mig.copy')), h(Btn, { size: 'sm', onClick: () => download(`${draft.table}.sql.draft`, draft.sql) }, t('mig.download')))) : null,
      h('div', { className: 'oc-sec' }, h('h3', null, t('mig.code'))), h('pre', { className: 'mono oc-pre', 'data-code': 'server' }, draft.code), h(Btn, { size: 'sm', onClick: () => copyText(draft.code) }, t('mig.copy')),
      plan && !plan.applyAvailable && draft.changed ? h('p', { className: 'oc-hint' }, t('mig.prod'), ' ', mono(plan.command)) : null)
    : h(React.Fragment, null, steps, h('p', null, t('mig.confirmHint')),
      h('label', { className: 'oc-field' }, t('mig.typeTable', { t: table }), h('input', { name: 'confirm', value: confirm, onChange: (e) => setConfirm(e.target.value), spellCheck: false, autoComplete: 'off' })),
      needPw ? h(PasswordField, { value: pw, onChange: setPw }) : null, h(MigError, { out }),
      out?.status === 'stale' ? h(Btn, { onClick: onClose }, t('mig.backToPlan')) : null);
  const canApply = !!(plan?.applyAvailable && draft?.changed && !refusals.length);
  const footer = done ? h(Btn, { tone: 'primary', onClick: onClose }, t('close'))
    : step === 1 ? h(React.Fragment, null, h(Btn, { onClick: onClose, disabled: busy }, t('cancel')),
      writeLock ? h(Locked, { label: t('mig.build'), why: writeLock.why, how: writeLock.how }) : h(Btn, { tone: 'primary', busy, disabled: !loaded, onClick: build }, t('mig.build')))
      : step === 2 ? h(React.Fragment, null, h(Btn, { onClick: () => setStep(1), disabled: busy }, t('mig.back')),
        canApply ? h(Btn, { tone: 'primary', onClick: () => { setStep(3); setOut(null); } }, t('mig.next'))
          : draft?.changed && plan?.applyAvailable ? h(Locked, { label: t('mig.next'), why: t('mig.refusalsLock', { n: refusals.length }), how: t('mig.todo.refused') }) : null)
        : h(React.Fragment, null, h(Btn, { onClick: () => setStep(2), disabled: busy }, t('mig.back')),
          h(Btn, { tone: 'danger', busy, disabled: confirm !== table || (needPw && !pw), onClick: apply }, t('mig.applyN', { n: table })));
  return h(Sheet, { open: true, title: editKey ? t('mig.sheetEdit', { k: editKey }) : t('mig.sheet'), onClose, busy, footer }, body);
}

/** Apply what the plan shows (pending files, the waiting draft promoted first) — dev only, typed confirmation, step-up. */
function ApplySheet({ plan, onClose }) {
  const { t } = useCtx();
  const d = plan.drafts[0] ?? null; const table = d ? draftTable(d.file) : null; const want = table ?? 'apply';
  const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false); const [out, setOut] = useState(null);
  const [needPw, setNeedPw] = useState(false); const [pw, setPw] = useState(''); const [done, setDone] = useState(null);
  const run = async () => {
    setBusy(true);
    try { const r = await migCall(call, 'core.migrations.apply', { planHash: plan.planHash, ...(d ? { promote: d.file } : {}), confirm }, needPw ? pw : ''); setOut(r); if (r.status === 'needPassword') setNeedPw(true); if (r.status === 'ok') { setDone({ data: r.data }); setOut(null); } }
    finally { setBusy(false); }
  };
  return h(Sheet, { open: true, title: t('mig.apply').replace('…', ''), onClose, busy,
    footer: done ? h(Btn, { tone: 'primary', onClick: onClose }, t('close')) : h(React.Fragment, null, h(Btn, { onClick: onClose, disabled: busy }, t('cancel')),
      h(Btn, { tone: 'danger', busy, disabled: confirm !== want || (needPw && !pw), onClick: run }, t('mig.applyN', { n: want }))) },
    done ? h(Applied, done) : h(React.Fragment, null, h('p', null, t('mig.confirmHint')),
      h('label', { className: 'oc-field' }, table ? t('mig.typeTable', { t: table }) : t('mig.typeApply'), h('input', { name: 'confirm', value: confirm, onChange: (e) => setConfirm(e.target.value), spellCheck: false, autoComplete: 'off' })),
      needPw ? h(PasswordField, { value: pw, onChange: setPw }) : null, h(MigError, { out }), out?.status === 'stale' ? h(Btn, { onClick: onClose }, t('mig.backToPlan')) : null));
}

function Migrations({ route }) {
  const { t, perms, locale } = useCtx();
  const [load, reload] = useLoad(async () => {
    const routes = await client.routes();
    const gate = opsAvailability(routes, perms, 'core.migrations.plan', 'devtools:read');
    return { routes, gate, data: gate === 'ok' ? await call('core.migrations.plan') : null };
  }, [perms]);
  const [sheet, setSheet] = useState(null);
  useEffect(() => { if (route.collection) setSheet({ mode: 'edit', key: route.collection }); }, [route.collection]);
  const close = () => { setSheet(null); if (route.collection) go({ page: 'migrations' }); reload(); };
  const plan = load.status === 'done' ? load.data.data : null;
  const writeLock = can(perms, 'devtools:write') ? null : { why: t('mig.writeLock'), how: t('lock.permHow') };
  const refused = (plan?.pending ?? []).filter((x) => x.verdict === 'refused').length;
  const waiting = plan ? plan.pending.length + plan.drafts.length : 0;
  const applyLock = writeLock ?? (refused ? { why: t('mig.blocked', { n: refused }), how: t('mig.todo.refused') } : null);
  const acts = plan ? h('div', { className: 'oc-acts' },
    writeLock ? h(Locked, { label: t('mig.new'), why: writeLock.why, how: writeLock.how }) : h(Btn, { tone: 'primary', onClick: () => setSheet({ mode: 'new' }) }, t('mig.new')),
    plan.applyAvailable && waiting ? (applyLock ? h(Locked, { label: t('mig.apply'), why: applyLock.why, how: applyLock.how }) : h(Btn, { tone: 'danger', onClick: () => setSheet({ mode: 'apply' }) }, t('mig.apply'))) : null) : null;
  return h('div', { className: 'oc-page' },
    h('div', { className: 'oc-h' }, h('h1', null, t('mig.title')), acts), h('p', { className: 'oc-hint' }, t('mig.hint')),
    plan && !plan.applyAvailable ? h('p', { className: 'oc-hint', 'data-profile': plan.profile }, t('mig.prod'), ' ', mono(plan.command)) : null,
    h(OpsGate, { load, reload, readId: 'core.migrations.plan', perm: 'devtools:read', isEmpty: (d) => d.pending.length === 0 && d.drafts.length === 0, empty: { title: t('mig.empty'), desc: t('mig.emptyHint') } }, (d) => h(React.Fragment, null,
      d.data.pending.length ? h('div', { className: 'oc-card' }, h('table', { className: 'oc-tb oc-cards' },
        h('thead', null, h('tr', null, ['file', 'verdict', 'statements', 'todo'].map((k) => h('th', { key: k }, t(`mig.h.${k}`))))),
        h('tbody', null, planRows(locale, d.data).map((r) => h('tr', { key: r.file },
          h('td', { 'data-l': t('mig.h.file') }, mono(r.file), r.source ? small(r.source) : null),
          h('td', { 'data-l': t('mig.h.verdict') }, h(Badge, { tone: verdictTone(r.verdict) }, t(`mig.v.${r.verdict}`))),
          h('td', { 'data-l': t('mig.h.statements') }, r.statements.length ? r.statements.map((x, i) => h('div', { key: i }, mono(x))) : '—'),
          h('td', { 'data-l': t('mig.h.todo') }, r.todo)))))) : null,
      d.data.drafts.length ? h('div', { className: 'oc-card' }, h('div', { className: 'oc-sec' }, h('h3', null, t('mig.waiting'))), h('p', { className: 'oc-hint' }, t('mig.waitingHint')),
        d.data.drafts.map((x) => h('div', { key: x.file, className: 'oc-sec' }, h('b', null, mono(x.file)), ' ', small(x.source), h('pre', { className: 'mono oc-pre' }, x.sql),
          h('div', { className: 'oc-acts' }, h(Btn, { size: 'sm', onClick: () => copyText(x.sql) }, t('mig.copy')), h(Btn, { size: 'sm', onClick: () => download(x.file, x.sql) }, t('mig.download')))))) : null)),
    sheet && (sheet.mode === 'new' || sheet.mode === 'edit') ? h(DraftSheet, { key: sheet.key ?? 'new', editKey: sheet.mode === 'edit' ? sheet.key : null, plan, onClose: close }) : null,
    sheet?.mode === 'apply' && plan ? h(ApplySheet, { plan, onClose: close }) : null);
}

// [2026-12-31 02:13 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — NAV moved to model.mjs (exported, so a test can hold the full menu: guard for L-312)

function Shell({ me, route }) {
  const { t, signOut, toggleLang } = useCtx();
  const active = route.page === 'collection' ? (route.tab === 'rules' ? 'rules' : 'collections') : route.page;
  const body = route.page === 'collection' ? h(Collection, { route })
    : route.page === 'migrations' ? h(Migrations, { route }) : route.page === 'modules' ? h(Modules) : route.page === 'api' ? h(Api) : route.page === 'files' ? h(Files, { route }) : route.page === 'jobs' ? h(Jobs) : route.page === 'events' ? h(Events, { route }) : route.page === 'playground' ? h(Playground, { route, me }) : route.page === 'logs' ? h(Logs, { route })
      : route.page === 'users' ? h(Users, { route, me }) : route.page === 'roles' ? h(Roles, { route })
        : route.page === 'settings' ? h(NotMounted, { actions: 'core.settings.*' }) : route.page === 'rules' ? h(Collections, { route: { ...route, q: route.q } }) : h(Collections, { route });
  return h('div', { className: 'oc-app' },
    h('header', { className: 'oc-top' }, h('b', null, 'Open Backend'), h('span', { className: 'oc-hint' }, `${t('title')} · ${t('tenant', { t: me.tenant?.code ?? me.tenantCode ?? '—' })}`),
      h('span', { className: 'oc-me' }, me.user?.email ?? ''), h(Btn, { size: 'sm', tone: 'ghost', onClick: toggleLang }, t('lang')), h(Btn, { size: 'sm', onClick: signOut }, t('signOut'))),
    h('div', { className: 'oc-body' },
      h('nav', { className: 'oc-nav' }, NAV.map(([g, items]) => h(React.Fragment, { key: g }, h('span', { className: 'oc-grp' }, t(g)),
        items.filter(([p]) => navVisible(p, me?.permissions)).map(([p, k]) => h('a', { key: p, href: `#/${p}`, className: active === p ? 'on' : undefined }, t(k)))))),
      h('main', { className: 'oc-main' }, body)));
}

// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — the server served this page only with a console pass (admin role). Boot: refresh the session from the
//   core's cookie; no session, a temporary password, or the server no longer naming the console ⇒ back to the sign-in page. The pass is renewed while the page is open.
const SIGNIN = document.querySelector('meta[name="ob-signin"]')?.content || '/';
const toSignin = () => location.replace(SIGNIN);
async function renewPass() {
  const r = await fetch('/api/v1/signin/next', { method: 'POST', credentials: 'same-origin', headers: { authorization: `Bearer ${client.token()}` } });
  return r.ok && (await r.json())?.data?.next === location.pathname;
}

function App() {
  const [locale, setLocale] = useState(() => (localStorage.getItem('oc.locale') === 'vi' ? 'vi' : 'en'));
  const [me, setMe] = useState(null);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const f = () => setHash(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    client = newClient();
    client.refresh().then(() => call('core.auth.me')).then((m) => { if (m.mustChangePassword) toSignin(); else setMe(m); }).catch(toSignin);
  }, []);
  useEffect(() => {
    if (!me) return undefined;
    const id = setInterval(() => { renewPass().then((ok) => { if (!ok) toSignin(); }, () => { /* offline: try again next time */ }); }, 20 * 60 * 1000);
    return () => clearInterval(id);
  }, [me]);
  const signOut = useCallback(async () => {
    try { await client.logout(); } catch { /* already gone */ }
    await fetch('/api/v1/signin/end', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    toSignin();
  }, []);
  const t = useCallback((k, p) => tr(locale, k, p), [locale]);
  const toggleLang = useCallback(() => { const n = locale === 'en' ? 'vi' : 'en'; localStorage.setItem('oc.locale', n); setLocale(n); }, [locale]);
  const ctx = useMemo(() => ({ t, locale, perms: me?.permissions ?? [], signOut, toggleLang }), [t, locale, me, signOut, toggleLang]);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const route = parseRoute(hash);
  // the inspector bar (Bàn soi) reads core.inspect.* with the same token; it draws nothing when the inspector is off
  const body = me ? h(React.Fragment, null, h(Shell, { me, route }), h(InspectorBar, { call })) : h(State, { kind: 'loading' });
  // [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — key = locale: the web-shell provider reads `locale` once, so switching language re-creates it
  return h(I18nProvider, { key: locale, locale }, h(Ctx.Provider, { value: ctx }, h(UiKitStyles, { tokens: true }), h(ScreenStyles), body));
}

createRoot(document.getElementById('app')).render(h(App));
