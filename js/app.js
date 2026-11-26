import { records, settings, newId, blobToDataURL, dataURLToBlob } from './store.js';
import { Camera, Redactor, fileToCanvas } from './camera.js';
import { transcribe, listModels, testKey, sanitize } from './gemini.js';
import { ReviewEditor, toText, toCsv } from './review.js';
import { DEFAULT_DRUGS, mergeDict } from './drugs.js';

const $ = sel => document.querySelector(sel);

// ---------------- shared state ----------------
let cfg = settings.load();
let dict = cfg.drugs || DEFAULT_DRUGS.slice();
let currentId = null;
let thumbUrls = [];
let reviewImgUrl = null;

// ---------------- small UI helpers ----------------
let toastTimer;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function setStatus(el, msg, { error = false, busy = false } = {}) {
  el.hidden = !msg;
  el.classList.toggle('error', error);
  el.innerHTML = '';
  if (busy) {
    const s = document.createElement('span');
    s.className = 'spinner';
    el.appendChild(s);
  }
  el.append(msg || '');
}

/** Two-tap confirmation without browser dialogs. Returns true on the second tap. */
function armed(btn, prompt) {
  if (btn.dataset.armed === '1') {
    btn.dataset.armed = '0';
    btn.textContent = btn.dataset.label;
    return true;
  }
  btn.dataset.label = btn.dataset.label || btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = prompt;
  setTimeout(() => {
    if (btn.dataset.armed === '1') { btn.dataset.armed = '0'; btn.textContent = btn.dataset.label; }
  }, 4000);
  return false;
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function fmtDate(ts) {
  return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function updateKeyPill() {
  const pill = $('#keyStatus');
  if (settings.getKey()) { pill.textContent = 'AI ready'; pill.className = 'pill pill-ok'; }
  else { pill.textContent = 'No API key'; pill.className = 'pill pill-warn'; }
}

// ---------------- tabs ----------------
function showTab(name) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  if (name !== 'camera') camera.stop(), camUi(false);
  if (name === 'review') renderList();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------------- camera tab ----------------
const camera = new Camera($('#video'));
const redactor = new Redactor($('#redactCanvas'));

function camUi(on) {
  $('#btnSnap').disabled = !on;
  $('#camPlaceholder').hidden = on;
  $('#btnStartCam').textContent = on ? 'Stop camera' : 'Start camera';
}

function showRedact(canvas) {
  camera.stop();
  camUi(false);
  redactor.setSource(canvas);
  $('#camStep-capture').hidden = true;
  $('#camStep-redact').hidden = false;
  setStatus($('#convertStatus'), '');
}

function resetCamera() {
  $('#camStep-capture').hidden = false;
  $('#camStep-redact').hidden = true;
  $('#btnConvert').disabled = false;
  setStatus($('#convertStatus'), '');
}

$('#btnStartCam').addEventListener('click', async () => {
  if (camera.stream) { camera.stop(); camUi(false); return; }
  try { await camera.start(); camUi(true); }
  catch (e) { toast(e.name === 'NotAllowedError' ? 'Camera permission was denied.' : e.message, 4000); }
});

$('#btnSnap').addEventListener('click', () => {
  try { showRedact(camera.snap()); } catch (e) { toast(e.message); }
});

for (const id of ['#fileCapture', '#fileUpload']) {
  $(id).addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { showRedact(await fileToCanvas(file)); } catch (err) { toast(err.message); }
  });
}

$('#btnRotate').addEventListener('click', () => redactor.rotate());
$('#btnUndoBox').addEventListener('click', () => redactor.undo());
$('#btnClearBoxes').addEventListener('click', () => redactor.clear());
$('#btnRetake').addEventListener('click', resetCamera);

async function runAI(blob) {
  const key = settings.getKey();
  if (!key) {
    const err = new Error('Add your free Gemini API key in Settings first.');
    err.noKey = true;
    throw err;
  }
  const dataUrl = await blobToDataURL(blob);
  return transcribe({
    key,
    model: cfg.model,
    base64: dataUrl.split(',')[1],
    mimeType: blob.type || 'image/jpeg',
    drugHints: dict,
  });
}

