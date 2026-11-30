// Add or edit a visit: vitals, notes, prescription (with copy-last), investigations, next visit.

import { api } from '../api.js';
import { t } from '../i18n.js';
import {
  h, clear, field, formError, busy, toast, select, todayLocal, addDays, addMonths, debounce, ageLabel, sexLabel,
} from '../ui.js';
import { uploadFiles } from '../files.js';
import { takePhotos } from '../camera.js';
import { visitCard, vitalsCard } from './patient.js';

const FREQUENCIES = ['1x1', '1x2', '1x3', '½x1', '½x2', '1x1 before breakfast', '1x1 at night', '1x1 every other day', 'when needed'];
const DURATIONS = ['1 week', '2 weeks', '1 month', '3 months', 'continue'];
const RX_STATUS = ['new', 'continued', 'changed', 'stopped'];
const INV_TYPES = ['lab', 'echo', 'ecg', 'imaging', 'other'];

export async function visitFormView(root, params, { go }) {
  let visit = null;
  let patientId = params.id;
  if (params.visitId) {
    visit = (await api.get(`/api/visits/${params.visitId}`)).visit;
    patientId = visit.patient_id;
  }
  const [{ patient }, histRes, attRes] = await Promise.all([
    api.get(`/api/patients/${patientId}`),
    api.get(`/api/patients/${patientId}/visits?limit=50`),
    api.get(`/api/patients/${patientId}/attachments`).catch(() => ({ attachments: [] })),
  ]);
  const editing = !!visit;
  const apptId = new URLSearchParams(location.hash.split('?')[1] || '').get('appt');
  const pastVisits = histRes.visits.filter(x => !visit || x.id !== visit.id);
  const filesByInv = {};
  for (const a of attRes.attachments) if (a.investigation_id) (filesByInv[a.investigation_id] ||= []).push(a);
  const invFileCount = {};
  for (const a of attRes.attachments) if (a.investigation_id) invFileCount[a.investigation_id] = (invFileCount[a.investigation_id] || 0) + 1;
  const v = visit || { visit_date: todayLocal(), visit_type: 'follow_up', rx_items: [], investigations: [] };

  // ---------- shared datalists ----------
  const drugList = h('datalist', { id: 'drugOptions' });
  const freqList = h('datalist', { id: 'freqOptions' }, FREQUENCIES.map(f => h('option', { value: f })));
  const durList = h('datalist', { id: 'durOptions' }, DURATIONS.map(f => h('option', { value: f })));
  const fillDrugs = debounce(async q => {
    try {
      const { drugs } = await api.get(`/api/drugs?q=${encodeURIComponent(q)}`);
      clear(drugList, drugs.map(d => h('option', { value: d.brand_name }, d.generic_name || '')));
    } catch { /* autocomplete is optional */ }
  }, 200);
  fillDrugs('');

  // ---------- fields ----------
  const num = (name, attrs) => h('input', { name, type: 'number', inputmode: 'decimal', value: v[name] ?? '', dir: 'ltr', ...attrs });
  const area = name => h('textarea', { name, rows: 2, dir: 'auto' }, v[name] || '');
  const f = {
    visit_date: h('input', { name: 'visit_date', type: 'date', value: v.visit_date, required: true }),
    visit_type: select('visit_type', ['new', 'follow_up', 'consult', 'old_record'].map(k => [k, t(`type_${k}`)]), v.visit_type),
    bp_sys: num('bp_sys', { min: 40, max: 300, placeholder: '120', title: t('systolic') }),
    bp_dia: num('bp_dia', { min: 20, max: 200, placeholder: '80', title: t('diastolic') }),
    pulse: num('pulse', { min: 20, max: 250, placeholder: '75' }),
    weight_kg: num('weight_kg', { min: 1, max: 400, step: '0.1', placeholder: '80' }),
    spo2: num('spo2', { min: 50, max: 100, placeholder: '98' }),
    complaint: area('complaint'),
    examination: area('examination'),
    assessment: area('assessment'),
    plan: area('plan'),
    next_visit: h('input', { name: 'next_visit', type: 'date', value: v.next_visit || '' }),
  };
  const quick = (label, fn) => h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { f.next_visit.value = fn(f.visit_date.value || todayLocal()); } }, label);

  // ---------- prescription rows ----------
  const rxBody = h('tbody');
  function rxRow(r = {}) {
    const drug = h('input', { class: 'drug', list: 'drugOptions', value: r.drug_name || '', dir: 'ltr', placeholder: 'Lanoxin', maxlength: 120 });
    drug.addEventListener('input', () => fillDrugs(drug.value));
    const tr = h('tr', {},
      h('td', {}, drug),
      h('td', {}, h('input', { class: 'dose', value: r.dose || '', dir: 'ltr', placeholder: '0.25', maxlength: 60 })),
      h('td', {}, h('input', { class: 'freq', list: 'freqOptions', value: r.frequency || '', dir: 'ltr', placeholder: '1x1', maxlength: 60 })),
      h('td', {}, h('input', { class: 'dur', list: 'durOptions', value: r.duration || '', dir: 'ltr', maxlength: 60 })),
      h('td', {}, h('input', { class: 'instr', value: r.instructions || '', dir: 'auto', maxlength: 300 })),
      h('td', {}, select('status', RX_STATUS.map(s => [s, t(`rx_${s}`)]), r.status || 'new')),
      h('td', {}, h('button', { type: 'button', class: 'btn danger sm', title: t('remove'), onclick: () => tr.remove() }, '✕')));
    rxBody.append(tr);
    return tr;
  }
  (v.rx_items.length ? v.rx_items : [{}]).forEach(rxRow);

  const copyBtn = h('button', { type: 'button', class: 'btn sm' }, '⎘ ', t('copy_last_rx'));
  copyBtn.addEventListener('click', () => busy(copyBtn, async () => {
    const { rx_items } = await api.get(`/api/patients/${patientId}/last-prescription`);
    if (!rx_items.length) return toast(t('no_last_rx'), 'warn');
    // Drop empty rows first, then append (keeps anything already typed).
    [...rxBody.rows].forEach(tr => { if (!tr.querySelector('.drug').value.trim()) tr.remove(); });
    rx_items.forEach(r => rxRow({ ...r, status: 'continued' }));
    toast(t('copied_rx', { n: rx_items.length }), 'ok');
  }, t('loading')));

  // ---------- investigation rows ----------
  const invBody = h('tbody');
  const removedInv = [];
  function invRow(i = {}) {
    const fileInput = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true });
    const existing = i.id && invFileCount[i.id] ? t('n_files', { n: invFileCount[i.id] }) : '';
    const fileLabel = h('span', { class: 'muted small' }, existing);
    const attachBtn = h('button', { type: 'button', class: 'btn sm ghost', title: t('from_device'), onclick: () => fileInput.click() }, t('attach'));
    const camBtn = h('button', { type: 'button', class: 'btn sm ghost', title: t('take_photo') }, '📷');
    const showCount = () => {
      fileLabel.textContent = [existing, tr._files.length ? t('files_selected', { n: tr._files.length }) : ''].filter(Boolean).join(' + ');
    };
    fileInput.addEventListener('change', () => { tr._files.push(...fileInput.files); fileInput.value = ''; showCount(); });
    camBtn.addEventListener('click', async () => { tr._files.push(...await takePhotos()); showCount(); });
    const tr = h('tr', { 'data-id': i.id || '' },
      h('td', {}, select('type', INV_TYPES.map(k => [k, t(`inv_${k}`)]), i.type || 'lab')),
      h('td', {}, h('input', { class: 'iname', value: i.name || '', dir: 'ltr', placeholder: 'Echo / Hb / Creatinine', maxlength: 120 })),
      h('td', {}, h('input', { class: 'ires', value: i.result || '', dir: 'auto', maxlength: 2000 })),
      h('td', { class: 'nowrap' }, attachBtn, camBtn, ' ', fileLabel, fileInput),
      h('td', {}, h('button', { type: 'button', class: 'btn danger sm', onclick: () => { if (tr.dataset.id) removedInv.push(tr.dataset.id); tr.remove(); } }, '✕')));
    tr._files = [];
    tr.dataset.orig = JSON.stringify([i.type || 'lab', i.name || '', i.result || '']);
    invBody.append(tr);
  }
  v.investigations.forEach(invRow);

  // ---------- layout ----------
  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));
  const savePrintBtn = h('button', { class: 'btn', type: 'button', onclick: () => save(true) }, '🖨 ', t('save_print'));
  const form = h('form', { class: 'card form visit-form', onsubmit: e => { e.preventDefault(); save(false); } },
    h('div', { class: 'form-head' },
      h('h1', {}, editing ? t('edit_visit') : t('new_visit')),
      h('a', { class: 'patient-pill', href: `#/patients/${patientId}` },
        h('span', { class: 'fileno' }, patient.file_no), h('span', { dir: 'auto' }, patient.full_name),
        h('span', { class: 'muted' }, ` · ${ageLabel(patient)} · ${sexLabel(patient.sex)}`)),
      patient.diagnosis ? h('div', { class: 'dx-box' }, h('span', { class: 'dx-label' }, t('diagnosis')), h('div', { class: 'pre', dir: 'auto' }, patient.diagnosis)) : null),
    h('div', { class: 'grid2 compact-top' },
      field(t('visit_date'), f.visit_date),
      field(t('visit_type'), f.visit_type)),
    h('div', { class: 'vitals-inputs' },
      h('div', { class: 'vi bp' }, h('span', { class: 'lbl' }, t('vital_bp')),
        h('div', { class: 'unit-input', dir: 'ltr' }, f.bp_sys, h('span', { class: 'slash' }, '/'), f.bp_dia, h('span', { class: 'unit' }, t('mmhg')))),
      h('div', { class: 'vi' }, h('span', { class: 'lbl' }, t('vital_pulse')),
        h('div', { class: 'unit-input', dir: 'ltr' }, f.pulse, h('span', { class: 'unit' }, t('bpm')))),
      h('div', { class: 'vi' }, h('span', { class: 'lbl' }, t('vital_spo2')),
        h('div', { class: 'unit-input', dir: 'ltr' }, f.spo2, h('span', { class: 'unit' }, '%'))),
      h('div', { class: 'vi' }, h('span', { class: 'lbl' }, t('vital_weight')),
        h('div', { class: 'unit-input', dir: 'ltr' }, f.weight_kg, h('span', { class: 'unit' }, 'kg')))),
    h('div', { class: 'grid2' },
      field(t('complaint'), f.complaint),
      field(t('examination'), f.examination),
      field(t('assessment'), f.assessment),
      field(t('plan'), f.plan)),
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('prescription')), copyBtn),
      h('div', { class: 'table-scroll' }, h('table', { class: 'table edit rx-edit' },
        h('thead', {}, h('tr', {}, [t('drug'), t('dose'), t('frequency'), t('duration'), t('instructions'), t('status'), ''].map(x => h('th', {}, x)))),
        rxBody)),
      h('button', { type: 'button', class: 'btn sm ghost', onclick: () => rxRow().querySelector('.drug').focus() }, t('add_drug'))),
    h('section', {},
      h('h2', {}, t('investigations')),
      h('div', { class: 'table-scroll' }, h('table', { class: 'table edit' },
        h('thead', {}, h('tr', {}, [t('inv_type'), t('inv_name'), t('result'), t('images'), ''].map(x => h('th', {}, x)))),
        invBody)),
      h('button', { type: 'button', class: 'btn sm ghost', onclick: () => invRow() }, t('add_investigation'))),
    h('div', { class: 'next-visit' },
      field(t('requested_followup'), f.next_visit, { hint: t('requested_followup_hint') }),
      h('div', { class: 'quick' }, quick(t('in_1w'), d => addDays(d, 7)), quick(t('in_2w'), d => addDays(d, 14)),
        quick(t('in_1m'), d => addMonths(d, 1)), quick(t('in_3m'), d => addMonths(d, 3)))),
    h('div', { class: 'actions sticky' },
      saveBtn, savePrintBtn,
      h('a', { class: 'btn ghost', href: `#/patients/${patientId}` }, t('cancel')),
      h('span', { class: 'muted small push-end' }, t('ctrl_s'))),
    drugList, freqList, durList);

  function collect() {
    const body = { visit_date: f.visit_date.value, visit_type: f.visit_type.value };
    for (const k of ['bp_sys', 'bp_dia', 'pulse', 'weight_kg', 'spo2', 'complaint', 'examination', 'assessment', 'plan', 'next_visit']) {
      body[k] = f[k].value.trim() === '' ? null : f[k].value;
    }
    body.rx_items = [...rxBody.rows].map(tr => ({
      drug_name: tr.querySelector('.drug').value.trim(),
      dose: tr.querySelector('.dose').value,
      frequency: tr.querySelector('.freq').value,
      duration: tr.querySelector('.dur').value,
      instructions: tr.querySelector('.instr').value,
      status: tr.querySelector('select').value,
    })).filter(r => r.drug_name);
    const inv = [...invBody.rows].map(tr => ({
      tr, id: tr.dataset.id, orig: tr.dataset.orig,
      type: tr.querySelector('select').value,
      name: tr.querySelector('.iname').value.trim(),
      result: tr.querySelector('.ires').value,
    })).filter(i => i.name);
    return { body, inv };
  }

  async function save(andPrint) {
    formError(form, null);
    const { body, inv } = collect();
    await busy(saveBtn, async () => {
      try {
        let saved;
        const uploads = []; // [investigation id, files]
        if (!editing) {
          body.investigations = inv.map(({ tr, id, orig, ...i }) => i);
          if (apptId) body.appointment_id = apptId;
          saved = (await api.post(`/api/patients/${patientId}/visits`, body)).visit;
          // The API returns investigations in the order they were sent.
          inv.forEach((i, idx) => { if (i.tr._files.length && saved.investigations[idx]) uploads.push([saved.investigations[idx].id, i.tr._files]); });
        } else {
          saved = (await api.patch(`/api/visits/${visit.id}`, body)).visit;
          for (const id of removedInv.splice(0)) {
            try { await api.del(`/api/investigations/${id}`); } catch (e) { if (e.status !== 404) throw e; }
          }
          for (const i of inv) {
            const data = { type: i.type, name: i.name, result: i.result };
            if (i.id) {
              if (JSON.stringify([i.type, i.name, i.result]) !== i.orig) {
                await api.patch(`/api/investigations/${i.id}`, data);
                i.tr.dataset.orig = JSON.stringify([i.type, i.name, i.result]);
              }
            } else {
              const res = await api.post(`/api/patients/${patientId}/investigations`, { ...data, done_on: body.visit_date, visit_id: visit.id });
              i.id = res.investigation.id;
              i.tr.dataset.id = i.id; // so a retry does not create it twice
            }
            if (i.tr._files.length) uploads.push([i.id, i.tr._files]);
          }
        }
        for (const [invId, files] of uploads) {
          saveBtn.textContent = t('uploading_short');
          await uploadFiles(patientId, files, { investigation_id: invId });
        }
        toast(t('visit_saved'), 'ok');
        go(andPrint ? `/visits/${saved.id}/print?auto=1` : `/patients/${patientId}`);
      } catch (err) { formError(form, err); }
    });
  }

  const onKey = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
  };
  document.addEventListener('keydown', onKey);

  const history = h('aside', { class: 'card history' },
    h('h2', {}, t('past_visits'), ' ', h('span', { class: 'count' }, pastVisits.length)),
    pastVisits.length
      ? [vitalsCard(pastVisits), ...pastVisits.map((pv, idx) => visitCard(pv, { go }, () => {}, filesByInv, { readOnly: true, open: idx === 0 }))]
      : h('p', { class: 'muted' }, t('no_past_visits')));

  clear(root, h('div', { class: 'visit-screen' }, form, history));
  (f.bp_sys).focus();
  return () => document.removeEventListener('keydown', onKey);
}
