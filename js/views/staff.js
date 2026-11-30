// Staff accounts + storage (doctor), and "my account" (everyone).

import { api, session } from '../api.js';
import { t } from '../i18n.js';
import { h, clear, field, formError, busy, toast, select, fmtBytes, errorMessage, modal } from '../ui.js';

export async function staffView(root) {
  const [{ users }, stats] = await Promise.all([api.get('/api/users'), api.get('/api/stats')]);
  const reload = () => staffView(root);

  const rows = users.map(u => {
    const toggle = h('button', { class: `btn sm ${u.active ? 'danger' : ''}`, type: 'button' }, u.active ? t('deactivate') : t('activate'));
    toggle.disabled = u.id === session.user.id;
    toggle.addEventListener('click', () => busy(toggle, async () => {
      try { await api.patch(`/api/users/${u.id}`, { active: !u.active }); reload(); } catch (e) { toast(errorMessage(e), 'error'); }
    }));
    const role = select('role', [['doctor', t('role_doctor')], ['reception', t('role_reception')]], u.role);
    role.disabled = u.id === session.user.id;
    role.addEventListener('change', async () => {
      try { await api.patch(`/api/users/${u.id}`, { role: role.value }); toast(t('saved'), 'ok'); } catch (e) { toast(errorMessage(e), 'error'); reload(); }
    });
    const reset = h('button', { class: 'btn sm', type: 'button', onclick: () => resetPassword(u) }, t('reset_password'));
    return h('tr', { class: u.active ? '' : 'inactive' },
      h('td', {}, h('b', {}, u.name)), h('td', { dir: 'ltr', class: 'mono' }, u.username), h('td', {}, role),
      h('td', {}, u.active ? '✓' : '—'), h('td', { class: 'row-actions' }, reset, toggle));
  });

  const nf = {
    name: h('input', { required: true }),
    username: h('input', { required: true, dir: 'ltr', pattern: '[A-Za-z0-9._\\-]{3,64}', placeholder: 'reception' }),
    role: select('role', [['reception', t('role_reception')], ['doctor', t('role_doctor')]], 'reception'),
    password: h('input', { type: 'password', required: true, minlength: 8, dir: 'ltr', autocomplete: 'new-password' }),
  };
  const addBtn = h('button', { class: 'btn primary', type: 'submit' }, t('add'));
  const addForm = h('form', { class: 'card form', onsubmit: async e => {
    e.preventDefault();
    formError(addForm, null);
    await busy(addBtn, async () => {
      try {
        await api.post('/api/users', { name: nf.name.value, username: nf.username.value, role: nf.role.value, password: nf.password.value });
        toast(t('saved'), 'ok');
        reload();
      } catch (err) { formError(addForm, err); }
    });
  } },
  h('h2', {}, t('add_staff')),
  h('div', { class: 'grid4' }, field(t('full_name'), nf.name), field(t('username'), nf.username), field(t('role'), nf.role),
    field(t('password'), nf.password, { hint: t('password_hint') })),
  h('div', { class: 'actions' }, addBtn));

  const s = stats.storage;
  const bar = (label, used, limit, pct) => h('div', { class: 'usage' },
    h('div', { class: 'usage-top' }, h('b', {}, label), h('span', { class: 'muted' }, t('of_free', { used: fmtBytes(used), limit: fmtBytes(limit) }))),
    h('div', { class: 'meter' }, h('span', { style: { width: `${Math.max(1, Math.min(100, pct || 0))}%` } })));

  clear(root, h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('h1', {}, t('staff_title')),
      h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, [t('full_name'), t('username'), t('role'), t('active'), ''].map(x => h('th', {}, x)))),
        h('tbody', {}, rows))),
    addForm,
    h('div', { class: 'card' },
      h('h2', {}, t('storage')),
      h('div', { class: 'stats' },
        h('div', {}, h('b', {}, stats.counts.patients), h('span', {}, t('patients_count'))),
        h('div', {}, h('b', {}, stats.counts.visits), h('span', {}, t('visits_count'))),
        h('div', {}, h('b', {}, stats.counts.attachments), h('span', {}, t('files_count')))),
      bar(t('database'), s.database_bytes, s.database_free_limit_bytes, s.database_used_pct),
      bar(t('images'), s.files_bytes, s.files_free_limit_bytes, s.files_used_pct))));

  function resetPassword(u) {
    const pw = h('input', { type: 'password', minlength: 8, required: true, dir: 'ltr', autocomplete: 'new-password' });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));
    const form = h('form', { onsubmit: async e => {
      e.preventDefault();
      formError(form, null);
      await busy(btn, async () => {
        try { await api.patch(`/api/users/${u.id}`, { password: pw.value }); toast(t('password_changed'), 'ok'); close(); }
        catch (err) { formError(form, err); }
      });
    } }, h('h2', {}, `${t('reset_password')} — ${u.name}`), field(t('new_password'), pw, { hint: t('password_hint') }), h('div', { class: 'actions' }, btn));
    const close = modal(form);
    pw.focus();
  }
}

export async function accountView(root) {
  const { user } = await api.get('/api/auth/me');
  const cur = h('input', { type: 'password', required: true, dir: 'ltr', autocomplete: 'current-password' });
  const nw = h('input', { type: 'password', required: true, minlength: 8, dir: 'ltr', autocomplete: 'new-password' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));
  const form = h('form', { class: 'card form narrow', onsubmit: async e => {
    e.preventDefault();
    formError(form, null);
    await busy(btn, async () => {
      try {
        const res = await api.post('/api/auth/password', { current_password: cur.value, new_password: nw.value });
        session.save({ token: res.token });
        toast(t('password_changed'), 'ok');
        cur.value = nw.value = '';
      } catch (err) { formError(form, err); }
    });
  } },
  h('h1', {}, t('account')),
  h('p', {}, h('b', {}, user.name), ' · ', h('span', { dir: 'ltr', class: 'mono' }, user.username), ' · ', t(`role_${user.role}`)),
  h('h2', {}, t('change_password')),
  field(t('current_password'), cur), field(t('new_password'), nw, { hint: t('password_hint') }),
  h('div', { class: 'actions' }, btn));
  clear(root, form);
}
