// Patient file: header, problems, current meds, BP trend, visit timeline, investigations, card images.

import { api, session, fileUrl } from '../api.js';
import { t } from '../i18n.js';
import {
  h, clear, fmtDate, fmtDateTime, sexLabel, ageLabel, toast, armed, errorMessage, modal, select, busy, todayLocal,
} from '../ui.js';
import { uploadFiles } from '../files.js';
import { takePhotos } from '../camera.js';
import { bookingModal, setAppointmentStatus, statusTag } from './today.js';

export async function patientView(root, { id }, ctx) {
  const doctor = session.isDoctor;
  const today = todayLocal();
  const [file, visitsRes, attRes, invRes, apptRes] = await Promise.all([
    api.get(`/api/patients/${id}`),
    api.get(`/api/patients/${id}/visits?limit=100`),
    api.get(`/api/patients/${id}/attachments`),
    doctor ? api.get(`/api/patients/${id}/investigations`) : Promise.resolve({ investigations: [] }),
    api.get(`/api/patients/${id}/appointments?from=${today}`),
  ]);
  const p = file.patient;
  const reload = () => patientView(root, { id }, ctx);
  const todayAppt = apptRes.appointments.find(a => a.date === today);
  const nextAppt = apptRes.appointments.find(a => a.date > today);
  const todayBox = todayControls(p, todayAppt, reload);
  const fmtReg = p.registered_on ? fmtDate(p.registered_on) : fmtDate(p.created_at);
  // The doctor's requested follow-up that has not been booked yet (shown to the assistant).
  const requested = file.summary.next_visit && file.summary.next_visit >= today
    && !apptRes.appointments.some(a => a.date === file.summary.next_visit) ? file.summary.next_visit : null;
  const filesByInv = {};
  for (const a of attRes.attachments) if (a.investigation_id) (filesByInv[a.investigation_id] ||= []).push(a);

  // ---------- header ----------
  const header = h('div', { class: 'card patient-head' },
    h('div', { class: 'ph-main' },
      h('div', { class: 'ph-title' },
        h('span', { class: 'fileno big', title: t('file_no') }, p.file_no),
        h('h1', { dir: 'auto' }, p.full_name)),
      h('div', { class: 'ph-meta' },
        h('span', {}, `${t('age')}: ${ageLabel(p)}`),
        h('span', {}, `${t('sex')}: ${sexLabel(p.sex)}`),
        p.phone ? h('span', { dir: 'ltr', class: 'mono' }, '☎ ', p.phone) : null,
        p.phone2 ? h('span', { dir: 'ltr', class: 'mono' }, '☎ ', p.phone2) : null),
      h('div', { class: 'ph-meta' },
        h('span', {}, `${t('last_visit')}: ${fmtDate(file.summary.last_visit)}`),
        nextAppt ? h('span', {}, `${t('next_appt')}: ${fmtDate(nextAppt.date)}`) : null,
        h('span', {}, p.created_by_name ? t('registered_by', { d: fmtReg, u: p.created_by_name }) : t('registered_on_only', { d: fmtReg }))),
      todayBox,
      p.diagnosis ? h('div', { class: 'dx-box' }, h('span', { class: 'dx-label' }, t('diagnosis')), h('div', { class: 'pre', dir: 'auto' }, p.diagnosis)) : null),
    h('div', { class: 'ph-actions' },
      doctor ? h('a', { class: 'btn primary', href: `#/patients/${id}/visits/new` }, '+ ', t('new_visit')) : null,
      !doctor ? h('button', { class: 'btn primary', type: 'button', onclick: () => bookingModal({ patient: p, onDone: reload }) }, '+ ', t('book')) : null,
      h('a', { class: 'btn', href: `#/patients/${id}/edit` }, t('edit')),
      doctor ? h('button', { class: 'btn ghost', type: 'button', onclick: () => showHistory('patient', id) }, t('history')) : null));

  const filesCard = filesSection(id, attRes.attachments, reload);

  if (!doctor) {
    const upcoming = apptRes.appointments.filter(a => a.date >= today);
    clear(root, h('div', { class: 'patient' },
      header,
      h('div', { class: 'cols' },
        h('div', {},
          h('div', { class: 'card' },
            h('h2', {}, t('upcoming')),
            requested ? h('div', { class: 'requested-line' }, h('span', {}, t('requested_by_doctor', { d: fmtDate(requested) })),
              h('button', { class: 'btn sm primary', type: 'button', onclick: () => bookingModal({ patient: p, date: requested, onDone: reload }) }, t('book_short'))) : null,
            upcoming.length ? h('ul', { class: 'day-list' }, upcoming.map(a => h('li', {},
              statusTag(a.status), h('b', {}, fmtDate(a.date)), a.note ? h('span', { class: 'muted small', dir: 'auto' }, a.note) : null,
              a.status === 'scheduled' ? h('span', { class: 'row-actions' }, cancelBtn(a, reload)) : null)))
              : h('p', { class: 'muted' }, t('no_upcoming'))),
          h('div', { class: 'card' }, h('h2', {}, t('visit_dates')),
          visitsRes.visits.length
            ? h('ul', { class: 'plain' }, visitsRes.visits.map(v => h('li', {}, fmtDate(v.visit_date), ' · ', t(`type_${v.visit_type}`),
                v.next_visit ? h('span', { class: 'muted' }, ` → ${t('next_visit')}: ${fmtDate(v.next_visit)}`) : null)))
            : h('p', { class: 'muted' }, t('no_visits')))),
        filesCard)));
    return;
  }

  clear(root, h('div', { class: 'patient' },
    header,
    h('div', { class: 'cols doctor' },
      h('div', { class: 'col-main' },
        h('div', { class: 'card' },
          h('h2', {}, t('visits'), ' ', h('span', { class: 'count' }, visitsRes.visits.length)),
          visitsRes.visits.length ? visitsRes.visits.map(v => visitCard(v, ctx, reload, filesByInv)) : h('p', { class: 'muted' }, t('no_visits'))),
        filesCard),
      h('div', { class: 'col-side' },
        problemsCard(id, file.problems, reload),
        medsCard(file.current_medications),
        vitalsCard(visitsRes.visits),
        invCard(invRes.investigations, filesByInv)))));
}

