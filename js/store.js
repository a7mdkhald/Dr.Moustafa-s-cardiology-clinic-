// Local persistence: records + images in IndexedDB, settings in localStorage.
// Nothing here ever leaves the browser.

const DB_NAME = 'rx-reader';
const DB_VERSION = 1;
const STORE = 'records';

let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const s = d.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const records = {
  async put(rec) {
    rec.updatedAt = Date.now();
    await tx('readwrite', s => reqP(s.put(rec)));
    return rec;
  },
  get(id) { return tx('readonly', s => reqP(s.get(id))); },
  async all() {
    const list = await tx('readonly', s => reqP(s.getAll()));
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  delete(id) { return tx('readwrite', s => reqP(s.delete(id))); },
  clear() { return tx('readwrite', s => reqP(s.clear())); },
};

export function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
}

// ---------- settings ----------
const SKEY = 'rx-reader-settings';
const KEY_LOCAL = 'rx-reader-apikey';
let sessionKey = '';

export const settings = {
  load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch { s = {}; }
    return {
      model: s.model || 'gemini-flash-latest',
      rememberKey: s.rememberKey !== false,
      fallbacks: typeof s.fallbacks === 'string' ? s.fallbacks : '',
      drugs: Array.isArray(s.drugs) ? s.drugs : null,
    };
  },
  save(partial) {
    const cur = settings.load();
    const next = { ...cur, ...partial };
    try { localStorage.setItem(SKEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    return next;
  },
  getKey() {
    if (sessionKey) return sessionKey;
    try { return localStorage.getItem(KEY_LOCAL) || ''; } catch { return ''; }
  },
  getPassword() {
    try { return localStorage.getItem('rx-reader-pw') || ''; } catch { return ''; }
  },
  setPassword(pw) {
    try { pw ? localStorage.setItem('rx-reader-pw', pw) : localStorage.removeItem('rx-reader-pw'); } catch { /* blocked */ }
  },
  setKey(key, remember) {
    sessionKey = key;
    try {
      if (remember && key) localStorage.setItem(KEY_LOCAL, key);
      else localStorage.removeItem(KEY_LOCAL);
    } catch { /* storage blocked */ }
  },
};

// ---------- blob helpers ----------
export function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataURLToBlob(url) {
  const r = await fetch(url);
  return r.blob();
}
