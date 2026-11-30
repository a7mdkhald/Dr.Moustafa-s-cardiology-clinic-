// Printable prescription (A5 or A4) with the clinic letterhead in English and Arabic.

import { api } from '../api.js';
import { t } from '../i18n.js';
import { CLINIC } from '../config.js';
import { h, clear, fmtDate, ageLabel } from '../ui.js';

const SIZE_KEY = 'clinic-paper';

export async function printView(root, { visitId }, { go }) {
  const { visit } = await api.get(`/api/visits/${visitId}`);
  const { patient } = await api.get(`/api/patients/${visit.patient_id}`);
  let size = (() => { try { return localStorage.getItem(SIZE_KEY) || 'A5'; } catch { return 'A5'; } })();

  const pageStyle = h('style');
  const setSize = s => {
    size = s;
    try { localStorage.setItem(SIZE_KEY, s); } catch { /* ignore */ }
    pageStyle.textContent = `@page { size: ${s}; margin: 10mm; }`;
    sheet.className = `rx-sheet ${s}`;
    sizeBtns.forEach(b => b.classList.toggle('active', b.dataset.size === s));
  };

  const drugs = (visit.rx_items || []).filter(r => r.status !== 'stopped');
  const sheet = h('div', { class: `rx-sheet ${size}` },
    h('header', { class: 'rx-letterhead', dir: 'ltr' },
      h('div', { class: 'lh-en', dir: 'ltr' }, h('b', {}, CLINIC.doctor.en), h('div', {}, CLINIC.title.en), h('div', { class: 'small' }, CLINIC.clinic.en)),
      h('div', { class: 'lh-logo' }, '♥'),
      h('div', { class: 'lh-ar', dir: 'rtl' }, h('b', {}, CLINIC.doctor.ar), h('div', {}, CLINIC.title.ar), h('div', { class: 'small' }, CLINIC.clinic.ar))),
    h('div', { class: 'rx-patient' },
      h('div', {}, h('span', { class: 'lbl' }, `${t('patient')}: `), h('b', { dir: 'auto' }, patient.full_name)),
      h('div', {}, h('span', { class: 'lbl' }, `${t('age')}: `), ageLabel(patient)),
      h('div', {}, h('span', { class: 'lbl' }, `${t('file_no')}: `), patient.file_no),
      h('div', {}, h('span', { class: 'lbl' }, `${t('date')}: `), fmtDate(visit.visit_date))),
    visit.assessment ? h('div', { class: 'rx-dx', dir: 'auto' }, h('span', { class: 'lbl' }, 'Dx: '), visit.assessment) : null,
    h('div', { class: 'rx-symbol', dir: 'ltr' }, '℞'),
    h('ol', { class: 'rx-list', dir: 'ltr' }, drugs.map(r => h('li', {},
      h('div', { class: 'rx-drug' }, h('b', {}, r.drug_name), r.dose ? ` ${r.dose}` : ''),
      h('div', { class: 'rx-sig' }, [r.frequency, r.duration].filter(Boolean).join(' — '),
        r.instructions ? h('span', { class: 'rx-instr', dir: 'auto' }, ` ${r.instructions}`) : null)))),
    visit.next_visit ? h('div', { class: 'rx-next' }, `${t('next_visit')}: ${fmtDate(visit.next_visit)}`) : null,
    h('div', { class: 'rx-sign' }, h('span', {}, t('signature')), h('span', { class: 'line' })),
    h('footer', { class: 'rx-footer' },
      h('span', { dir: 'auto' }, CLINIC.address.ar || CLINIC.address.en || ''),
      CLINIC.phone ? h('span', { dir: 'ltr' }, `☎ ${CLINIC.phone}`) : null,
      h('span', { dir: 'auto' }, CLINIC.hours.ar || CLINIC.hours.en || '')));

  const sizeBtns = ['A5', 'A4'].map(s => h('button', { type: 'button', class: 'btn sm', 'data-size': s, onclick: () => setSize(s) }, s));
  const bar = h('div', { class: 'print-bar no-print' },
    h('button', { class: 'btn primary', type: 'button', onclick: () => window.print() }, '🖨 ', t('print')),
    ...sizeBtns,
    h('a', { class: 'btn ghost', href: `#/patients/${visit.patient_id}` }, t('back')));

  clear(root, pageStyle, bar, h('div', { class: 'print-area' }, sheet));
  setSize(size);
  if (location.hash.includes('auto=1')) setTimeout(() => window.print(), 300);
}
