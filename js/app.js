// App shell: header, language switch, hash router, auth guard.

import { api, apiBase, session, setUnauthorizedHandler } from './api.js';
import { t, lang, applyLang, toggleLang } from './i18n.js';
import { CLINIC } from './config.js';
import { h, clear, toast } from './ui.js';
import { loginView, setupView, apiUrlView } from './views/login.js';
import { homeView } from './views/home.js';
import { patientFormView } from './views/patientForm.js';
import { patientView } from './views/patient.js';
import { visitFormView } from './views/visitForm.js';
import { printView } from './views/print.js';
import { staffView, accountView } from './views/staff.js';

const view = document.getElementById('view');

// [pattern, view, { public, doctor }]
const ROUTES = [
  ['/api-url', apiUrlView, { public: true, bare: true }],
  ['/setup', setupView, { public: true, bare: true }],
  ['/login', loginView, { public: true, bare: true }],
  ['/', homeView],
  ['/patients/new', patientFormView, { assistant: true }],
  ['/patients/:id/edit', patientFormView],
  ['/patients/:id/visits/new', visitFormView, { doctor: true }],
  ['/patients/:id', patientView],
  ['/visits/:visitId/edit', visitFormView, { doctor: true }],
  ['/visits/:visitId/print', printView, { doctor: true, bare: true }],
  ['/staff', staffView, { doctor: true }],
  ['/account', accountView],
].map(([path, fn, opts = {}]) => ({
  fn, opts,
  keys: [...path.matchAll(/:(\w+)/g)].map(m => m[1]),
  re: new RegExp(`^${path.replace(/:(\w+)/g, '([^/]+)')}$`),
}));

let cleanup = null;
let setupChecked = false;

export function go(path) { location.hash = `#${path}`; }

function currentPath() {
  const p = location.hash.replace(/^#/, '') || '/';
  return p.split('?')[0];
}

function renderHeader(bare) {
  document.getElementById('brandName').textContent = CLINIC.name[lang()] || t('app_name');
  document.title = CLINIC.name[lang()] || t('app_name');
  document.getElementById('langBtn').textContent = t('language');
  const nav = document.getElementById('nav');
  const userBox = document.getElementById('userBox');
  const user = session.user;
  if (bare || !user) { clear(nav); clear(userBox); return; }
  const path = currentPath();
  const link = (href, label) => h('a', { href: `#${href}`, class: path === href ? 'active' : '' }, label);
  clear(nav,
    link('/', t('home')),
    session.isDoctor ? null : link('/patients/new', t('new_patient')),
    session.isDoctor ? link('/staff', t('staff')) : null,
    link('/account', t('account')),
  );
  clear(userBox,
    h('a', { href: '#/account', class: 'user-link', title: t('account') }, `${user.name} · ${t(`role_${user.role}`)}`),
    h('button', { class: 'btn ghost light sm', type: 'button', onclick: logout }, t('logout')),
  );
}

async function logout() {
  try { await api.post('/api/auth/logout', {}); } catch { /* already gone */ }
  session.clear();
  go('/login');
}

async function route() {
  const path = currentPath();
  let match = null;
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) { match = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; }
  }
  if (!match) return go('/');

  // Guards
  if (!apiBase() && path !== '/api-url') return go('/api-url');
  if (apiBase() && !setupChecked && path !== '/api-url') {
    try {
      const s = await api.get('/api/setup');
      setupChecked = true;
      if (s.needs_setup && path !== '/setup') return go('/setup');
    } catch (e) {
      if (e.code === 'network' || e.status === 404) {
        renderHeader(true);
        clear(view, h('div', { class: 'card narrow center' },
          h('p', {}, t('network_error')),
          h('button', { class: 'btn primary', onclick: () => route() }, t('retry')),
          h('p', {}, h('a', { href: '#/api-url' }, t('api_title')))));
        return;
      }
    }
  }
  if (!match.r.opts.public && !session.token) return go('/login');
  if (match.r.opts.doctor && !session.isDoctor) return go('/');
  if (match.r.opts.assistant && session.user?.role !== 'reception') return go('/');

  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  document.body.classList.toggle('bare', !!match.r.opts.bare);
  renderHeader(match.r.opts.bare);
  clear(view, h('div', { class: 'loading' }, t('loading')));
  window.scrollTo(0, 0);
  try {
    cleanup = await match.r.fn(view, match.params, { go, rerender: route });
  } catch (e) {
    if (e.status === 401) return; // handled by unauthorized handler
    clear(view, h('div', { class: 'card narrow' }, h('div', { class: 'form-error' }, e.code === 'network' ? t('network_error') : e.message),
      h('button', { class: 'btn', onclick: () => route() }, t('retry'))));
  }
}

setUnauthorizedHandler(() => {
  if (currentPath() !== '/login') { toast(t('login_title'), 'warn'); go('/login'); }
});

document.getElementById('langBtn').addEventListener('click', () => { toggleLang(); route(); });

// Keyboard: "/" jumps to the search box on the home page.
document.addEventListener('keydown', e => {
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    const s = document.getElementById('patientSearch');
    if (s) { e.preventDefault(); s.focus(); s.select(); } else if (session.token) { e.preventDefault(); go('/'); }
  }
});

window.addEventListener('hashchange', route);
export function resetSetupCheck() { setupChecked = false; }
applyLang();
route();
