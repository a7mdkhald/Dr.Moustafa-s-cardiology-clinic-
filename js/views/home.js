// Home: one big search box, plus today's lists.

import { api, session } from '../api.js';
import { t } from '../i18n.js';
import { h, clear, debounce, fmtDate, sexLabel, ageLabel, todayLocal, errorMessage } from '../ui.js';

function patientTable(patients, { go }) {
  if (!patients.length) return h('p', { class: 'muted empty' }, t('no_results'));
  return h('table', { class: 'table clickable' },
    h('thead', {}, h('tr', {},
      h('th', { class: 'num' }, t('file_no')), h('th', {}, t('name')), h('th', {}, t('phone')),
      h('th', {}, t('age')), h('th', {}, t('sex')))),
    h('tbody', {}, patients.map(p => h('tr', {
      tabindex: 0,
      onclick: () => go(`/patients/${p.id}`),
      onkeydown: e => { if (e.key === 'Enter') go(`/patients/${p.id}`); },
    },
    h('td', { class: 'num' }, h('b', {}, p.file_no)),
    h('td', { dir: 'auto' }, p.full_name),
    h('td', { dir: 'ltr', class: 'mono' }, p.phone || '—'),
    h('td', {}, ageLabel(p)),
    h('td', {}, sexLabel(p.sex))))));
}

function dayList(title, rows, { go }) {
  return h('div', { class: 'card' },
    h('h2', {}, title, ' ', h('span', { class: 'count' }, rows.length)),
    rows.length
      ? h('ul', { class: 'day-list' }, rows.map(v => h('li', { onclick: () => go(`/patients/${v.patient.id}`), tabindex: 0,
          onkeydown: e => { if (e.key === 'Enter') go(`/patients/${v.patient.id}`); } },
        h('span', { class: 'fileno' }, v.patient.file_no),
        h('span', { dir: 'auto', class: 'grow' }, v.patient.full_name),
        h('span', { dir: 'ltr', class: 'mono muted' }, v.patient.phone || ''))))
      : h('p', { class: 'muted empty' }, t('nobody')));
}

export async function homeView(root, params, ctx) {
  const input = h('input', {
    id: 'patientSearch', class: 'search-input', type: 'search', placeholder: t('search_placeholder'),
    autocomplete: 'off', dir: 'auto', 'aria-label': t('search'),
  });
  const resultsTitle = h('h2', {}, t('recent_patients'));
  const results = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  const today = todayLocal();
  const side = h('div', { class: 'side' });

  clear(root,
    h('div', { class: 'home' },
      h('div', { class: 'home-main' },
        h('div', { class: 'search-row' },
          input,
          h('a', { class: 'btn primary', href: '#/patients/new' }, '+ ', t('new_patient'))),
        h('div', { class: 'card' }, resultsTitle, results)),
      side));

  let seq = 0;
  async function search() {
    const q = input.value.trim();
    const my = ++seq;
    try {
      const { patients } = await api.get(`/api/patients?q=${encodeURIComponent(q)}&limit=25`);
      if (my !== seq) return; // a newer search finished first
      resultsTitle.textContent = q ? t('results') : t('recent_patients');
      clear(results, patientTable(patients, ctx));
    } catch (e) {
      if (my === seq) clear(results, h('div', { class: 'form-error' }, errorMessage(e)));
    }
  }
  input.addEventListener('input', debounce(search, 250));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const first = results.querySelector('tbody tr');
      if (first) first.click();
    }
  });
  input.focus();
  search();

  const [seen, due] = await Promise.all([
    api.get(`/api/visits?date=${today}`).catch(() => ({ visits: [] })),
    api.get(`/api/visits?date=${today}&by=next_visit`).catch(() => ({ visits: [] })),
  ]);
  clear(side, dayList(`${t('due_today')} · ${fmtDate(today)}`, due.visits, ctx), dayList(t('seen_today'), seen.visits, ctx));
}
