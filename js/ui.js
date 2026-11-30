// Small DOM helpers. All text goes through textContent, so patient data can never inject HTML.

import { t, lang } from './i18n.js';

/** h('div', {class: 'x', onclick: fn}, 'text', child, [children]) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

let toastTimer;
export function toast(msg, type = 'info', ms = 3000) {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status' }); document.body.append(el); }
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

export function errorMessage(err) {
  if (err?.code === 'network') return t('network_error');
  const key = `err_${err?.code}`;
  const translated = t(key);
  if (translated !== key) return translated;
  return err?.message || String(err);
}

/** Shows an error box inside a form. */
export function formError(container, err) {
  let box = container.querySelector(':scope > .form-error');
  if (!err) { box?.remove(); return; }
  if (!box) { box = h('div', { class: 'form-error', role: 'alert' }); container.prepend(box); }
  box.textContent = typeof err === 'string' ? err : errorMessage(err);
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- dates ----------
export const todayLocal = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the clinic's time zone

export function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-CA');
}
export function addMonths(iso, months) {
  const d = new Date(`${iso}T12:00:00`);
  d.setMonth(d.getMonth() + months);
  return d.toLocaleDateString('en-CA');
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(lang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtBytes(n) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`;
}

export const sexLabel = s => (s === 'M' ? t('male') : s === 'F' ? t('female') : '—');
export const ageLabel = p => (p.age == null ? '—' : `${p.age} ${t('years')}${p.birth_date_estimated ? '*' : ''}`);

export function debounce(fn, ms) {
  let id;
  return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); };
}

/** Two-tap confirm without browser dialogs. Returns true on the second tap within 4 s. */
export function armed(btn, label = t('confirm_delete')) {
  if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.textContent = btn.dataset.label; btn.classList.remove('armed'); return true; }
  btn.dataset.label = btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = label;
  btn.classList.add('armed');
  setTimeout(() => { if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.textContent = btn.dataset.label; btn.classList.remove('armed'); } }, 4000);
  return false;
}

/** Disable a button while an async action runs. */
export async function busy(btn, fn, label = t('saving')) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
}

/** In-page modal (no browser dialogs). Returns a close() function. */
export function modal(content, { wide = false, onClose } = {}) {
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  const overlay = h('div', { class: 'modal-overlay', onclick: e => { if (e.target === overlay) close(); } },
    h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog' },
      h('button', { class: 'modal-x', 'aria-label': t('close'), onclick: close }, '✕'),
      content));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  return close;
}

/** Labeled form field. */
export function field(label, input, { hint, cls = '' } = {}) {
  return h('label', { class: `field ${cls}` }, h('span', { class: 'lbl' }, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
}

export function select(name, options, value) {
  return h('select', { name }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
}
