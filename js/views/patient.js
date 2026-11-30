// Patient file: header, problems, current meds, BP trend, visit timeline, investigations, card images.

import { api, session, fileUrl } from '../api.js';
import { t } from '../i18n.js';
import {
  h, clear, fmtDate, fmtDateTime, sexLabel, ageLabel, toast, armed, errorMessage, modal, select, busy,
} from '../ui.js';

const MAX_SIDE = 2000;

export async function patientView(root, { id }, ctx) {
  const doctor = session.isDoctor;
  const [file, visitsRes, attRes, invRes] = await Promise.all([
    api.get(`/api/patients/${id}`),
    api.get(`/api/patients/${id}/visits?limit=100`),
    api.get(`/api/patients/${id}/attachments`),
    doctor ? api.get(`/api/patients/${id}/investigations`) : Promise.resolve({ investigations: [] }),
  ]);
  const p = file.patient;
  const reload = () => patientView(root, { id }, ctx);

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
        p.phone2 ? h('span', { dir: 'ltr', class: 'mono' }, '☎ ', p.phone2) : null,
        p.address ? h('span', { dir: 'auto' }, p.address) : null),
      h('div', { class: 'ph-meta' },
        h('span', {}, `${t('last_visit')}: ${fmtDate(file.summary.last_visit)}`),
        h('span', {}, `${t('next_visit')}: ${fmtDate(file.summary.next_visit)}`)),
      p.allergies ? h('div', { class: 'badge danger' }, '⚠ ', t('allergy_badge', { a: p.allergies })) : null,
      p.notes ? h('p', { class: 'muted pre', dir: 'auto' }, p.notes) : null),
    h('div', { class: 'ph-actions' },
      doctor ? h('a', { class: 'btn primary', href: `#/patients/${id}/visits/new` }, '+ ', t('new_visit')) : null,
      h('a', { class: 'btn', href: `#/patients/${id}/edit` }, t('edit')),
      doctor ? h('button', { class: 'btn ghost', type: 'button', onclick: () => showHistory('patient', id) }, t('history')) : null));

  const filesCard = filesSection(id, attRes.attachments, reload);

  if (!doctor) {
    clear(root, h('div', { class: 'patient' },
      header,
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h2', {}, t('visit_dates')),
          visitsRes.visits.length
            ? h('ul', { class: 'plain' }, visitsRes.visits.map(v => h('li', {}, fmtDate(v.visit_date), ' · ', t(`type_${v.visit_type}`),
                v.next_visit ? h('span', { class: 'muted' }, ` → ${t('next_visit')}: ${fmtDate(v.next_visit)}`) : null)))
            : h('p', { class: 'muted' }, t('no_visits'))),
        filesCard)));
    return;
  }

  clear(root, h('div', { class: 'patient' },
    header,
    h('div', { class: 'cols doctor' },
      h('div', { class: 'col-main' },
        h('div', { class: 'card' },
          h('h2', {}, t('visits'), ' ', h('span', { class: 'count' }, visitsRes.visits.length)),
          visitsRes.visits.length ? visitsRes.visits.map(v => visitCard(v, ctx, reload)) : h('p', { class: 'muted' }, t('no_visits'))),
        filesCard),
      h('div', { class: 'col-side' },
        problemsCard(id, file.problems, reload),
        medsCard(file.current_medications),
        bpCard(visitsRes.visits),
        invCard(invRes.investigations)))));
}

// ---------- visits ----------

