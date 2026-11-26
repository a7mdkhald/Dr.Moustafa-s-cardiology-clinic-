// Gemini API client (called directly from the browser with the user's own key).

export const GOOGLE_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const S = { type: 'STRING' };
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    full_text: { type: 'STRING', description: 'Line-by-line transcription of the whole card, top to bottom.' },
    header: {
      type: 'OBJECT',
      properties: { name: S, phone: S, age: S, sex: S, date: S },
      required: ['name', 'phone', 'age', 'sex', 'date'],
      propertyOrdering: ['name', 'phone', 'age', 'sex', 'date'],
    },
    diagnoses: { type: 'ARRAY', items: S },
    visits: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          date: S,
          bp: S,
          notes: S,
          investigations: S,
          crossed_out: { type: 'BOOLEAN' },
          medications: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: S,
                dose: S,
                frequency: S,
                raw: { type: 'STRING', description: 'Exactly what is written, letter by letter, before any correction.' },
                uncertain: { type: 'BOOLEAN' },
              },
              required: ['name', 'dose', 'frequency', 'raw', 'uncertain'],
              propertyOrdering: ['raw', 'name', 'dose', 'frequency', 'uncertain'],
            },
          },
        },
        required: ['date', 'bp', 'notes', 'investigations', 'crossed_out', 'medications'],
        propertyOrdering: ['date', 'bp', 'notes', 'investigations', 'crossed_out', 'medications'],
      },
    },
  },
  required: ['full_text', 'header', 'diagnoses', 'visits'],
  propertyOrdering: ['full_text', 'header', 'diagnoses', 'visits'],
};

function buildPrompt(drugHints) {
  return `You are transcribing a photo of a handwritten patient follow-up card from an Egyptian clinic.
The printed header is Arabic; the doctor's notes are mostly English cursive with medical abbreviations.
Dates and numbers may use Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) — convert them to Western digits. Write dates as DD/MM/YYYY.

Rules:
1. The printed header has fields: الاسم (name), السن (age), النوع (sex), تليفون رقم (phone), التاريخ (date).
   Transcribe the name in Arabic script as written, and the phone number as Western digits. Leave a field empty if it is blank or hidden.
2. Transcribe faithfully. Do not invent drugs, doses or findings that are not written.
3. If you cannot read a word with confidence, write your best guess followed by [?] (e.g. "Concor[?]").
   If a word is unreadable, write [illegible]. Set "uncertain": true on any medication where name, dose or frequency is not clearly legible.
4. Each block of notes that starts with a blood pressure (e.g. a circled 120/70) and/or a date is a separate visit, in top-to-bottom order.
   Lines that are struck through are usually earlier visits — still transcribe them and set "crossed_out": true.
5. Medications are usually separated by "/". Split each into name, dose (e.g. "25", "1.25", "0.25") and frequency (e.g. "1x1", "½x1", "1x3").
   Keep "raw" as exactly written. In "name", use the correct brand spelling if you are confident which drug it is.
6. Common abbreviations: AF atrial fibrillation, MR/AR/TR mitral/aortic/tricuspid regurgitation, EF ejection fraction, U/S ultrasound,
   RBS random blood sugar, Hb haemoglobin, Cr creatinine, WBC white cells, Lt/Rt left/right, Echo echocardiography.
7. "full_text" is a plain line-by-line transcription of everything readable, with [?] markers.
${drugHints.length ? `\nKnown drug names used at this clinic (prefer these spellings when the handwriting matches; do not force a match):\n${drugHints.join(', ')}\n` : ''}`;
}

// ---------- traffic log (this device only) ----------
const LOG_KEY = 'rx-reader-traffic';
const LOG_MAX = 300;

export const traffic = {
  all() {
    try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { return []; }
  },
  add(entry) {
    const list = traffic.all();
    list.unshift(entry);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(list.slice(0, LOG_MAX))); } catch { /* full or blocked */ }
    window.dispatchEvent(new CustomEvent('traffic'));
  },
  clear() {
    try { localStorage.removeItem(LOG_KEY); } catch { /* blocked */ }
    window.dispatchEvent(new CustomEvent('traffic'));
  },
};

