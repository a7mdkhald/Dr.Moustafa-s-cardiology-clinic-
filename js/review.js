// Review editor: shows the AI result next to the photo and lets a human correct it.

import { matchDrug } from './drugs.js';

const UNSURE_RE = /\[\?\]|illegible/i;

export class ReviewEditor {
  constructor(root) {
    this.root = root;
    this.form = root.querySelector('#reviewForm');
    this.visitsEl = root.querySelector('#visits');
    this.visitTpl = document.getElementById('visitTpl');
    this.medTpl = document.getElementById('medTpl');
    this.summary = root.querySelector('#uncertainSummary');
    this.dict = [];

    this.form.addEventListener('input', e => this.onInput(e));
    this.form.addEventListener('click', e => this.onClick(e));
    this.form.addEventListener('change', e => {
      if (e.target.matches('[data-f="crossed_out"]')) {
        e.target.closest('.visit').classList.toggle('crossed', e.target.checked);
      }
    });
    root.querySelector('#btnAddVisit').addEventListener('click', () => {
      this.addVisit({ date: '', bp: '', notes: '', investigations: '', crossed_out: false, medications: [] });
      this.refresh();
    });
  }

  setDict(dict) {
    this.dict = dict;
    const dl = document.getElementById('drugList');
    dl.innerHTML = '';
    for (const d of dict) {
      const o = document.createElement('option');
      o.value = d;
      dl.appendChild(o);
    }
  }

  load(data) {
    const f = this.form.elements;
    f.name.value = data.header.name || '';
    f.phone.value = data.header.phone || '';
    f.age.value = data.header.age;
    f.sex.value = data.header.sex;
    f.date.value = data.header.date;
    f.diagnoses.value = data.diagnoses.join('\n');
    f.full_text.value = data.full_text;
    this.visitsEl.innerHTML = '';
    data.visits.forEach(v => this.addVisit(v));
    this.refresh();
  }

  addVisit(v) {
    const node = this.visitTpl.content.firstElementChild.cloneNode(true);
    for (const el of node.querySelectorAll('[data-f]')) {
      const k = el.dataset.f;
      if (el.type === 'checkbox') el.checked = !!v[k];
      else el.value = v[k] || '';
    }
    node.classList.toggle('crossed', !!v.crossed_out);
    const tbody = node.querySelector('tbody');
    (v.medications || []).forEach(m => this.addMed(tbody, m));
    this.visitsEl.appendChild(node);
    this.renumber();
    return node;
  }

  addMed(tbody, m) {
    const row = this.medTpl.content.firstElementChild.cloneNode(true);
    for (const el of row.querySelectorAll('[data-m]')) el.value = m[el.dataset.m] || '';
    row.dataset.uncertain = m.uncertain ? '1' : '0';
    const raw = row.querySelector('.raw');
    if (m.raw && m.raw !== m.name) {
      raw.textContent = `written: “${m.raw}”`;
      raw.hidden = false;
    }
    tbody.appendChild(row);
    this.updateSuggestion(row);
    return row;
  }

  renumber() {
    this.visitsEl.querySelectorAll('.visit').forEach((v, i) => {
      v.querySelector('.visit-title').textContent = `Visit ${i + 1}`;
    });
  }

  onClick(e) {
    const t = e.target;
    if (t.closest('.btnAddMed')) {
      const tbody = t.closest('.visit').querySelector('tbody');
      const row = this.addMed(tbody, { name: '', dose: '', frequency: '', raw: '', uncertain: false });
      row.querySelector('input').focus();
      this.refresh();
    } else if (t.closest('.btnRemoveMed')) {
      t.closest('tr').remove();
      this.refresh();
    } else if (t.closest('.btnRemoveVisit')) {
      t.closest('.visit').remove();
      this.renumber();
      this.refresh();
    } else if (t.matches('.suggest button')) {
      const row = t.closest('tr');
      row.querySelector('[data-m="name"]').value = t.dataset.value;
      row.dataset.uncertain = '0';
      this.updateSuggestion(row);
      this.refresh();
    }
  }

  onInput(e) {
    const row = e.target.closest('tr.med');
    if (row) {
      // A human touched this drug row: the AI's "uncertain" flag no longer applies.
      row.dataset.uncertain = '0';
      if (e.target.dataset.m === 'name') this.updateSuggestion(row);
    }
    this.refresh();
  }

  updateSuggestion(row) {
    const name = row.querySelector('[data-m="name"]').value;
    const box = row.querySelector('.suggest');
    box.innerHTML = '';
    box.hidden = true;
    if (!name.trim() || !this.dict.length) return;
    const m = matchDrug(name, this.dict);
    if (m.exact) return;
    box.hidden = false;
    if (m.suggestion) {
      box.append('Did you mean ');
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.value = m.suggestion;
      b.textContent = m.suggestion;
      box.append(b, '?');
    } else {
      box.textContent = 'Not in dictionary — check spelling.';
    }
  }