function friendlyError(e) {
  if (e.status === 429) return 'Free-tier limit reached for now. Wait a minute (or until tomorrow for the daily limit) and try again.';
  if (e.status === 400 && /api key/i.test(e.message)) return 'The API key was rejected. Check it in Settings.';
  if (e.status === 404) return `Model "${cfg.model}" was not found. Pick another one in Settings → Load models.`;
  if (e instanceof TypeError) return 'Network error — check your internet connection.';
  return e.message;
}

$('#btnConvert').addEventListener('click', async () => {
  if (!redactor.boxes.length && !armed($('#btnConvert'), 'No areas blacked out — tap again to send anyway')) return;
  const btn = $('#btnConvert');
  const st = $('#convertStatus');
  btn.disabled = true;
  setStatus(st, `Reading the handwriting with ${cfg.model}… (10–40 s)`, { busy: true });
  try {
    const blob = await redactor.toBlob();
    const data = await runAI(blob);
    const rec = {
      id: newId(),
      createdAt: Date.now(),
      status: 'needs_review',
      model: cfg.model,
      image: blob,
      ai: data,       // untouched AI output, kept for comparison
      data,           // human-edited version
    };
    await records.put(rec);
    resetCamera();
    currentId = rec.id;
    $('#filterStatus').value = 'needs_review';
    showTab('review');
    await openRecord(rec.id);
    toast('Converted. Please review every highlighted field.');
  } catch (e) {
    btn.disabled = false;
    setStatus(st, friendlyError(e), { error: true });
    if (e.noKey) setTimeout(() => showTab('settings'), 1200);
  }
});

// ---------------- review tab ----------------
const editor = new ReviewEditor($('#reviewEditor'));
editor.setDict(dict);

async function renderList() {
  const all = await records.all();
  const filter = $('#filterStatus').value;
  const list = filter === 'all' ? all : all.filter(r => r.status === filter);
  const ul = $('#recordList');
  thumbUrls.forEach(u => URL.revokeObjectURL(u));
  thumbUrls = [];
  ul.innerHTML = '';
  for (const r of list) {
    const li = document.createElement('li');
    li.dataset.id = r.id;
    li.classList.toggle('active', r.id === currentId);
    const img = document.createElement('img');
    const url = URL.createObjectURL(r.image);
    thumbUrls.push(url);
    img.src = url;
    img.alt = '';
    const meta = document.createElement('div');
    const meds = r.data.visits.reduce((n, v) => n + v.medications.length, 0);
    meta.innerHTML = `<div class="ttl"></div><div class="meta"></div>`;
    meta.querySelector('.ttl').textContent = `${r.status === 'approved' ? '✓ ' : '• '}${r.data.header.date || 'Undated card'}`;
    meta.querySelector('.meta').textContent = `${fmtDate(r.createdAt)} · ${r.data.visits.length} visits · ${meds} drugs`;
    li.append(img, meta);
    li.addEventListener('click', () => openRecord(r.id));
    ul.appendChild(li);
  }
  $('#emptyList').hidden = list.length > 0;
  const pending = all.filter(r => r.status === 'needs_review').length;
  const badge = $('#reviewBadge');
  badge.hidden = pending === 0;
  badge.textContent = pending;
}
$('#filterStatus').addEventListener('change', renderList);

let zoom = 1;
function applyZoom() {
  $('#reviewImage').style.width = `${zoom * 100}%`;
  $('#zoomLabel').textContent = `${Math.round(zoom * 100)}%`;
}
$('#btnZoomIn').addEventListener('click', () => { zoom = Math.min(4, zoom + 0.5); applyZoom(); });
$('#btnZoomOut').addEventListener('click', () => { zoom = Math.max(1, zoom - 0.5); applyZoom(); });

