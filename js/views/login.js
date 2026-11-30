import { api, apiBase, setApiBase, session } from '../api.js';
import { t } from '../i18n.js';
import { CLINIC } from '../config.js';
import { lang } from '../i18n.js';
import { h, clear, field, formError, busy, toast } from '../ui.js';

function shell(title, hint, form) {
  return h('div', { class: 'auth-wrap' },
    h('div', { class: 'card auth-card' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'logo big' }, '♥'), h('div', {}, h('b', {}, CLINIC.name[lang()]), h('div', { class: 'muted' }, CLINIC.doctor[lang()]))),
      h('h1', {}, title),
      hint ? h('p', { class: 'muted' }, hint) : null,
      form));
}

export async function apiUrlView(root, params, { go }) {
  const input = h('input', { name: 'url', type: 'url', required: true, dir: 'ltr', placeholder: 'https://clinic-api.example.workers.dev', value: apiBase() });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('connect'));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    formError(form, null);
    const url = input.value.trim().replace(/\/+$/, '');
    await busy(btn, async () => {
      try {
        const r = await fetch(`${url}/api/health`);
        const j = await r.json();
        if (!j.ok) throw new Error();
        setApiBase(url);
        location.hash = '#/login';
        location.reload();
      } catch {
        formError(form, t('api_bad'));
      }
    }, t('loading'));
  } }, field(t('api_url'), input), btn);
  clear(root, shell(t('api_title'), t('api_hint'), form));
}

export async function setupView(root, params, { go }) {
  const s = await api.get('/api/setup');
  if (!s.needs_setup) return go('/login');
  const f = {
    token: h('input', { type: 'password', required: true, autocomplete: 'off', dir: 'ltr' }),
    name: h('input', { required: true, value: CLINIC.doctor[lang()] }),
    username: h('input', { required: true, dir: 'ltr', value: 'doctor', autocomplete: 'username', pattern: '[A-Za-z0-9._\\-]{3,64}' }),
    password: h('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password', dir: 'ltr' }),
  };
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('create_account'));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    formError(form, null);
    await busy(btn, async () => {
      try {
        const res = await api.post('/api/setup', { name: f.name.value, username: f.username.value, password: f.password.value },
          { headers: { 'X-Setup-Token': f.token.value.trim() } });
        session.save(res);
        toast(t('welcome', { name: res.user.name }), 'ok');
        go('/');
      } catch (err) { formError(form, err); }
    });
  } },
  field(t('setup_token'), f.token),
  field(t('full_name'), f.name),
  field(t('username'), f.username),
  field(t('password'), f.password, { hint: t('password_hint') }),
  btn);
  clear(root, shell(t('setup_title'), t('setup_hint'), form));
}

export async function loginView(root, params, { go }) {
  if (session.token) {
    try { await api.get('/api/auth/me'); return go('/'); } catch { /* token expired: show the form */ }
  }
  const username = h('input', { required: true, dir: 'ltr', autocomplete: 'username', autofocus: true });
  const password = h('input', { type: 'password', required: true, dir: 'ltr', autocomplete: 'current-password' });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('login'));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    formError(form, null);
    await busy(btn, async () => {
      try {
        const res = await api.post('/api/auth/login', { username: username.value.trim(), password: password.value });
        session.save(res);
        toast(t('welcome', { name: res.user.name }), 'ok');
        go('/');
      } catch (err) { formError(form, err); password.select(); }
    }, t('loading'));
  } }, field(t('username'), username), field(t('password'), password), btn);
  clear(root, shell(t('login_title'), null, form));
  username.focus();
}