  /** Highlight every field that still needs a human look and update the summary. */
  refresh() {
    let count = 0;
    for (const el of this.form.querySelectorAll('input:not([type=checkbox]), textarea')) {
      if (el.name === 'full_text' || el.closest('tr.med')) continue; // transcript keeps its markers; drug rows below
      const unsure = UNSURE_RE.test(el.value);
      el.classList.toggle('unsure', unsure);
      if (unsure) count++;
    }
    // Each drug row counts once: flagged by the AI, or containing a [?] marker.
    for (const row of this.form.querySelectorAll('tr.med')) {
      const flagged = row.dataset.uncertain === '1';
      let rowUnsure = flagged;
      for (const el of row.querySelectorAll('input')) {
        const unsure = flagged || UNSURE_RE.test(el.value);
        el.classList.toggle('unsure', unsure);
        rowUnsure = rowUnsure || unsure;
      }
      if (rowUnsure) count++;
    }
    this.uncertainCount = count;
    if (count) {
      this.summary.hidden = false;
      this.summary.className = 'alert warn';
      this.summary.textContent = `${count} highlighted field${count > 1 ? 's' : ''} need checking against the photo. Edit a field (or remove [?]) to clear it.`;
    } else {
      this.summary.hidden = false;
      this.summary.className = 'alert';
      this.summary.textContent = 'No fields are flagged. Still compare every drug and dose with the photo before approving.';
    }
    return count;
  }

  collect() {
    const f = this.form.elements;
    return {
      full_text: f.full_text.value,
      header: { name: f.name.value.trim(), phone: f.phone.value.trim(), age: f.age.value.trim(), sex: f.sex.value.trim(), date: f.date.value.trim() },
      diagnoses: f.diagnoses.value.split('\n').map(s => s.trim()).filter(Boolean),
      visits: [...this.visitsEl.querySelectorAll('.visit')].map(v => {
        const get = k => v.querySelector(`[data-f="${k}"]`);
        return {
          date: get('date').value.trim(),
          bp: get('bp').value.trim(),
          notes: get('notes').value.trim(),
          investigations: get('investigations').value.trim(),
          crossed_out: get('crossed_out').checked,
          medications: [...v.querySelectorAll('tr.med')].map(r => ({
            name: r.querySelector('[data-m="name"]').value.trim(),
            dose: r.querySelector('[data-m="dose"]').value.trim(),
            frequency: r.querySelector('[data-m="frequency"]').value.trim(),
            raw: (r.querySelector('.raw').textContent.match(/“(.*)”/) || [])[1] || '',
            uncertain: r.dataset.uncertain === '1',
          })).filter(m => m.name || m.dose || m.frequency),
        };
      }),
    };
  }
}

// ---------- export helpers ----------

export function toText(d) {
  const lines = [];
  const h = d.header;
  if (h.name || h.phone) lines.push(`Name: ${h.name || '-'} | Phone: ${h.phone || '-'}`);
  lines.push(`Age: ${h.age || '-'} | Sex: ${h.sex || '-'} | Date: ${h.date || '-'}`);
  if (d.diagnoses.length) lines.push(`Dx: ${d.diagnoses.join('; ')}`);
  d.visits.forEach((v, i) => {
    lines.push('');
    const head = [`Visit ${i + 1}`, v.date, v.bp && `BP ${v.bp}`, v.crossed_out && '(old)'].filter(Boolean).join(' — ');
    lines.push(head);
    if (v.notes) lines.push(`  ${v.notes}`);
    if (v.investigations) lines.push(`  Inv: ${v.investigations}`);
    for (const m of v.medications) {
      lines.push(`  • ${[m.name, m.dose, m.frequency].filter(Boolean).join(' ')}`);
    }
  });
  return lines.join('\n');
}

export function toCsv(records) {
  const esc = v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['record_id', 'status', 'name', 'phone', 'age', 'sex', 'visit_no', 'visit_date', 'bp', 'old_visit', 'drug', 'dose', 'frequency', 'flagged_uncertain']];
  for (const r of records) {
    const d = r.data;
    d.visits.forEach((v, i) => {
      const meds = v.medications.length ? v.medications : [{ name: '', dose: '', frequency: '', uncertain: false }];
      for (const m of meds) {
        rows.push([r.id, r.status, d.header.name || '', d.header.phone || '', d.header.age, d.header.sex, i + 1, v.date, v.bp, v.crossed_out ? 'yes' : 'no', m.name, m.dose, m.frequency, m.uncertain ? 'yes' : 'no']);
      }
    });
  }
  return '﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n'); // BOM so Excel reads Arabic correctly
}