async function openRecord(id) {
  const r = await records.get(id);
  if (!r) return;
  currentId = id;
  $('#reviewEditor').hidden = false;
  if (reviewImgUrl) URL.revokeObjectURL(reviewImgUrl);
  reviewImgUrl = URL.createObjectURL(r.image);
  $('#reviewImage').src = reviewImgUrl;
  zoom = 1;
  applyZoom();
  $('#editorTitle').textContent = `Review · ${fmtDate(r.createdAt)}`;
  const st = $('#editorStatus');
  st.textContent = r.status === 'approved' ? `Approved ${r.approvedAt ? fmtDate(r.approvedAt) : ''}` : 'Needs review';
  st.className = `pill ${r.status === 'approved' ? 'pill-ok' : 'pill-warn'}`;
  editor.load(r.data);
  await renderList();
  if (window.innerWidth < 900) $('#reviewEditor').scrollIntoView({ behavior: 'smooth' });
}

async function saveCurrent(extra = {}) {
  const r = await records.get(currentId);
  if (!r) return null;
  Object.assign(r, { data: editor.collect() }, extra);
  await records.put(r);
  return r;
}

$('#btnSave').addEventListener('click', async () => {
  await saveCurrent();
  toast('Draft saved on this device.');
  renderList();
});

$('#btnApprove').addEventListener('click', async () => {
  const btn = $('#btnApprove');
  const n = editor.refresh();
  if (n > 0 && !armed(btn, `${n} still flagged — tap to approve anyway`)) return;
  const data = editor.collect();
  // Approved drug names grow the dictionary.
  const names = data.visits.flatMap(v => v.medications.map(m => m.name));
  dict = mergeDict(dict, names);
  cfg = settings.save({ drugs: dict });
  editor.setDict(dict);
  $('#drugDict').value = dict.join('\n');
  await saveCurrent({ status: 'approved', approvedAt: Date.now() });
  toast('Approved ✓');
  await openRecord(currentId);
});

$('#btnReconvert').addEventListener('click', async () => {
  const btn = $('#btnReconvert');
  if (!armed(btn, 'Replaces your edits — tap again')) return;
  const r = await records.get(currentId);
  btn.disabled = true;
  toast('Re-running the AI…', 30000);
  try {
    const data = await runAI(r.image);
    Object.assign(r, { ai: data, data, status: 'needs_review', model: cfg.model });
    delete r.approvedAt;
    await records.put(r);
    await openRecord(r.id);
    toast('Done. Review the new result.');
  } catch (e) {
    toast(friendlyError(e), 5000);
  } finally {
    btn.disabled = false;
  }
});

$('#btnExportJson').addEventListener('click', async () => {
  const r = await saveCurrent();
  const out = { id: r.id, status: r.status, createdAt: new Date(r.createdAt).toISOString(), model: r.model, data: r.data };
  download(`rx-${r.id.slice(0, 8)}.json`, JSON.stringify(out, null, 2), 'application/json');
});

$('#btnExportCsv').addEventListener('click', async () => {
  const r = await saveCurrent();
  download(`rx-${r.id.slice(0, 8)}.csv`, toCsv([r]), 'text/csv;charset=utf-8');
});

$('#btnCopy').addEventListener('click', async () => {
  const text = toText(editor.collect());
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard.'); }
  catch { download('rx.txt', text, 'text/plain;charset=utf-8'); }
});

$('#btnDelete').addEventListener('click', async () => {
  if (!armed($('#btnDelete'), 'Tap again to delete')) return;
  await records.delete(currentId);
  currentId = null;
  $('#reviewEditor').hidden = true;
  toast('Record deleted.');
  renderList();
});

// ---------------- settings tab ----------------
function fillModelSelect(models) {
  const sel = $('#modelSelect');
  sel.innerHTML = '';
  const ids = new Set();
  for (const m of models) {
    ids.add(m.id);
    sel.add(new Option(m.label, m.id));
  }
  if (!ids.has(cfg.model)) sel.add(new Option(cfg.model, cfg.model), 0);
  sel.value = cfg.model;
}

function loadSettingsUi() {
  $('#apiKey').value = settings.getKey();
  $('#rememberKey').checked = cfg.rememberKey;
  fillModelSelect([
    { id: 'gemini-flash-latest', label: 'Gemini Flash — latest (recommended, free tier)' },
  ]);
  $('#drugDict').value = dict.join('\n');
}