// ---------- visits ----------

/** Vitals as labelled chips: label in the UI language, value always left-to-right. */
export function vitalsChips(v) {
  const chip = (label, value, unit, cls = '') => h('span', { class: `vital ${cls}` },
    h('span', { class: 'vital-lbl' }, label), h('bdi', { class: 'vital-val', dir: 'ltr' }, value, unit ? h('small', {}, ` ${unit}`) : null));
  const out = [];
  if (v.bp_sys && v.bp_dia) out.push(chip(t('vital_bp'), `${v.bp_sys}/${v.bp_dia}`, t('mmhg'), v.bp_sys >= 140 || v.bp_dia >= 90 ? 'high' : ''));
  if (v.pulse) out.push(chip(t('vital_pulse'), v.pulse, t('bpm'), v.pulse > 100 || v.pulse < 50 ? 'high' : ''));
  if (v.spo2) out.push(chip(t('vital_spo2'), v.spo2, '%', v.spo2 < 94 ? 'high' : ''));
  if (v.weight_kg) out.push(chip(t('vital_weight'), v.weight_kg, 'kg'));
  return out.length ? h('div', { class: 'vitals-row' }, out) : null;
}

export function visitCard(v, ctx, reload, filesByInv = {}, { readOnly = false, open = true } = {}) {
  const notes = ['complaint', 'examination', 'assessment', 'plan'].filter(k => v[k]);
  const delBtn = h('button', { class: 'btn danger sm', type: 'button' }, t('delete'));
  delBtn.addEventListener('click', async () => {
    if (!armed(delBtn)) return;
    try { await api.del(`/api/visits/${v.id}`); toast(t('deleted'), 'ok'); reload(); } catch (e) { toast(errorMessage(e), 'error'); }
  });
  const body = [
    vitalsChips(v),
    notes.length ? h('dl', { class: 'notes' }, notes.map(k => [h('dt', {}, t(k)), h('dd', { dir: 'auto', class: 'pre' }, v[k])])) : null,
    v.rx_items?.length ? rxTable(v.rx_items) : null,
    v.investigations?.length ? h('ul', { class: 'inv-inline' }, v.investigations.map(i =>
      h('li', {},
        h('span', { class: `tag inv-${i.type}` }, t(`inv_${i.type}`)), ' ',
        h('b', {}, i.name), i.result ? `: ${i.result}` : '', i.unit ? ` ${i.unit}` : '',
        invFiles(v.patient_id, i, filesByInv[i.id] || [], reload, { readOnly })))) : null,
    v.next_visit ? h('div', { class: 'muted small' }, `${t('requested_followup')}: ${fmtDate(v.next_visit)}`) : null,
  ];
  const head = [
    h('b', {}, fmtDate(v.visit_date)),
    h('span', { class: `tag type-${v.visit_type}` }, t(`type_${v.visit_type}`)),
    v.assessment ? h('span', { class: 'muted small head-dx', dir: 'auto' }, v.assessment.split('\n')[0].slice(0, 60)) : null,
    h('span', { class: 'push-end row-actions' },
      h('a', { class: 'btn sm', href: `#/visits/${v.id}/print`, onclick: e => e.stopPropagation() }, '🖨 ', t('print')),
      readOnly ? null : h('a', { class: 'btn sm', href: `#/visits/${v.id}/edit` }, t('edit')),
      readOnly ? null : delBtn),
  ];
  if (readOnly) {
    // Collapsible: the newest past visit opens, older ones show only their header line.
    return h('details', { class: 'visit', open }, h('summary', {}, head), body);
  }
  return h('article', { class: 'visit' }, h('header', {}, head), body);
}

