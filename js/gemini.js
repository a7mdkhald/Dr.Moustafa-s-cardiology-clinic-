// Gemini API client (called directly from the browser with the user's own key).

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

const S = { type: 'STRING' };
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    full_text: { type: 'STRING', description: 'Line-by-line transcription of the whole card, top to bottom.' },
    header: {
      type: 'OBJECT',
      properties: { age: S, sex: S, date: S },
      required: ['age', 'sex', 'date'],
      propertyOrdering: ['age', 'sex', 'date'],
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
1. NEVER output the patient's name or phone number, even if visible. Some areas may be blacked out on purpose.
2. Transcribe faithfully. Do not invent drugs, doses or findings that are not written.
3. If you cannot read a word with confidence, write your best guess followed by [?] (e.g. "Concor[?]").
   If a word is unreadable, write [illegible]. Set "uncertain": true on any medication where name, dose or frequency is not clearly legible.
4. Each block of notes that starts with a blood pressure (e.g. a circled 120/70) and/or a date is a separate visit, in top-to-bottom order.
   Lines that are struck through are usually earlier visits — still transcribe them and set "crossed_out": true.
5. Medications are usually separated by "/". Split each into name, dose (e.g. "25", "1.25", "0.25") and frequency (e.g. "1x1", "½x1", "1x3").
   Keep "raw" as exactly written. In "name", use the correct brand spelling if you are confident which drug it is.
6. Common abbreviations: AF atrial fibrillation, MR/AR/TR mitral/aortic/tricuspid regurgitation, EF ejection fraction, U/S ultrasound,
   RBS random blood sugar, Hb haemoglobin, Cr creatinine, WBC white cells, Lt/Rt left/right, Echo echocardiography.
7. "full_text" is a plain line-by-line transcription of everything readable (except name/phone), with [?] markers.
${drugHints.length ? `\nKnown drug names used at this clinic (prefer these spellings when the handwriting matches; do not force a match):\n${drugHints.join(', ')}\n` : ''}`;
}

async function call(path, key, init = {}) {
  const res = await fetch(`${BASE}/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, ...(init.headers || {}) },
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || text || res.statusText;
    const err = new Error(`Gemini API ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function listModels(key) {
  const out = [];
  let pageToken = '';
  for (let i = 0; i < 5; i++) {
    const json = await call(`models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, key);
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

/**
 * Send one image (base64 JPEG, no data: prefix) and get the structured transcription.
 */
export async function transcribe({ key, model, base64, mimeType = 'image/jpeg', drugHints = [] }) {
  const body = {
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
  };
  const json = await call(`models/${encodeURIComponent(model)}:generateContent`, key, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const cand = json.candidates?.[0];
  if (!cand) {
    const reason = json.promptFeedback?.blockReason;
    throw new Error(reason ? `The model refused the image (${reason}).` : 'The model returned no answer.');
  }
  const text = (cand.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
  if (!text) throw new Error(`Empty answer (finish reason: ${cand.finishReason || 'unknown'}).`);
  let data;
  try { data = JSON.parse(text); } catch {
    throw new Error('The model answer was not valid JSON. Try again or pick another model.');
  }
  return sanitize(data);
}

// Make sure every expected field exists so the review form never breaks.
export function sanitize(d = {}) {
  const str = v => (v == null ? '' : String(v));
  return {
    full_text: str(d.full_text),
    header: { age: str(d.header?.age), sex: str(d.header?.sex), date: str(d.header?.date) },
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

export async function testKey(key, model) {
  const json = await call(`models/${encodeURIComponent(model)}:generateContent`, key, {
    method: 'POST',
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ok' }] }] }),
  });
  return (json.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
}