function applyKeyFromUi() {
  const key = $('#apiKey').value.trim();
  const remember = $('#rememberKey').checked;
  settings.setKey(key, remember);
  cfg = settings.save({ rememberKey: remember, model: $('#modelSelect').value || cfg.model });
  updateKeyPill();
  return key;
}

$('#btnSaveSettings').addEventListener('click', () => {
  applyKeyFromUi();
  setStatus($('#settingsStatus'), `Saved. Using model: ${cfg.model}`);
});

$('#btnLoadModels').addEventListener('click', async () => {
  const key = applyKeyFromUi();
  const st = $('#settingsStatus');
  if (!key) return setStatus(st, 'Enter your API key first.', { error: true });
  setStatus(st, 'Loading models…', { busy: true });
  try {
    const models = await listModels(key);
    fillModelSelect([
      { id: 'gemini-flash-latest', label: 'Gemini Flash — latest (recommended)' },
      ...models.filter(m => m.id !== 'gemini-flash-latest'),
    ]);
    setStatus(st, `${models.length} models available to this key. "Flash" models have the most generous free limits; "Pro" models are more accurate but may need billing.`);
  } catch (e) {
    setStatus(st, friendlyError(e), { error: true });
  }
});

$('#modelSelect').addEventListener('change', () => { cfg = settings.save({ model: $('#modelSelect').value }); });

$('#btnTestKey').addEventListener('click', async () => {
  const key = applyKeyFromUi();
  const st = $('#settingsStatus');
  if (!key) return setStatus(st, 'Enter your API key first.', { error: true });
  setStatus(st, 'Testing…', { busy: true });
  try {
    const reply = await testKey(key, cfg.model);
    setStatus(st, `✓ Key works with ${cfg.model} (model replied: "${reply.slice(0, 40)}")`);
  } catch (e) {
    setStatus(st, friendlyError(e), { error: true });
  }
});

$('#btnSaveDict').addEventListener('click', () => {
  dict = mergeDict([], $('#drugDict').value.split('\n'));
  cfg = settings.save({ drugs: dict });
  editor.setDict(dict);
  $('#drugDict').value = dict.join('\n');
  toast(`Dictionary saved (${dict.length} names).`);
});

$('#btnResetDict').addEventListener('click', () => {
  if (!armed($('#btnResetDict'), 'Tap again to reset')) return;
  dict = DEFAULT_DRUGS.slice();
  cfg = settings.save({ drugs: dict });
  editor.setDict(dict);
  $('#drugDict').value = dict.join('\n');
});

$('#btnExportAll').addEventListener('click', async () => {
  const all = await records.all();
  const out = [];
  for (const r of all) out.push({ ...r, image: await blobToDataURL(r.image) });
  download(`rx-reader-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ version: 1, records: out, drugs: dict }), 'application/json');
});

$('#importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    let n = 0;
    for (const r of json.records || []) {
      if (!r.id || !r.image) continue;
      await records.put({ ...r, image: await dataURLToBlob(r.image), data: sanitize(r.data), ai: sanitize(r.ai || r.data) });
      n++;
    }
    if (Array.isArray(json.drugs)) {
      dict = mergeDict(dict, json.drugs);
      cfg = settings.save({ drugs: dict });
      editor.setDict(dict);
      $('#drugDict').value = dict.join('\n');
    }
    toast(`Imported ${n} records.`);
    renderList();
  } catch {
    toast('That file is not a valid Rx Reader backup.');
  }
});

$('#btnWipe').addEventListener('click', async () => {
  if (!armed($('#btnWipe'), 'Tap again to delete EVERYTHING')) return;
  await records.clear();
  settings.setKey('', false);
  $('#apiKey').value = '';
  currentId = null;
  $('#reviewEditor').hidden = true;
  updateKeyPill();
  renderList();
  toast('All records and the saved key were deleted from this device.');
});

// ---------------- boot ----------------
loadSettingsUi();
updateKeyPill();
renderList();
if (!camera.supported) $('#btnStartCam').disabled = true;