export function rxTable(items) {
  return h('table', { class: 'table rx', dir: 'ltr' },
    h('tbody', {}, items.map(r => h('tr', { class: r.status === 'stopped' ? 'stopped' : '' },
      h('td', {}, h('b', {}, r.drug_name)),
      h('td', {}, r.dose || ''),
      h('td', {}, r.frequency || ''),
      h('td', {}, r.duration || ''),
      h('td', { class: 'muted', dir: 'auto' }, r.instructions || ''),
      h('td', {}, r.status && r.status !== 'new' ? h('span', { class: `tag rx-${r.status}` }, t(`rx_${r.status}`)) : '')))));
}

// ---------- side cards ----------

function problemsCard(patientId, problems, reload) {
  const input = h('input', { placeholder: 'e.g. AF, HTN, DM', dir: 'auto', maxlength: 200 });
  const add = async e => {
    e.preventDefault();
    if (!input.value.trim()) return;
    try { await api.post(`/api/patients/${patientId}/problems`, { name: input.value }); reload(); } catch (err) { toast(errorMessage(err), 'error'); }
  };
  const setStatus = async (pr, status) => {
    try { await api.patch(`/api/problems/${pr.id}`, { status }); reload(); } catch (err) { toast(errorMessage(err), 'error'); }
  };
  return h('div', { class: 'card' },
    h('h2', {}, t('problems')),
    problems.length ? h('ul', { class: 'chips' }, problems.map(pr => h('li', { class: `chip ${pr.status}` },
      h('span', { dir: 'auto' }, pr.name),
      pr.status === 'active'
        ? h('button', { class: 'chip-btn', type: 'button', title: t('resolve'), onclick: () => setStatus(pr, 'resolved') }, '✓')
        : h('button', { class: 'chip-btn', type: 'button', title: t('reactivate'), onclick: () => setStatus(pr, 'active') }, '↺')))) : null,
    h('form', { class: 'inline-form', onsubmit: add }, input, h('button', { class: 'btn sm', type: 'submit' }, t('add_problem'))));
}

function medsCard(meds) {
  return h('div', { class: 'card' },
    h('h2', {}, t('current_meds')),
    meds.length
      ? [rxTable(meds), h('div', { class: 'muted small' }, `${t('since')} ${fmtDate(meds[0].since_visit)}`)]
      : h('p', { class: 'muted' }, t('none')));
}

