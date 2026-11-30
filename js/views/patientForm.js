// Register a new patient (assistant) or edit an existing one (both roles).

import { api, session } from '../api.js';
import { t } from '../i18n.js';
import { h, clear, field, formError, busy, toast, armed, select, todayLocal } from '../ui.js';

export async function patientFormView(root, { id }, { go }) {
  const editing = !!id;
  const p = editing ? (await api.get(`/api/patients/${id}`)).patient : {};

  const inp = (name, attrs = {}) => h('input', { name, value: p[name] ?? '', ...attrs });
  const f = {
    full_name: inp('full_name', { required: true, dir: 'auto', autofocus: true, maxlength: 160 }),
    phone: inp('phone', { dir: 'ltr', inputmode: 'tel', maxlength: 30 }),
    phone2: inp('phone2', { dir: 'ltr', inputmode: 'tel', maxlength: 30 }),
    sex: select('sex', [['', '—'], ['M', t('male')], ['F', t('female')]], p.sex || ''),
    age: h('input', { name: 'age', type: 'number', min: 0, max: 130, value: p.birth_date_estimated ? p.age : '' }),
    birth_date: h('input', { name: 'birth_date', type: 'date', value: p.birth_date && !p.birth_date_estimated ? p.birth_date : '' }),
    diagnosis: h('textarea', { name: 'diagnosis', rows: 5, dir: 'auto', maxlength: 4000, placeholder: t('diagnosis_hint') }, p.diagnosis || ''),
    registered_on: h('input', { name: 'registered_on', type: 'date', value: p.registered_on || todayLocal(), required: true }),
    file_no: h('input', { name: 'file_no', type: 'number', min: 1, value: p.file_no ?? '', dir: 'ltr' }),
    add_today: h('input', { type: 'checkbox', checked: true }),
  };

  // Age vs exact birth date
  let useAge = !p.birth_date || !!p.birth_date_estimated;
  const ageWrap = field(t('age_years'), f.age);
  const dobWrap = field(t('birth_date'), f.birth_date);
  const toggle = h('button', { type: 'button', class: 'link-btn' });
  const syncAge = () => {
    ageWrap.hidden = !useAge;
    dobWrap.hidden = useAge;
    toggle.textContent = useAge ? t('use_birth_date') : t('use_age');
  };
  toggle.addEventListener('click', () => { useAge = !useAge; syncAge(); });
  syncAge();

  const registeredInfo = editing
    ? h('p', { class: 'muted small' }, p.created_by_name
      ? t('registered_by', { d: p.registered_on ? p.registered_on.split('-').reverse().join('/') : '', u: p.created_by_name })
      : t('registered_on_only', { d: (p.registered_on || '').split('-').reverse().join('/') }))
    : null;

  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));
  const form = h('form', { class: 'card form patient-form', onsubmit: e => { e.preventDefault(); save(false); } },
    h('h1', {}, editing ? t('edit_patient') : t('new_patient')),
    registeredInfo,
    h('div', { class: 'grid2' },
      field(`${t('full_name')} *`, f.full_name, { cls: 'span2' }),
      field(t('phone'), f.phone),
      field(t('phone2'), f.phone2),
      field(t('sex'), f.sex),
      h('div', {}, ageWrap, dobWrap, toggle),
      field(t('diagnosis'), f.diagnosis, { cls: 'span2' }),
      field(`${t('registered_on')} *`, f.registered_on),
      field(editing ? t('file_no') : t('file_no_auto'), f.file_no)),
    editing ? null : h('label', { class: 'check add-today' }, f.add_today, ' ', t('add_today_now')),
    h('div', { class: 'actions' },
      saveBtn,
      h('a', { class: 'btn', href: editing ? `#/patients/${id}` : '#/' }, t('cancel')),
      editing && session.isDoctor ? h('button', { type: 'button', class: 'btn danger push-end', onclick: e => remove(e.currentTarget) }, t('delete_patient')) : null));

  async function save(force) {
    formError(form, null);
    if (!f.full_name.value.trim()) { f.full_name.focus(); return formError(form, `${t('full_name')}: ${t('required')}`); }
    const body = {
      full_name: f.full_name.value, phone: f.phone.value, phone2: f.phone2.value, sex: f.sex.value || null,
      diagnosis: f.diagnosis.value, registered_on: f.registered_on.value || todayLocal(),
    };
    if (useAge) {
      if (f.age.value !== '') body.age = f.age.value;
      else body.birth_date = ''; // clears it
    } else {
      body.birth_date = f.birth_date.value || '';
    }
    if (f.file_no.value !== '') body.file_no = f.file_no.value;
    if (force) body.force = true;
    await busy(saveBtn, async () => {
      try {
        const res = editing ? await api.patch(`/api/patients/${id}`, body) : await api.post('/api/patients', body);
        if (!editing && f.add_today.checked) {
          try { await api.post('/api/appointments', { patient_id: res.patient.id, date: todayLocal(), status: 'arrived' }); }
          catch { /* the patient is saved; the list entry can be added from the file */ }
        }
        toast(t('patient_saved'), 'ok');
        go(`/patients/${res.patient.id}`);
      } catch (err) {
        if (err.code === 'possible_duplicate') return showDuplicate(err);
        formError(form, err);
      }
    });
  }

  function showDuplicate(err) {
    const ex = err.details.existing;
    const box = h('div', { class: 'form-error dup' },
      h('b', {}, t('duplicate_title')), h('div', {}, err.message),
      h('div', { class: 'actions' },
        h('a', { class: 'btn', href: `#/patients/${ex.id}` }, t('duplicate_open')),
        h('button', { type: 'button', class: 'btn warn', onclick: () => save(true) }, t('register_anyway'))));
    form.querySelector(':scope > .form-error')?.remove();
    form.prepend(box);
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async function remove(btn) {
    if (!armed(btn)) return;
    try {
      await api.del(`/api/patients/${id}`);
      toast(t('deleted'), 'ok');
      go('/');
    } catch (err) { formError(form, err); }
  }

  clear(root, form);
  f.full_name.focus();
}
