// The day's list. The assistant books and checks patients in; the doctor sees the queue and starts visits.

import { api, session } from '../api.js';
import { t, lang } from '../i18n.js';
import { h, clear, fmtDate, todayLocal, addDays, addMonths, toast, errorMessage, modal, field, formError, busy, debounce } from '../ui.js';

const timeOf = iso => (iso ? new Date(iso).toLocaleTimeString(lang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
const isAssistant = () => session.user?.role === 'reception';

export const setAppointmentStatus = (id, status) => api.patch(`/api/appointments/${id}`, { status });

export function statusTag(status) {
  return h('span', { class: `tag st-${status}` }, t(`status_${status}`));
}

/** Book a patient on a date. With no patient given, the modal starts with a patient search. */
export function bookingModal({ patient = null, date = todayLocal(), onDone = () => {} } = {}) {
  let chosen = patient;
  const dateInput = h('input', { type: 'date', value: date, required: true });
  const note = h('input', { maxlength: 300, dir: 'auto' });
  const here = h('input', { type: 'checkbox' });
  const hereRow = h('label', { class: 'check' }, here, ' ', t('arrived_now'));
  const syncHere = () => { hereRow.hidden = dateInput.value !== todayLocal(); if (hereRow.hidden) here.checked = false; };
  dateInput.addEventListener('input', syncHere);
  const quick = (label, fn) => h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { dateInput.value = fn(todayLocal()); syncHere(); } }, label);

  // patient picker
  const pickBox = h('div', { class: 'picker' });
  function showChosen() {
    clear(pickBox, h('div', { class: 'chosen' },
      h('span', { class: 'fileno' }, chosen.file_no), h('b', { dir: 'auto' }, chosen.full_name),
      chosen.phone ? h('span', { class: 'muted mono', dir: 'ltr' }, chosen.phone) : null,
      patient ? null : h('button', { type: 'button', class: 'link-btn', onclick: () => { chosen = null; showSearch(); } }, t('change'))));
  }
  function showSearch() {
    const q = h('input', { type: 'search', placeholder: t('search_patient_ph'), dir: 'auto', autocomplete: 'off' });
    const list = h('ul', { class: 'pick-list' });
    const run = debounce(async () => {
      try {
        const { patients } = await api.get(`/api/patients?q=${encodeURIComponent(q.value.trim())}&limit=8`);
        clear(list, patients.map(p => h('li', { tabindex: 0, onclick: () => { chosen = p; showChosen(); }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); chosen = p; showChosen(); } } },
          h('span', { class: 'fileno' }, p.file_no), h('span', { dir: 'auto' }, p.full_name), h('span', { class: 'muted mono', dir: 'ltr' }, p.phone || ''))));
        if (!patients.length) clear(list, h('li', { class: 'muted' }, t('no_results')));
      } catch (e) { clear(list, h('li', { class: 'form-error' }, errorMessage(e))); }
    }, 200);
    q.addEventListener('input', run);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('li[tabindex]')?.click(); } });
    clear(pickBox, q, list, h('a', { class: 'link-btn', href: '#/patients/new', onclick: () => close() }, `+ ${t('new_patient')}`));
    run();
    setTimeout(() => q.focus(), 50);
  }
  chosen ? showChosen() : showSearch();

  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, t('book'));
  const form = h('form', { class: 'booking', onsubmit: async e => {
    e.preventDefault();
    formError(form, null);
    if (!chosen) return formError(form, `${t('choose_patient')}: ${t('required')}`);
    await busy(saveBtn, async () => {
      try {
        await api.post('/api/appointments', { patient_id: chosen.id, date: dateInput.value, status: here.checked ? 'arrived' : 'scheduled', note: note.value });
        toast(t('booked'), 'ok');
        close();
        onDone(dateInput.value);
      } catch (err) { formError(form, err); }
    });
  } },
  h('h2', {}, t('book')),
  // A <div>, not a <label>: a label would forward clicks on the list to the "change" button.
  h('div', { class: 'field' }, h('span', { class: 'lbl' }, t('choose_patient')), pickBox),
  field(t('date'), dateInput),
  h('div', { class: 'quick' }, quick(t('go_today'), d => d), quick(t('in_1w'), d => addDays(d, 7)), quick(t('in_2w'), d => addDays(d, 14)),
    quick(t('in_1m'), d => addMonths(d, 1)), quick(t('in_3m'), d => addMonths(d, 3))),
  hereRow,
  field(`${t('note')} (${t('optional')})`, note),
  h('div', { class: 'actions' }, saveBtn));
  const close = modal(form);
  syncHere();
}

