import { records, settings, newId, blobToDataURL, dataURLToBlob } from './store.js';
import { Camera, Redactor, fileToCanvas } from './camera.js';
import { transcribe, listModels, testKey, sanitize, traffic, GOOGLE_BASE } from './gemini.js';
import { PROXY_URL } from './config.js';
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

/** Where API calls go: the user's own key (direct to Google) or the clinic proxy (key held server-side). */
function connection() {
  const key = settings.getKey();
  if (key) return { base: GOOGLE_BASE, headers: { 'x-goog-api-key': key }, mode: 'own key' };
  if (PROXY_URL) {
    const pw = settings.getPassword();
    return { base: `${PROXY_URL.replace(/\/+$/, '')}/v1beta`, headers: pw ? { 'X-App-Password': pw } : {}, mode: 'clinic server' };
  }
  return null;
}

function updateKeyPill() {
  const pill = $('#keyStatus');
  const c = connection();
  if (c) { pill.textContent = `AI ready · ${c.mode}`; pill.className = 'pill pill-ok'; }
  else { pill.textContent = 'AI not set up'; pill.className = 'pill pill-warn'; }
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

function fallbackList() {
  return (cfg.fallbacks || '').split(',').map(s => s.trim()).filter(Boolean);
}

async function runAI(blob, onProgress = () => {}) {
  const conn = connection();
  if (!conn) {
    const err = new Error('The AI connection is not set up yet — see Settings.');
    err.noKey = true;
    throw err;
  }
  const dataUrl = await blobToDataURL(blob);
  return transcribe({
    conn,
    model: cfg.model,
    fallbacks: fallbackList(),
    onProgress,
    base64: dataUrl.split(',')[1],
    mimeType: blob.type || 'image/jpeg',
    drugHints: dict,
  });
}

function friendlyError(e) {
  const tried = e.tried ? ` (tried: ${e.tried.join(', ')})` : '';
  if (e.status === 503 || e.status === 500 || e.status === 504) return `Google's servers are overloaded right now${tried}. Wait a minute and tap again — see Settings → API traffic for details.`;
  if (e.status === 429) return `Free-tier limit reached${tried}. Wait a minute (or until tomorrow for the daily limit) and try again.`;
  if (e.status === 401) return 'Wrong or missing clinic password — set it in Settings.';
  if (e.status === 403 && /origin/i.test(e.message)) return 'The clinic server does not accept requests from this website address (ALLOWED_ORIGINS).';
  if (e.status === 400 && /api key/i.test(e.message)) return 'The API key was rejected. Check it in Settings / GitHub Secrets.';
  if (e.status === 404) return `Model "${cfg.model}" was not found. Pick another one in Settings → Load models.`;
  return e.message;
}

$('#btnConvert').addEventListener('click', async () => {
  const btn = $('#btnConvert');
  const st = $('#convertStatus');
  btn.disabled = true;
  setStatus(st, `Reading the handwriting with ${cfg.model}… (10–40 s)`, { busy: true });
  try {
    const blob = await redactor.toBlob();
    const t0 = Date.now();
    const { data, model } = await runAI(blob, msg => setStatus(st, msg, { busy: true }));
    const rec = {
      id: newId(),
      createdAt: Date.now(),
      status: 'needs_review',
      model,
      seconds: Math.round((Date.now() - t0) / 1000),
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
    toast(`Converted by ${model} in ${rec.seconds} s. Review the highlighted fields.`, 4000);
  } catch (e) {
    btn.disabled = false;
    setStatus(st, friendlyError(e), { error: true });
    if (e.noKey || e.status === 401) setTimeout(() => showTab('settings'), 1200);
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
  $('#editorTitle').textContent = `Review · ${fmtDate(r.createdAt)}${r.model ? ` · ${r.model}` : ''}`;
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
    const { data, model } = await runAI(r.image, msg => toast(msg, 30000));
    Object.assign(r, { ai: data, data, status: 'needs_review', model });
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
  $('#appPassword').value = settings.getPassword();
  if (settings.getKey()) $('#ownKeyBox').open = true;
  $('#proxyInfo').textContent = PROXY_URL
    ? `Clinic server: ${PROXY_URL} — the API key is stored in GitHub Secrets, nothing to install on this device.`
    : 'Clinic server not configured yet (set PROXY_URL in js/config.js). Until then, use your own key below.';
  $('#proxyInfo').className = PROXY_URL ? 'alert' : 'alert warn';
  if (!PROXY_URL) $('#ownKeyBox').open = true;
  $('#rememberKey').checked = cfg.rememberKey;
  $('#fallbackModels').value = cfg.fallbacks;
  fillModelSelect([
    { id: 'gemini-flash-latest', label: 'Gemini Flash — latest (recommended, free tier)' },
  ]);
  $('#drugDict').value = dict.join('\n');
}

function applyKeyFromUi() {
  const key = $('#apiKey').value.trim();
  const remember = $('#rememberKey').checked;
  settings.setKey(key, remember);
  settings.setPassword($('#appPassword').value);
  cfg = settings.save({
    rememberKey: remember,
    model: $('#modelSelect').value || cfg.model,
    fallbacks: $('#fallbackModels').value.trim(),
  });
  updateKeyPill();
  return connection();
}

$('#btnSaveSettings').addEventListener('click', () => {
  applyKeyFromUi();
  setStatus($('#settingsStatus'), `Saved. Using model: ${cfg.model}`);
});

$('#btnLoadModels').addEventListener('click', async () => {
  const conn = applyKeyFromUi();
  const st = $('#settingsStatus');
  if (!conn) return setStatus(st, 'Set up the AI connection first.', { error: true });
  setStatus(st, 'Loading models…', { busy: true });
  try {
    const models = await listModels(conn);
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
  const conn = applyKeyFromUi();
  const st = $('#settingsStatus');
  if (!conn) return setStatus(st, 'Set up the AI connection first.', { error: true });
  setStatus(st, 'Testing…', { busy: true });
  try {
    const reply = await testKey(conn, cfg.model);
    setStatus(st, `✓ Connection works (${conn.mode}, ${cfg.model} replied: "${reply.slice(0, 40)}")`);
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
  settings.setPassword('');
  $('#apiKey').value = '';
  $('#appPassword').value = '';
  currentId = null;
  $('#reviewEditor').hidden = true;
  updateKeyPill();
  renderList();
  toast('All records, the saved key and password were deleted from this device.');
});

// ---------------- API traffic ----------------
function renderTraffic() {
  const all = traffic.all();
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const today = all.filter(e => e.ts >= dayStart.getTime());
  const ok = today.filter(e => e.status === 200);
  const busy = today.filter(e => [500, 503, 504].includes(e.status)).length;
  const limited = today.filter(e => e.status === 429).length;
  const avg = ok.length ? Math.round(ok.reduce((n, e) => n + e.ms, 0) / ok.length / 100) / 10 : 0;
  const tokens = ok.reduce((n, e) => n + (e.tin || 0) + (e.tout || 0) + (e.tthink || 0), 0);
  const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
  $('#trafficSummary').innerHTML =
    stat(today.length, 'calls today') + stat(ok.length, 'succeeded') + stat(busy, 'overloaded (5xx)') +
    stat(limited, 'rate-limited (429)') + stat(ok.length ? `${avg} s` : '–', 'avg latency') + stat(tokens.toLocaleString(), 'tokens today');
  const tb = $('#trafficRows');
  tb.innerHTML = '';
  for (const e of all.slice(0, 60)) {
    const tr = document.createElement('tr');
    const cells = [
      new Date(e.ts).toLocaleTimeString(),
      `${e.model}${e.kind === 'test' ? ' (test)' : ''}${e.attempt > 1 ? ` #${e.attempt}` : ''}`,
      e.status === 200 ? '200 OK' : (e.status || 'network'),
      `${(e.ms / 1000).toFixed(1)} s`,
      e.status === 200 ? `${e.tin ?? '–'} / ${(e.tout ?? 0) + (e.tthink ?? 0)}` : '',
      e.note || '',
    ];
    cells.forEach((c, i) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (i === 2) td.className = e.status === 200 ? 'ok-t' : 'bad-t';
      if (i === 5) td.className = 'note';
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  }
}
window.addEventListener('traffic', renderTraffic);
$('#btnClearLog').addEventListener('click', () => {
  if (armed($('#btnClearLog'), 'Tap again')) traffic.clear();
});

// ---------------- boot ----------------
renderTraffic();
loadSettingsUi();
updateKeyPill();
renderList();
if (!camera.supported) $('#btnStartCam').disabled = true;
