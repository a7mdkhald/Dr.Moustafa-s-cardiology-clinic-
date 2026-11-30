// Home: one big search box, plus today's lists.

import { api, session } from '../api.js';
import { t } from '../i18n.js';
import { h, clear, debounce, sexLabel, ageLabel, errorMessage, toast } from '../ui.js';
import { todayBoard, addToList } from './today.js';

function patientTable(patients, { go }, onAdded) {
  if (!patients.length) return h('p', { class: 'muted empty' }, t('no_results'));
  return h('table', { class: 'table clickable' },
    h('thead', {}, h('tr', {},
      h('th', { class: 'num' }, t('file_no')), h('th', {}, t('name')), h('th', {}, t('phone')),
      h('th', {}, t('age')), h('th', {}, t('sex')), h('th', {}))),
    h('tbody', {}, patients.map(p => h('tr', {
      tabindex: 0,
      onclick: () => go(`/patients/${p.id}`),
      onkeydown: e => { if (e.key === 'Enter') go(`/patients/${p.id}`); },
    },
    h('td', { class: 'num' }, h('b', {}, p.file_no)),
    h('td', { dir: 'auto' }, p.full_name),
    h('td', { dir: 'ltr', class: 'mono' }, p.phone || '—'),
    h('td', {}, ageLabel(p)),
    h('td', {}, sexLabel(p.sex)),
    h('td', { class: 'row-actions' }, addTodayBtn(p, onAdded))))));
}

function addTodayBtn(p, onAdded) {
  const btn = h('button', { type: 'button', class: 'btn sm', title: t('added_today') }, t('add_today'));
  btn.addEventListener('click', async e => {
    e.stopPropagation();
    btn.disabled = true;
    try { await addToList(p.id); onAdded(); } catch (err) { toast(errorMessage(err), 'error'); }
    btn.disabled = false;
  });
  btn.addEventListener('keydown', e => e.stopPropagation());
  return btn;
}

export async function homeView(root, params, ctx) {
  const input = h('input', {
    id: 'patientSearch', class: 'search-input', type: 'search', placeholder: t('search_placeholder'),
    autocomplete: 'off', dir: 'auto', 'aria-label': t('search'),
  });
  const resultsTitle = h('h2', {}, t('recent_patients'));
  const results = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  const board = todayBoard(ctx);
  const side = h('div', { class: 'side' }, board.card);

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
      clear(results, patientTable(patients, ctx, board.reload));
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
}