export function vitalsCard(visits) {
  const withVitals = visits.filter(v => v.bp_sys || v.pulse || v.spo2 || v.weight_kg);
  if (!withVitals.length) return null;
  const latest = withVitals[0];
  const pts = withVitals.filter(v => v.bp_sys && v.bp_dia).slice(0, 20).reverse();
  let chart = null;
  if (pts.length >= 2) {
    const W = 320, H = 150, L = 34, R = 10, T = 12, B = 22;
    const vals = pts.flatMap(v => [v.bp_sys, v.bp_dia]);
    const min = Math.min(60, ...vals) - 5, max = Math.max(160, ...vals) + 5;
    const x = i => L + (i * (W - L - R)) / (pts.length - 1);
    const y = v => T + ((max - v) * (H - T - B)) / (max - min);
    const NS = 'http://www.w3.org/2000/svg';
    const s = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text != null) el.textContent = text;
      return el;
    };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bp-chart', role: 'img', 'aria-label': t('bp_trend') });
    for (const g of [80, 120, 140]) {
      if (g < min || g > max) continue;
      svg.append(s('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), class: `grid g${g}` }), s('text', { x: L - 4, y: y(g) + 4, class: 'axis', 'text-anchor': 'end' }, g));
    }
    for (const [key, cls] of [['bp_sys', 'sys'], ['bp_dia', 'dia']]) {
      svg.append(s('polyline', { points: pts.map((v, i) => `${x(i)},${y(v[key])}`).join(' '), class: `line ${cls}` }));
      pts.forEach((v, i) => {
        const c = s('circle', { cx: x(i), cy: y(v[key]), r: 3.5, class: `dot ${cls}` });
        c.append(s('title', {}, `${fmtDate(v.visit_date)}: ${v.bp_sys}/${v.bp_dia}`));
        svg.append(c);
      });
      const last = pts[pts.length - 1];
      svg.append(s('text', { x: x(pts.length - 1) - 4, y: y(last[key]) + (cls === 'sys' ? -7 : 14), class: `val ${cls}`, 'text-anchor': 'end' }, last[key]));
    }
    svg.append(s('text', { x: L, y: H - 5, class: 'axis' }, fmtDate(pts[0].visit_date)),
      s('text', { x: W - R, y: H - 5, class: 'axis', 'text-anchor': 'end' }, fmtDate(pts[pts.length - 1].visit_date)));
    chart = h('div', {},
      h('div', { class: 'legend' },
        h('span', { class: 'lg sys' }, t('systolic')), h('span', { class: 'lg dia' }, t('diastolic')), h('span', { class: 'muted small' }, t('mmhg'))),
      svg);
  }
  const cell = (val, bad) => h('td', { class: bad ? 'bad' : '', dir: 'ltr' }, val ?? '—');
  const table = h('table', { class: 'table compact vitals-table' },
    h('thead', {}, h('tr', {}, [t('date'), t('vital_bp'), t('vital_pulse'), t('vital_spo2'), t('vital_weight')].map(x => h('th', {}, x)))),
    h('tbody', {}, withVitals.slice(0, 8).map(v => h('tr', {},
      h('td', { class: 'nowrap' }, fmtDate(v.visit_date)),
      cell(v.bp_sys && v.bp_dia ? `${v.bp_sys}/${v.bp_dia}` : null, v.bp_sys >= 140 || v.bp_dia >= 90),
      cell(v.pulse, v.pulse && (v.pulse > 100 || v.pulse < 50)),
      cell(v.spo2 ? `${v.spo2}%` : null, v.spo2 && v.spo2 < 94),
      cell(v.weight_kg ? `${v.weight_kg}` : null, false)))));
  return h('div', { class: 'card' },
    h('h2', {}, t('vitals')),
    h('div', { class: 'muted small' }, `${t('latest')} · ${fmtDate(latest.visit_date)}`),
    vitalsChips(latest),
    chart,
    table);
}

function invCard(list, filesByInv = {}) {
  if (!list.length) return null;
  return h('div', { class: 'card' },
    h('h2', {}, t('investigations')),
    h('table', { class: 'table compact' }, h('tbody', {}, list.slice(0, 15).map(i => h('tr', {},
      h('td', { class: 'nowrap' }, fmtDate(i.done_on)),
      h('td', {}, h('span', { class: 'tag' }, t(`inv_${i.type}`))),
      h('td', { dir: 'ltr' }, h('b', {}, i.name), i.result ? `: ${i.result}` : '', i.unit ? ` ${i.unit}` : ''),
      h('td', {}, filesByInv[i.id] ? h('button', { class: 'link-btn', type: 'button', onclick: () => openViewer(filesByInv[i.id], 0, () => {}) },
        `📎 ${filesByInv[i.id].length}`) : ''))))));
}

// ---------- today's list controls ----------

