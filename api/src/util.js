// Shared helpers: errors, JSON, validation, Arabic normalization.

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export const nowIso = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);
export const uuid = () => crypto.randomUUID();

export async function readJson(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'bad_json', 'Request body must be a JSON object');
  }
}

// ---------- digits & text ----------
const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

export function westernDigits(s) {
  return String(s ?? '').replace(/[٠-٩۰-۹]/g, d => AR_DIGITS[d]);
}

/** Normalize a name for search: Arabic letter variants, diacritics, case, punctuation. */
export function normalizeSearch(s) {
  return westernDigits(s)
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '') // tashkeel + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePhone(s) {
  if (s == null || s === '') return null;
  const p = westernDigits(s).replace(/[^\d+]/g, '');
  return p || null;
}

// ---------- field validators (return cleaned value or throw 400) ----------
const bad = (field, msg) => new HttpError(400, 'invalid_field', `${field}: ${msg}`);

export function str(body, field, { required = false, max = 2000 } = {}) {
  const v = body[field];
  if (v == null || (typeof v === 'string' && v.trim() === '')) {
    if (required) throw bad(field, 'is required');
    return null;
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw bad(field, 'must be text');
  const s = String(v).trim();
  if (s.length > max) throw bad(field, `must be at most ${max} characters`);
  return s;
}

export function int(body, field, { min = -Infinity, max = Infinity, required = false } = {}) {
  const v = body[field];
  if (v == null || v === '') {
    if (required) throw bad(field, 'is required');
    return null;
  }
  const n = Number(westernDigits(v));
  if (!Number.isInteger(n) || n < min || n > max) throw bad(field, `must be a whole number between ${min} and ${max}`);
  return n;
}

export function num(body, field, { min = -Infinity, max = Infinity } = {}) {
  const v = body[field];
  if (v == null || v === '') return null;
  const n = Number(westernDigits(v));
  if (!Number.isFinite(n) || n < min || n > max) throw bad(field, `must be a number between ${min} and ${max}`);
  return n;
}

export function date(body, field, { required = false } = {}) {
  const v = body[field];
  if (v == null || v === '') {
    if (required) throw bad(field, 'is required');
    return null;
  }
  const s = westernDigits(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw bad(field, 'must be a date YYYY-MM-DD');
  return s;
}

export function oneOf(body, field, allowed, { fallback = null } = {}) {
  const v = body[field];
  if (v == null || v === '') return fallback;
  if (!allowed.includes(v)) throw bad(field, `must be one of ${allowed.join(', ')}`);
  return v;
}

/** Only keep keys that the client actually sent (for PATCH). */
export function has(body, field) {
  return Object.prototype.hasOwnProperty.call(body, field);
}