/** The day board used on both home pages. */
export function dayBoard({ go }) {
  const assistant = isAssistant();
  let day = todayLocal();
  let followToday = true; // keep showing "today" even after midnight
  const dateInput = h('input', { type: 'date', value: day, class: 'date-sm', 'aria-label': t('date') });
  const shift = n => { day = addDays(day, n); dateInput.value = day; followToday = day === todayLocal(); load(); };
  const title = h('h2', {});
  const summary = h('div', { class: 'board-summary muted small' });
  const body = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  const requestedBox = h('div');

  const card = h('div', { class: 'card board' },
    h('div', { class: 'board-head' },
      title,
      h('div', { class: 'day-nav' },
        h('button', { type: 'button', class: 'btn sm ghost', title: t('prev_day'), onclick: () => shift(-1) }, lang() === 'ar' ? '›' : '‹'),
        dateInput,
        h('button', { type: 'button', class: 'btn sm ghost', title: t('next_day'), onclick: () => shift(1) }, lang() === 'ar' ? '‹' : '›'),
        h('button', { type: 'button', class: 'btn sm', onclick: () => { day = todayLocal(); dateInput.value = day; followToday = true; load(); } }, t('go_today'))),
      assistant ? h('button', { type: 'button', class: 'btn primary', onclick: () => bookingModal({ date: day, onDone: d => { day = d; dateInput.value = d; followToday = d === todayLocal(); load(); } }) }, '+ ', t('book')) : null),
    summary, body, requestedBox);
  dateInput.addEventListener('change', () => { day = dateInput.value || todayLocal(); followToday = day === todayLocal(); load(); });

  async function act(a, status, btn) {
    btn.disabled = true;
    try { await setAppointmentStatus(a.id, status); await load(); } catch (e) { toast(errorMessage(e), 'error'); btn.disabled = false; }
  }

  function actions(a) {
    const b = (label, status, cls = '') => {
      const el = h('button', { type: 'button', class: `btn sm ${cls}` }, label);
      el.addEventListener('click', e => { e.stopPropagation(); act(a, status, el); });
      return el;
    };
    if (assistant) {
      return {
        scheduled: [b(t('mark_arrived'), 'arrived', 'primary'), b(t('cancel_appt'), 'cancelled', 'ghost')],
        arrived: [b(t('mark_done'), 'done'), b(t('undo'), 'scheduled', 'ghost')],
        done: [b(t('undo'), 'arrived', 'ghost')],
        cancelled: [b(t('restore'), 'scheduled', 'ghost')],
      }[a.status];
    }
    const start = h('a', { class: 'btn sm primary', href: `#/patients/${a.patient.id}/visits/new?appt=${a.id}`, onclick: e => e.stopPropagation() }, t('start_visit'));
    return {
      scheduled: [b(t('mark_arrived'), 'arrived')],
      arrived: [start, b(t('mark_done'), 'done')],
      done: [b(t('undo'), 'arrived', 'ghost')],
      cancelled: [],
    }[a.status];
  }

  async function load() {
    title.textContent = day === todayLocal() ? (assistant ? t('today_list') : t('queue_title')) : `${t('list_for')} ${fmtDate(day)}`;
    let res;
    try { res = await api.get(`/api/appointments?date=${day}&since=${encodeURIComponent(new Date(`${day}T00:00:00`).toISOString())}`); } catch (e) { clear(body, h('div', { class: 'form-error' }, errorMessage(e))); return; }
    const c = res.counts;
    clear(summary, [
      `${t('status_arrived')}: ${c.arrived}`, `${t('status_scheduled')}: ${c.scheduled}`, `${t('status_done')}: ${c.done}`,
    ].join('   ·   '));
    const rows = res.appointments.filter(a => a.status !== 'cancelled' || assistant);
    clear(body, rows.length ? h('ul', { class: 'day-list' }, rows.map(a => h('li', {
      class: `st-row st-${a.status}`, tabindex: 0,
      onclick: () => go(`/patients/${a.patient.id}`),
      onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) go(`/patients/${a.patient.id}`); },
    },
    statusTag(a.status),
    h('span', { class: 'fileno' }, a.patient.file_no),
    h('span', { class: 'grow' },
      h('span', { dir: 'auto', class: 'pname' }, a.status === 'done' ? '✓ ' : '', a.patient.full_name),
      h('span', { class: 'muted small sub' },
        [a.carried_over ? t('carried_over') : '',
          a.status === 'done' && a.done_at ? t('done_time', { t: timeOf(a.done_at) }) : a.arrived_at ? t('arrived_time', { t: timeOf(a.arrived_at) }) : '',
          a.note || ''].filter(Boolean).join(' · '))),
    h('span', { class: 'row-actions' }, actions(a))))) : h('p', { class: 'muted empty' }, t('today_empty')));

    // Follow-ups the doctor asked for on this day, not booked yet (assistant books them with one click).
    if (assistant && res.requested.length) {
      clear(requestedBox, h('div', { class: 'requested' },
        h('h3', {}, t('requested_title'), ' ', h('span', { class: 'count' }, res.requested.length)),
        h('ul', { class: 'day-list' }, res.requested.map(p => {
          const btn = h('button', { type: 'button', class: 'btn sm primary' }, t('book_short'));
          btn.addEventListener('click', async e => {
            e.stopPropagation();
            btn.disabled = true;
            try { await api.post('/api/appointments', { patient_id: p.id, date: day, status: 'scheduled' }); toast(t('booked'), 'ok'); load(); }
            catch (err) { toast(errorMessage(err), 'error'); btn.disabled = false; }
          });
          return h('li', { tabindex: 0, onclick: () => go(`/patients/${p.id}`) },
            h('span', { class: 'fileno' }, p.file_no), h('span', { class: 'grow', dir: 'auto' }, p.full_name),
            h('span', { class: 'muted mono', dir: 'ltr' }, p.phone || ''), btn);
        }))));
    } else {
      clear(requestedBox);
    }
  }

  load();
  // Keep both screens in sync: refresh every 30 s while the page is visible, and roll over at midnight.
  const timer = setInterval(() => {
    if (document.hidden || document.querySelector('.modal-overlay')) return;
    if (followToday && day !== todayLocal()) { day = todayLocal(); dateInput.value = day; }
    load();
  }, 30000);
  const onVisible = () => { if (!document.hidden) load(); };
  document.addEventListener('visibilitychange', onVisible);
  return { card, reload: load, stop: () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); } };
}
