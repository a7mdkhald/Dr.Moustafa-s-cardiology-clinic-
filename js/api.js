// Talks to the clinic API. Keeps the login token for this browser.

import { API_URL } from './config.js';

const TOKEN_KEY = 'clinic-token';
const USER_KEY = 'clinic-user';
const URL_KEY = 'clinic-api-url';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* blocked */ } },
};

export function apiBase() {
  return (API_URL || store.get(URL_KEY) || '').trim().replace(/\/+$/, '');
}
export function setApiBase(url) { store.set(URL_KEY, url ? url.trim().replace(/\/+$/, '') : null); }

export const session = {
  get token() { return store.get(TOKEN_KEY); },
  get user() { try { return JSON.parse(store.get(USER_KEY) || 'null'); } catch { return null; } },
  save({ token, user }) {
    if (token) store.set(TOKEN_KEY, token);
    if (user) store.set(USER_KEY, JSON.stringify(user));
  },
  clear() { store.set(TOKEN_KEY, null); store.set(USER_KEY, null); },
  get isDoctor() { return this.user?.role === 'doctor'; },
};

export class ApiError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

async function request(method, path, { body, raw, contentType, headers = {}, expect = 'json' } = {}) {
  const base = apiBase();
  if (!base) throw new ApiError(0, 'no_api', 'API address is not set');
  const h = { ...headers };
  if (session.token) h.Authorization = `Bearer ${session.token}`;
  let payload;
  if (raw !== undefined) { payload = raw; h['Content-Type'] = contentType; }
  else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  let res;
  try {
    res = await fetch(base + path, { method, headers: h, body: payload });
  } catch {
    throw new ApiError(0, 'network', 'network');
  }
  if (res.ok && expect === 'blob') return res.blob();
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const e = data?.error || {};
    const { code, message, ...details } = e;
    const err = new ApiError(res.status, code || 'http_' + res.status, message || res.statusText, details);
    if (res.status === 401 && path !== '/api/auth/login') { session.clear(); onUnauthorized(err); }
    throw err;
  }
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body, opts) => request('POST', path, { body, ...opts }),
  patch: (path, body) => request('PATCH', path, { body }),
  del: (path) => request('DELETE', path),
  upload: (path, file, contentType, headers) => request('POST', path, { raw: file, contentType, headers }),
  blob: (path) => request('GET', path, { expect: 'blob' }),
};

// Cache object URLs of downloaded images for this page session.
const blobCache = new Map();
export async function fileUrl(path) {
  if (!blobCache.has(path)) blobCache.set(path, api.blob(path).then(b => URL.createObjectURL(b)));
  try { return await blobCache.get(path); } catch (e) { blobCache.delete(path); throw e; }
}