function todayControls(patient, appt, reload) {
  const assistant = !session.isDoctor;
  const run = async (btn, fn) => { btn.disabled = true; try { await fn(); reload(); } catch (e) { toast(errorMessage(e), 'error'); btn.disabled = false; } };
  const btn = (label, fn, cls = '') => { const b = h('button', { type: 'button', class: `btn sm ${cls}` }, label); b.addEventListener('click', () => run(b, fn)); return b; };
  if (!appt || appt.status === 'cancelled') {
    // Only the assistant adds people to the day's list.
    return assistant ? h('div', { class: 'today-box' },
      btn(t('add_today'), () => api.post('/api/appointments', { patient_id: patient.id, date: todayLocal(), status: 'arrived' }))) : null;
  }
  const next = assistant ? {
    scheduled: [btn(t('mark_arrived'), () => setAppointmentStatus(appt.id, 'arrived'), 'primary'), cancelBtn(appt, reload)],
    arrived: [btn(t('mark_done'), () => setAppointmentStatus(appt.id, 'done')), btn(t('undo'), () => setAppointmentStatus(appt.id, 'scheduled'), 'ghost')],
    done: [btn(t('undo'), () => setAppointmentStatus(appt.id, 'arrived'), 'ghost')],
  }[appt.status] : {
    arrived: [btn(t('mark_done'), () => setAppointmentStatus(appt.id, 'done'))],
    done: [btn(t('undo'), () => setAppointmentStatus(appt.id, 'arrived'), 'ghost')],
  }[appt.status];
  return h('div', { class: 'today-box' }, h('span', { class: 'muted small' }, `${t('today_status')}:`), statusTag(appt.status), next || null);
}

function cancelBtn(appt, reload) {
  const b = h('button', { type: 'button', class: 'btn sm ghost' }, t('cancel_appt'));
  b.addEventListener('click', async () => {
    if (!armed(b, t('cancel_appt') + ' ?')) return;
    try { await setAppointmentStatus(appt.id, 'cancelled'); reload(); } catch (e) { toast(errorMessage(e), 'error'); }
  });
  return b;
}

// ---------- images on an investigation ----------

function invFiles(patientId, inv, files, reload, { readOnly = false } = {}) {
  const wrap = h('span', { class: 'inv-files' });
  files.forEach((a, idx) => {
    const tb = h('button', { type: 'button', class: 'mini-thumb', title: a.original_name || '', onclick: () => openViewer(files, idx, reload) },
      a.mime === 'application/pdf' ? 'PDF' : h('img', { alt: '' }));
    if (a.mime !== 'application/pdf') fileUrl(a.file_url).then(u => { tb.querySelector('img').src = u; }).catch(() => {});
    wrap.append(tb);
  });
  if (session.isDoctor && !readOnly) {
    const send = (btn, list) => busy(btn, async () => {
      if (!list.length) return;
      if (await uploadFiles(patientId, list, { investigation_id: inv.id })) toast(t('uploaded'), 'ok');
      reload();
    }, t('uploading_short'));
    const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true });
    const add = h('button', { type: 'button', class: 'btn sm ghost attach-btn', title: t('from_device'), onclick: () => input.click() }, t('attach'));
    const cam = h('button', { type: 'button', class: 'btn sm ghost attach-btn', title: t('take_photo') }, '📷');
    cam.addEventListener('click', async () => send(cam, await takePhotos()));
    input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; send(add, list); });
    wrap.append(add, cam, input);
  }
  return wrap;
}

// ---------- files ----------

function filesSection(patientId, attachments, reload) {
  const kind = select('kind', ['old_card', 'report', 'image', 'other'].map(k => [k, t(`kind_${k}`)]), 'old_card');
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true });
  const status = h('span', { class: 'muted small' });
  const uploadBtn = h('button', { class: 'btn', type: 'button', onclick: () => input.click() }, '⬆ ', t('from_device'));
  const camBtn = h('button', { class: 'btn primary', type: 'button' }, '📷 ', t('take_photo'));
  camBtn.addEventListener('click', async () => { const shots = await takePhotos(); if (shots.length) doUpload(shots, camBtn); });
  input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; doUpload(list, uploadBtn); });
  async function doUpload(list, btnUsed) {
    if (!list.length) return;
    const nextPage = attachments.filter(a => a.kind === kind.value && !a.investigation_id).length + 1;
    await busy(btnUsed, async () => {
      const n = await uploadFiles(patientId, list, { kind: kind.value, page: nextPage },
        (i, total) => { status.textContent = t('uploading', { n: `${i}/${total}` }); });
      status.textContent = '';
      if (n) toast(t('uploaded'), 'ok');
      reload();
    }, t('uploading', { n: list.length }));
  }

  const grid = h('div', { class: 'thumbs' });
  attachments.forEach((a, idx) => {
    const tile = h('button', { class: 'thumb', type: 'button', title: a.caption || a.original_name || '', onclick: () => openViewer(attachments, idx, reload) },
      a.mime === 'application/pdf' ? h('span', { class: 'pdf' }, 'PDF') : h('img', { alt: '', loading: 'lazy' }),
      h('span', { class: 'thumb-label' }, `${t(`kind_${a.kind}`)}${a.page ? ` · ${a.page}` : ''}`));
    if (a.mime !== 'application/pdf') fileUrl(a.file_url).then(u => { tile.querySelector('img').src = u; }).catch(() => {});
    grid.append(tile);
  });

  return h('div', { class: 'card' },
    h('h2', {}, t('files'), ' ', h('span', { class: 'count' }, attachments.length)),
    h('div', { class: 'inline-form' }, kind, camBtn, uploadBtn, status, input),
    attachments.length ? grid : h('p', { class: 'muted' }, t('no_files')));
}