async function call(path, conn, init = {}, log = null) {
  const t0 = performance.now();
  let res, text, json;
  try {
    res = await fetch(`${conn.base}/${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...conn.headers, ...(init.headers || {}) },
    });
    text = await res.text();
  } catch (e) {
    if (log) traffic.add({ ...log, ts: Date.now(), status: 0, ms: Math.round(performance.now() - t0), note: 'Network error' });
    const err = new Error('Network error — check the internet connection.');
    err.status = 0;
    throw err;
  }
  try { json = JSON.parse(text); } catch { json = null; }
  const ms = Math.round(performance.now() - t0);
  if (!res.ok) {
    const msg = json?.error?.message || text || res.statusText;
    const err = new Error(`Gemini API ${res.status}: ${msg}`);
    err.status = res.status;
    const retryInfo = (json?.error?.details || []).find(d => String(d['@type'] || '').includes('RetryInfo'));
    if (retryInfo?.retryDelay) err.retryDelayMs = parseFloat(retryInfo.retryDelay) * 1000;
    if (log) traffic.add({ ...log, ts: Date.now(), status: res.status, ms, note: msg.slice(0, 160) });
    throw err;
  }
  if (log) {
    const u = json?.usageMetadata || {};
    traffic.add({ ...log, ts: Date.now(), status: res.status, ms, tin: u.promptTokenCount, tout: u.candidatesTokenCount, tthink: u.thoughtsTokenCount });
  }
  return json;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const RETRYABLE = new Set([0, 500, 502, 503, 504]);

export async function listModels(conn) {
  const out = [];
  let pageToken = '';
  for (let i = 0; i < 5; i++) {
    const json = await call(`models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, conn);
    for (const m of json.models || []) {
      const id = (m.name || '').replace(/^models\//, '');
      if (!id.includes('gemini')) continue;
      if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue;
      if (/image|tts|audio|live|embedding|robotics|computer-use/i.test(id)) continue;
      out.push({ id, label: m.displayName ? `${m.displayName} (${id})` : id });
    }
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

let autoFallbackCache = null;
async function autoFallbacks(conn, primary) {
  if (!autoFallbackCache) {
    try {
      const models = await listModels(conn);
      autoFallbackCache = models.map(m => m.id)
        .filter(id => /flash/i.test(id) && !/exp|tuning|thinking/i.test(id))
        // stable before preview, newest version first
        .sort((a, b) => (/preview/.test(a) - /preview/.test(b)) || b.localeCompare(a, undefined, { numeric: true }));
    } catch {
      autoFallbackCache = [];
    }
  }
  return autoFallbackCache.filter(id => id !== primary).slice(0, 3);
}

/**
 * Send one image (base64 JPEG, no data: prefix) and get the structured transcription.
 * Retries busy/overloaded errors with backoff, then falls back to other models.
 * Returns { data, model } — model is the one that actually answered.
 */
export async function transcribe({ conn, model, fallbacks = [], base64, mimeType = 'image/jpeg', drugHints = [], onProgress = () => {} }) {
  const body = JSON.stringify({
    contents: [{
      role: 'user',
      parts: [
        { text: buildPrompt(drugHints) },
        { inline_data: { mime_type: mimeType, data: base64 } },
      ],
    }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  });

  let chain = [model, ...fallbacks.filter(m => m && m !== model)];
  let autoLoaded = fallbacks.length > 0;
  let lastErr;

  for (let i = 0; i < chain.length; i++) {
    const m = chain[i];
    if (i > 0) onProgress(`Switching to ${m}…`);
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const json = await call(`models/${encodeURIComponent(m)}:generateContent`, conn, { method: 'POST', body },
          { model: m, kind: 'convert', attempt });
        return { data: parseAnswer(json), model: m };
      } catch (e) {
        lastErr = e;
        if (e.status === 400 || e.status === 401 || e.status === 403) {
          if (e.status === 401 || /api key|permission|unauthenticated/i.test(e.message)) throw e; // key problem: no point retrying
          break; // this model rejects the request: try the next one
        }
        if (e.status === 404) break;
        if (e.status === 429) {
          const wait = e.retryDelayMs || 0;
          if (attempt === 1 && wait > 0 && wait <= 20000) {
            onProgress(`Rate limit on ${m}, waiting ${Math.ceil(wait / 1000)} s…`);
            await sleep(wait + 500);
            continue;
          }
          break; // quota for this model is used up: another model has its own quota
        }
        if (RETRYABLE.has(e.status) || e.parse) {
          if (attempt < 3) {
            const wait = (attempt === 1 ? 2000 : 6000) + Math.random() * 1000;
            onProgress(`${m} is busy (${e.status || 'network'}). Retry ${attempt}/2 in ${Math.round(wait / 1000)} s…`);
            await sleep(wait);
            continue;
          }
          break;
        }
        throw e;
      }
    }
    // Ran out of attempts on this model: load automatic fallbacks once if none were configured.
    if (i === chain.length - 1 && !autoLoaded) {
      autoLoaded = true;
      onProgress('Looking for another available model…');
      chain = chain.concat((await autoFallbacks(conn, model)).filter(m2 => !chain.includes(m2)));
    }
  }
  lastErr.tried = chain;
  throw lastErr;
}

function parseAnswer(json) {
  const cand = json.candidates?.[0];
  if (!cand) {
    const reason = json.promptFeedback?.blockReason;
    throw new Error(reason ? `The model refused the image (${reason}).` : 'The model returned no answer.');
  }
  const text = (cand.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
  if (!text) {
    const err = new Error(`Empty answer (finish reason: ${cand.finishReason || 'unknown'}).`);
    err.parse = true;
    throw err;
  }
  try { return sanitize(JSON.parse(text)); } catch {
    const err = new Error('The model answer was not valid JSON.');
    err.parse = true;
    throw err;
  }
}

// Make sure every expected field exists so the review form never breaks.
export function sanitize(d = {}) {
  const str = v => (v == null ? '' : String(v));
  return {
    full_text: str(d.full_text),
    header: { name: str(d.header?.name), phone: str(d.header?.phone), age: str(d.header?.age), sex: str(d.header?.sex), date: str(d.header?.date) },
    diagnoses: Array.isArray(d.diagnoses) ? d.diagnoses.map(str) : [],
    visits: (Array.isArray(d.visits) ? d.visits : []).map(v => ({
      date: str(v?.date),
      bp: str(v?.bp),
      notes: str(v?.notes),
      investigations: str(v?.investigations),
      crossed_out: !!v?.crossed_out,
      medications: (Array.isArray(v?.medications) ? v.medications : []).map(m => ({
        name: str(m?.name),
        dose: str(m?.dose),
        frequency: str(m?.frequency),
        raw: str(m?.raw),
        uncertain: !!m?.uncertain,
      })),
    })),
  };
}

export async function testKey(conn, model) {
  const json = await call(`models/${encodeURIComponent(model)}:generateContent`, conn, {
    method: 'POST',
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ok' }] }] }),
  }, { model, kind: 'test', attempt: 1 });
  return (json.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
}
