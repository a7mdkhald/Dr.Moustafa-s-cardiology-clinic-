// Today's list: expected → waiting (arrived) → done. Used on the home page.

import { api, session } from '../api.js';
import { t, lang } from '../i18n.js';
import { h, clear, fmtDate, todayLocal, toast, errorMessage } from '../ui.js';

const timeOf = iso => (iso ? new Date(iso).toLocaleTimeString(lang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

export async function setAppointmentStatus(id, status) {
  return api.patch(`/api/appointments/${id}`, { status });
}

/** Add a patient to a day's list (default: today, as "arrived"). */
export async function addToList(patientId, { date = todayLocal(), status = 'arrived' } = {}) {
  const res = await api.post('/api/appointments', { patient_id: patientId, date, status });
  toast(t('added_today'), 'ok');
  return res.appointment;
}

export function statusTag(status) {
  return h('span', { class: `tag st-${status}` }, t(`status_${status}`));
}

export function todayBoard({ go }) {
  let day = todayLocal();
  let filter = 'active';
  const dateInput = h('input', { type: 'date', value: day, class: 'date-sm' });
  const chips = h('div', { class: 'filter-chips' });
  const body = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  const title = h('h2', {}, t('today_list'));
  const card = h('div', { class: 'card today' },
    h('div', { class: 'today-head' }, title, dateInput),
    chips, body);

  dateInput.addEventListener('change', () => { day = dateInput.value || todayLocal(); load(); });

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
    const visitLink = session.isDoctor && a.status === 'arrived'
      ? h('a', { class: 'btn sm primary', href: `#/patients/${a.patient.id}/visits/new`, onclick: e => e.stopPropagation() }, t('start_visit')) : null;
    switch (a.status) {
      case 'scheduled': return [b(t('mark_arrived'), 'arrived', 'primary'), b(t('mark_done'), 'done'), b('✕', 'cancelled', 'ghost')];
      case 'arrived': return [visitLink, b(t('mark_done'), 'done', session.isDoctor ? '' : 'primary'), b(t('undo'), 'scheduled', 'ghost')];
      case 'done': return [b(t('undo'), 'arrived', 'ghost')];
      default: return [b(t('restore'), 'scheduled', 'ghost')];
    }
  }

  async function load() {
    title.textContent = day === todayLocal() ? t('today_list') : `${t('list_for')} ${fmtDate(day)}`;
    let res;
    try { res = await api.get(`/api/appointments?date=${day}`); } catch (e) { clear(body, h('div', { class: 'form-error' }, errorMessage(e))); return; }
    const c = res.counts;
    const chip = (key, label, n) => h('button', { type: 'button', class: `chip-filter ${filter === key ? 'on' : ''}`, onclick: () => { filter = key; render(); } },
      label, ' ', h('span', { class: 'count' }, n));
    const render = () => {
      clear(chips,
        chip('active', `${t('status_arrived')} + ${t('status_scheduled')}`, c.arrived + c.scheduled),
        chip('arrived', t('status_arrived'), c.arrived),
        chip('done', t('status_done'), c.done),
        chip('all', t('all'), res.appointments.length));
      const rows = res.appointments.filter(a => filter === 'all' || (filter === 'active' ? ['arrived', 'scheduled'].includes(a.status) : a.status === filter));
      if (!rows.length) return clear(body, h('p', { class: 'muted empty' }, t('today_empty')));
      clear(body, h('ul', { class: 'day-list' }, rows.map(a => h('li', {
        class: `st-row st-${a.status}`, tabindex: 0,
        onclick: () => go(`/patients/${a.patient.id}`),
        onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) go(`/patients/${a.patient.id}`); },
      },
      statusTag(a.status),
      h('span', { class: 'fileno' }, a.patient.file_no),
      h('span', { class: 'grow' },
        h('span', { dir: 'auto' }, a.patient.full_name),
        h('span', { class: 'muted small sub' },
          a.status === 'done' && a.done_at ? t('done_time', { t: timeOf(a.done_at) })
            : a.arrived_at ? t('arrived_time', { t: timeOf(a.arrived_at) })
              : a.source === 'walk_in' ? t('walk_in') : '')),
      h('span', { class: 'row-actions' }, actions(a))))));
    };
    render();
  }

  load();
  return { card, reload: load };
}