function openViewer(list, start, reload) {
  let i = start;
  let zoomed = false;
  const img = h('img', { class: 'viewer-img', alt: '' });
  const caption = h('input', { placeholder: t('caption'), dir: 'auto', maxlength: 300 });
  const info = h('div', { class: 'muted small' });
  const body = h('div', { class: 'viewer-body' });
  const del = session.isDoctor ? h('button', { class: 'btn danger sm', type: 'button' }, t('delete')) : null;

  async function show() {
    const a = list[i];
    caption.value = a.caption || '';
    info.textContent = `${t(`kind_${a.kind}`)}${a.page ? ` · ${t('page')} ${a.page}` : ''} · ${fmtDateTime(a.created_at)} · ${i + 1}/${list.length}`;
    zoomed = false;
    img.classList.remove('zoomed');
    clear(body, h('div', { class: 'loading' }, t('loading')));
    try {
      const url = await fileUrl(a.file_url);
      if (a.mime === 'application/pdf') {
        clear(body, h('a', { class: 'btn primary', href: url, target: '_blank', rel: 'noopener' }, 'PDF ↗'));
      } else {
        img.src = url;
        clear(body, img);
      }
    } catch (e) { clear(body, h('div', { class: 'form-error' }, errorMessage(e))); }
  }
  img.addEventListener('click', () => { zoomed = !zoomed; img.classList.toggle('zoomed', zoomed); });
  caption.addEventListener('change', async () => {
    try { await api.patch(`/api/attachments/${list[i].id}`, { caption: caption.value }); list[i].caption = caption.value; toast(t('saved'), 'ok'); }
    catch (e) { toast(errorMessage(e), 'error'); }
  });
  del?.addEventListener('click', async () => {
    if (!armed(del)) return;
    try { await api.del(`/api/attachments/${list[i].id}`); close(); toast(t('deleted'), 'ok'); reload(); } catch (e) { toast(errorMessage(e), 'error'); }
  });
  const prev = h('button', { class: 'btn sm', type: 'button', onclick: () => { i = (i - 1 + list.length) % list.length; show(); } }, '‹');
  const next = h('button', { class: 'btn sm', type: 'button', onclick: () => { i = (i + 1) % list.length; show(); } }, '›');
  const onKey = e => { if (e.key === 'ArrowLeft') next.click(); if (e.key === 'ArrowRight') prev.click(); };
  document.addEventListener('keydown', onKey);
  const close = modal(h('div', { class: 'viewer' },
    body,
    h('div', { class: 'viewer-bar' }, list.length > 1 ? prev : null, list.length > 1 ? next : null, caption, del),
    info), { wide: true, onClose: () => document.removeEventListener('keydown', onKey) });
  show();
}

// ---------- audit history ----------

async function showHistory(entity, id) {
  const body = h('div', {}, h('div', { class: 'loading' }, t('loading')));
  modal(h('div', {}, h('h2', {}, t('history')), body), { wide: true });
  try {
    const { history } = await api.get(`/api/audit?entity=${entity}&id=${id}`);
    const skip = new Set(['updated_at', 'name_search', 'created_at']);
    clear(body, h('table', { class: 'table compact' }, h('tbody', {}, history.map(r => {
      const changes = r.before && r.after
        ? Object.keys(r.after).filter(k => !skip.has(k) && JSON.stringify(r.before[k]) !== JSON.stringify(r.after[k]))
          .map(k => `${k}: ${r.before[k] ?? '—'} → ${r.after[k] ?? '—'}`)
        : [];
      return h('tr', {},
        h('td', { class: 'nowrap' }, fmtDateTime(r.at)),
        h('td', {}, r.user_name || ''),
        h('td', {}, h('span', { class: 'tag' }, r.action)),
        h('td', { dir: 'auto', class: 'small' }, changes.join(' · ')));
    }))));
  } catch (e) { clear(body, h('div', { class: 'form-error' }, errorMessage(e))); }
}
