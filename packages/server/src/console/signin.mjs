// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — the neutral sign-in page (mockup o1). Public, and it names nothing it does not know:
//   after sign-in (and a password change when the core asks for one) it asks POST /api/v1/signin/next where to go. The server answers a path only for a user who may
//   open it (and sets the HttpOnly pass for that path); everyone else stays here, signed in, with nothing more to see. Token in memory only; no key of any kind.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@bizcity/web-shell/api-client';
import { createHttpCall } from '@bizcity/web-shell/action-client';
import { SignInScreen, ChangePasswordScreen, AuthStyles } from '@bizcity/web-shell/auth-screen';
import { I18nProvider } from '@bizcity/web-shell/i18n';
import { UiKitStyles, State, Btn } from '@bizcity/web-shell/ui-kit';

const h = React.createElement;
const { useState, useEffect, useCallback } = React;
const MSG = {
  en: { signedIn: 'Signed in as {u}', nothing: 'There is nothing else for this account here.', signOut: 'Sign out', lang: 'Tiếng Việt', failed: 'Could not continue', retry: 'Try again' },
  vi: { signedIn: 'Đã đăng nhập: {u}', nothing: 'Tài khoản này không có gì thêm ở đây.', signOut: 'Đăng xuất', lang: 'English', failed: 'Không tiếp tục được', retry: 'Thử lại' },
};

let client = null;
const newClient = (token) => createClient({ refreshTransport: 'cookie', ...(token ? { token } : {}) });
const AUTH = { 'core.auth.me': { method: 'GET', path: '/api/v1/auth/me' }, 'core.auth.change-password': { method: 'POST', path: '/api/v1/auth/change-password' } };
const authCall = createHttpCall(AUTH, { headers: () => (client?.token() ? { authorization: `Bearer ${client.token()}` } : {}) });
const call = (id, input = {}) => (id === 'core.auth.login' ? client.login(input) : AUTH[id] ? authCall(id, input) : client.call(id, input));
/** Ask the server where this user goes next; a path only when the server says so. */
async function nextPlace() {
  const r = await fetch('/api/v1/signin/next', { method: 'POST', credentials: 'same-origin', headers: { authorization: `Bearer ${client.token()}` } });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  const next = (await r.json())?.data?.next;
  return typeof next === 'string' && /^\/[a-z][a-z0-9-]*\/$/.test(next) ? next : null;
}

function App() {
  const [locale, setLocale] = useState(() => (localStorage.getItem('oc.locale') === 'vi' ? 'vi' : 'en'));
  const [phase, setPhase] = useState('boot'); // boot · signin · change · here · failed
  const [me, setMe] = useState(null);
  const [login, setLogin] = useState(null);
  const t = (k, p = {}) => (MSG[locale][k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p[n] ?? ''));
  const after = useCallback(async () => {
    const m = await call('core.auth.me');
    setMe(m);
    if (m.mustChangePassword) { setPhase('change'); return; }
    const next = await nextPlace();
    if (next) location.replace(next); else setPhase('here');
  }, []);
  useEffect(() => { client = newClient(); client.refresh().then(after).catch(() => setPhase('signin')); }, [after]);
  const signOut = useCallback(async () => {
    try { await client.logout(); } catch { /* already gone */ }
    await fetch('/api/v1/signin/end', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    client = newClient(); setMe(null); setPhase('signin');
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const toggle = () => { const n = locale === 'en' ? 'vi' : 'en'; localStorage.setItem('oc.locale', n); setLocale(n); };
  let body;
  if (phase === 'boot') body = h(State, { kind: 'loading' });
  else if (phase === 'signin') body = h(SignInScreen, { call, appName: 'Open Backend', onSignedIn: (r) => { setLogin(r); if (r.mustChangePassword) setPhase('change'); else after().catch(() => setPhase('failed')); } });
  else if (phase === 'change') body = h(ChangePasswordScreen, { call, user: login?.user ?? me?.user, onSignedOut: signOut,
    onChanged: (r) => { client = newClient(r.accessToken); after().catch(() => setPhase('failed')); } });
  else if (phase === 'failed') body = h(State, { kind: 'error', title: t('failed'), action: h(Btn, { onClick: () => after().catch(() => setPhase('failed')) }, t('retry')) });
  else body = h(State, { kind: 'empty', title: t('signedIn', { u: me?.user?.email ?? '' }), desc: t('nothing'), action: h(Btn, { onClick: signOut }, t('signOut')) });
  return h(I18nProvider, { key: locale, locale }, h(UiKitStyles, { tokens: true }), h(AuthStyles),
    h('div', { style: { position: 'fixed', top: 12, right: 12 } }, h(Btn, { size: 'sm', tone: 'ghost', onClick: toggle }, t('lang'))), body);
}

createRoot(document.getElementById('app')).render(h(App));
