// Home page. Assistant: the day's appointments + booking. Doctor: today's queue. Both: patient search.

import { api, session } from '../api.js';
import { t } from '../i18n.js';
import { h, clear, debounce, sexLabel, ageLabel, errorMessage } from '../ui.js';
import { dayBoard, bookingModal } from './today.js';

function patientList(patients, { go }, onBooked) {
  if (!patients.length) return h('p', { class: 'muted empty' }, t('no_results'));
  const assistant = session.user?.role === 'reception';
  return h('ul', { class: 'patient-list' }, patients.map(p => {
    const open = () => go(`/patients/${p.id}`);
    const book = assistant ? h('button', { type: 'button', class: 'btn sm', onclick: e => { e.stopPropagation(); bookingModal({ patient: p, onDone: onBooked }); },
      onkeydown: e => e.stopPropagation() }, t('book_short')) : null;
    return h('li', { tabindex: 0, onclick: open, onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); } },
      h('span', { class: 'fileno' }, p.file_no),
      h('span', { class: 'grow' },
        h('span', { dir: 'auto', class: 'pname' }, p.full_name),
        h('span', { class: 'muted small sub' }, [ageLabel(p), sexLabel(p.sex)].filter(x => x !== '—').join(' · '),
          p.phone ? h('span', { class: 'mono', dir: 'ltr' }, `  ${p.phone}`) : null)),
      book);
  }));
}

export async function homeView(root, params, ctx) {
  const assistant = session.user?.role === 'reception';
  const input = h('input', {
    id: 'patientSearch', class: 'search-input', type: 'search', placeholder: t('search_placeholder'),
    autocomplete: 'off', dir: 'auto', 'aria-label': t('search'),
  });
  const resultsTitle = h('h2', {}, t('recent_patients'));
  const results = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  const board = dayBoard(ctx);

  clear(root,
    h('div', { class: 'home' },
      h('div', { class: 'home-board' }, board.card),
      h('div', { class: 'home-search' },
        h('div', { class: 'search-row' },
          input,
          assistant ? h('a', { class: 'btn primary', href: '#/patients/new' }, '+ ', t('new_patient')) : null),
        h('div', { class: 'card' }, resultsTitle, results))));

  let seq = 0;
  async function search() {
    const q = input.value.trim();
    const my = ++seq;
    try {
      const { patients } = await api.get(`/api/patients?q=${encodeURIComponent(q)}&limit=25`);
      if (my !== seq) return; // a newer search finished first
      resultsTitle.textContent = q ? t('results') : t('recent_patients');
      clear(results, patientList(patients, ctx, () => board.reload()));
    } catch (e) {
      if (my === seq) clear(results, h('div', { class: 'form-error' }, errorMessage(e)));
    }
  }
  input.addEventListener('input', debounce(search, 250));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') results.querySelector('li[tabindex]')?.click();
  });
  input.focus();
  search();
  return () => board.stop();
}