function visitCard(v, { go }, reload) {
  const vitals = [
    v.bp_sys && v.bp_dia ? `${t('bp')} ${v.bp_sys}/${v.bp_dia}` : null,
    v.pulse ? `${t('pulse')} ${v.pulse}` : null,
    v.weight_kg ? `${v.weight_kg} kg` : null,
    v.spo2 ? `SpO₂ ${v.spo2}%` : null,
  ].filter(Boolean);
  const notes = ['complaint', 'examination', 'assessment', 'plan'].filter(k => v[k]);
  const delBtn = h('button', { class: 'btn danger sm', type: 'button' }, t('delete'));
  delBtn.addEventListener('click', async () => {
    if (!armed(delBtn)) return;
    try { await api.del(`/api/visits/${v.id}`); toast(t('deleted'), 'ok'); reload(); } catch (e) { toast(errorMessage(e), 'error'); }
  });
  return h('article', { class: 'visit' },
    h('header', {},
      h('b', {}, fmtDate(v.visit_date)),
      h('span', { class: `tag type-${v.visit_type}` }, t(`type_${v.visit_type}`)),
      vitals.length ? h('span', { class: 'vitals', dir: 'ltr' }, vitals.join(' · ')) : null,
      h('span', { class: 'push-end row-actions' },
        h('a', { class: 'btn sm', href: `#/visits/${v.id}/print` }, '🖨 ', t('print')),
        h('a', { class: 'btn sm', href: `#/visits/${v.id}/edit` }, t('edit')),
        delBtn)),
    notes.length ? h('dl', { class: 'notes' }, notes.map(k => [h('dt', {}, t(k)), h('dd', { dir: 'auto', class: 'pre' }, v[k])])) : null,
    v.rx_items?.length ? rxTable(v.rx_items) : null,
    v.investigations?.length ? h('ul', { class: 'inv-inline' }, v.investigations.map(i =>
      h('li', {}, h('b', {}, i.name), i.result ? `: ${i.result}` : '', i.unit ? ` ${i.unit}` : ''))) : null,
    v.next_visit ? h('div', { class: 'muted small' }, `${t('next_visit')}: ${fmtDate(v.next_visit)}`) : null);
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

function bpCard(visits) {
  const pts = visits.filter(v => v.bp_sys && v.bp_dia).slice(0, 20).reverse();
  if (pts.length < 2) return null;
  const W = 320, H = 140, L = 34, R = 8, T = 10, B = 22;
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
    svg.append(s('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), class: 'grid' }), s('text', { x: L - 4, y: y(g) + 4, class: 'axis', 'text-anchor': 'end' }, g));
  }
  for (const [key, cls] of [['bp_sys', 'sys'], ['bp_dia', 'dia']]) {
    svg.append(s('polyline', { points: pts.map((v, i) => `${x(i)},${y(v[key])}`).join(' '), class: `line ${cls}` }));
    pts.forEach((v, i) => {
      const c = s('circle', { cx: x(i), cy: y(v[key]), r: 3, class: `dot ${cls}` });
      c.append(s('title', {}, `${fmtDate(v.visit_date)}: ${v.bp_sys}/${v.bp_dia}`));
      svg.append(c);
    });
  }
  svg.append(s('text', { x: L, y: H - 6, class: 'axis' }, fmtDate(pts[0].visit_date)),
    s('text', { x: W - R, y: H - 6, class: 'axis', 'text-anchor': 'end' }, fmtDate(pts[pts.length - 1].visit_date)));
  return h('div', { class: 'card' }, h('h2', {}, t('bp_trend')), svg);
}

function invCard(list) {
  if (!list.length) return null;
  return h('div', { class: 'card' },
    h('h2', {}, t('investigations')),
    h('table', { class: 'table compact' }, h('tbody', {}, list.slice(0, 15).map(i => h('tr', {},
      h('td', { class: 'nowrap' }, fmtDate(i.done_on)),
      h('td', {}, h('span', { class: 'tag' }, t(`inv_${i.type}`))),
      h('td', { dir: 'ltr' }, h('b', {}, i.name), i.result ? `: ${i.result}` : '', i.unit ? ` ${i.unit}` : ''))))));
}

// ---------- files ----------

function compressImage(file) {
  return new Promise((resolve) => {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return resolve(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s);
      c.height = Math.round(img.naturalHeight * s);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => resolve(b && b.size < file.size ? b : file), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

function filesSection(patientId, attachments, reload) {
  const kind = select('kind', ['old_card', 'report', 'image', 'other'].map(k => [k, t(`kind_${k}`)]), 'old_card');
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true });
  const status = h('span', { class: 'muted small' });
  const uploadBtn = h('button', { class: 'btn', type: 'button', onclick: () => input.click() }, '⬆ ', t('upload_files'));
  input.addEventListener('change', async () => {
    const list = [...input.files];
    input.value = '';
    if (!list.length) return;
    const nextPage = attachments.filter(a => a.kind === kind.value).length + 1;
    await busy(uploadBtn, async () => {
      for (const [i, f] of list.entries()) {
        status.textContent = t('uploading', { n: `${i + 1}/${list.length}` });
        try {
          const blob = await compressImage(f);
          const type = blob.type || f.type;
          await api.upload(`/api/patients/${patientId}/attachments?kind=${kind.value}&page=${nextPage + i}`, blob,
            type === 'image/jpg' ? 'image/jpeg' : type, { 'X-Filename': encodeURIComponent(f.name) });
        } catch (e) {
          toast(`${f.name}: ${errorMessage(e)}`, 'error', 6000);
        }
      }
      status.textContent = '';
      toast(t('uploaded'), 'ok');
      reload();
    }, t('uploading', { n: list.length }));
  });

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
    h('div', { class: 'inline-form' }, kind, uploadBtn, status, input),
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
