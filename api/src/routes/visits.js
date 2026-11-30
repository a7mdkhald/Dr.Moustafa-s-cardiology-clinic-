// Visits with vitals, notes, prescription items and investigations.

import { HttpError, nowIso, today, uuid, readJson, str, int, num, date, oneOf, has } from '../util.js';
import { requireRole, isDoctor } from '../auth.js';
import { auditStmt } from '../audit.js';
import { getPatientOr404, currentMeds } from './patients.js';
import { bookNextVisitStmt, completeByVisitStmt, unlinkVisitStmts } from './appointments.js';

const VISIT_TYPES = ['new', 'follow_up', 'consult', 'old_record'];
const RX_STATUS = ['new', 'continued', 'changed', 'stopped'];
const INV_TYPES = ['lab', 'echo', 'ecg', 'imaging', 'other'];
const MAX_RX = 40;
const MAX_INV = 40;

function applyVisitFields(v, body, { creating }) {
  const set = (field, fn) => { if (creating || has(body, field)) v[field] = fn(); };
  set('visit_date', () => date(body, 'visit_date') || today());
  set('visit_type', () => oneOf(body, 'visit_type', VISIT_TYPES, { fallback: 'follow_up' }));
  set('bp_sys', () => int(body, 'bp_sys', { min: 40, max: 300 }));
  set('bp_dia', () => int(body, 'bp_dia', { min: 20, max: 200 }));
  set('pulse', () => int(body, 'pulse', { min: 20, max: 250 }));
  set('weight_kg', () => num(body, 'weight_kg', { min: 1, max: 400 }));
  set('spo2', () => int(body, 'spo2', { min: 50, max: 100 }));
  set('complaint', () => str(body, 'complaint', { max: 4000 }));
  set('examination', () => str(body, 'examination', { max: 4000 }));
  set('assessment', () => str(body, 'assessment', { max: 4000 }));
  set('plan', () => str(body, 'plan', { max: 4000 }));
  set('next_visit', () => date(body, 'next_visit'));
}

async function cleanRxItems(env, items) {
  if (!Array.isArray(items)) throw new HttpError(400, 'invalid_field', 'rx_items must be a list');
  if (items.length > MAX_RX) throw new HttpError(400, 'invalid_field', `At most ${MAX_RX} drugs per visit`);
  const out = [];
  for (const [i, raw] of items.entries()) {
    const it = raw || {};
    const drug_name = str(it, 'drug_name', { required: true, max: 120 });
    let drug_id = str(it, 'drug_id', { max: 64 });
    if (!drug_id) {
      // Link to the catalog when the name matches exactly (case-insensitive).
      const d = await env.DB.prepare('SELECT id FROM drugs WHERE brand_name = ?').bind(drug_name).first();
      drug_id = d?.id || null;
    }
    out.push({
      id: uuid(), position: i, drug_id, drug_name,
      dose: str(it, 'dose', { max: 60 }),
      frequency: str(it, 'frequency', { max: 60 }),
      duration: str(it, 'duration', { max: 60 }),
      instructions: str(it, 'instructions', { max: 300 }),
      status: oneOf(it, 'status', RX_STATUS, { fallback: 'new' }),
    });
  }
  return out;
}

function cleanInvestigation(it, defaults = {}) {
  return {
    id: uuid(),
    type: oneOf(it, 'type', INV_TYPES, { fallback: 'lab' }),
    name: str(it, 'name', { required: true, max: 120 }),
    result: str(it, 'result', { max: 2000 }),
    unit: str(it, 'unit', { max: 30 }),
    done_on: date(it, 'done_on') || defaults.done_on || today(),
  };
}

const rxInsert = (env, visitId, r) => env.DB.prepare(
  `INSERT INTO rx_items (id, visit_id, position, drug_id, drug_name, dose, frequency, duration, instructions, status)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(r.id, visitId, r.position, r.drug_id, r.drug_name, r.dose, r.frequency, r.duration, r.instructions, r.status);

const invInsert = (env, user, patientId, visitId, iv) => env.DB.prepare(
  `INSERT INTO investigations (id, patient_id, visit_id, type, name, result, unit, done_on, created_by, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(iv.id, patientId, visitId, iv.type, iv.name, iv.result, iv.unit, iv.done_on, user.id, nowIso());

async function loadVisitDetails(env, visit) {
  const { results: rx } = await env.DB.prepare(
    'SELECT id, drug_id, drug_name, dose, frequency, duration, instructions, status FROM rx_items WHERE visit_id = ? ORDER BY position',
  ).bind(visit.id).all();
  const { results: inv } = await env.DB.prepare(
    'SELECT id, type, name, result, unit, done_on FROM investigations WHERE visit_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid',
  ).bind(visit.id).all();
  return { ...visit, rx_items: rx, investigations: inv };
}

const RECEPTION_VISIT_FIELDS = ['id', 'patient_id', 'visit_date', 'visit_type', 'next_visit', 'created_at'];
const forReception = v => Object.fromEntries(RECEPTION_VISIT_FIELDS.map(k => [k, v[k]]));

async function getVisitOr404(env, id) {
  const v = await env.DB.prepare('SELECT * FROM visits WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!v) throw new HttpError(404, 'not_found', 'Visit not found');
  return v;
}

// GET /api/patients/:id/visits?limit=&offset=&details=1
export async function listVisits(request, env, { user, params }) {
  await getPatientOr404(env, params.id);
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const { results } = await env.DB.prepare(
    `SELECT * FROM visits WHERE patient_id = ? AND deleted_at IS NULL
      ORDER BY visit_date DESC, created_at DESC LIMIT ? OFFSET ?`,
  ).bind(params.id, limit, offset).all();
  if (!isDoctor(user)) return { visits: results.map(forReception) };
  const withDetails = url.searchParams.get('details') !== '0';
  return { visits: withDetails ? await Promise.all(results.map(v => loadVisitDetails(env, v))) : results };
}

// GET /api/visits/:id
export async function getVisit(request, env, { user, params }) {
  const v = await getVisitOr404(env, params.id);
  if (!isDoctor(user)) return { visit: forReception(v) };
  return { visit: await loadVisitDetails(env, v) };
}

// POST /api/patients/:id/visits
export async function createVisit(request, env, { user, params }) {
  requireRole(user, 'doctor');
  await getPatientOr404(env, params.id);
  const body = await readJson(request);
  const now = nowIso();
  const v = { id: uuid(), patient_id: params.id, created_by: user.id, created_at: now, updated_at: now };
  applyVisitFields(v, body, { creating: true });
  const rx = await cleanRxItems(env, body.rx_items || []);
  const invIn = body.investigations || [];
  if (!Array.isArray(invIn) || invIn.length > MAX_INV) throw new HttpError(400, 'invalid_field', `investigations must be a list of at most ${MAX_INV}`);
  const inv = invIn.map(i => cleanInvestigation(i || {}, { done_on: v.visit_date }));

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO visits (id, patient_id, visit_date, visit_type, bp_sys, bp_dia, pulse, weight_kg, spo2,
                           complaint, examination, assessment, plan, next_visit, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(v.id, v.patient_id, v.visit_date, v.visit_type, v.bp_sys, v.bp_dia, v.pulse, v.weight_kg, v.spo2,
      v.complaint, v.examination, v.assessment, v.plan, v.next_visit, v.created_by, v.created_at, v.updated_at),
    ...rx.map(r => rxInsert(env, v.id, r)),
    ...inv.map(i => invInsert(env, user, v.patient_id, v.id, i)),
    env.DB.prepare('UPDATE patients SET updated_at = ? WHERE id = ?').bind(now, v.patient_id),
    ...(v.visit_type !== 'old_record' ? [completeByVisitStmt(env, user, v.patient_id, v.visit_date, v.id)] : []),
    ...(v.next_visit ? [bookNextVisitStmt(env, user, v.patient_id, v.next_visit, v.id)] : []),
    auditStmt(env, user, 'create', 'visit', v.id, null, { ...v, rx_items: rx, investigations: inv }),
  ]);
  return { visit: await loadVisitDetails(env, v) };
}

// PATCH /api/visits/:id — fields; rx_items (if sent) replaces the whole prescription
export async function updateVisit(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await loadVisitDetails(env, await getVisitOr404(env, params.id));
  const body = await readJson(request);
  const after = { ...before, updated_at: nowIso() };
  applyVisitFields(after, body, { creating: false });
  const stmts = [
    env.DB.prepare(
      `UPDATE visits SET visit_date = ?, visit_type = ?, bp_sys = ?, bp_dia = ?, pulse = ?, weight_kg = ?, spo2 = ?,
              complaint = ?, examination = ?, assessment = ?, plan = ?, next_visit = ?, updated_at = ? WHERE id = ?`,
    ).bind(after.visit_date, after.visit_type, after.bp_sys, after.bp_dia, after.pulse, after.weight_kg, after.spo2,
      after.complaint, after.examination, after.assessment, after.plan, after.next_visit, after.updated_at, after.id),
  ];
  if (has(body, 'rx_items')) {
    after.rx_items = await cleanRxItems(env, body.rx_items || []);
    stmts.push(env.DB.prepare('DELETE FROM rx_items WHERE visit_id = ?').bind(after.id));
    stmts.push(...after.rx_items.map(r => rxInsert(env, after.id, r)));
  }
  const nextChanged = after.next_visit !== before.next_visit;
  const dateChanged = after.visit_date !== before.visit_date || after.visit_type !== before.visit_type;
  if (nextChanged || dateChanged) {
    stmts.push(...unlinkVisitStmts(env, after.id, { nextVisit: nextChanged, completed: dateChanged }));
    if (dateChanged && after.visit_type !== 'old_record') stmts.push(completeByVisitStmt(env, user, after.patient_id, after.visit_date, after.id));
    if (nextChanged && after.next_visit) stmts.push(bookNextVisitStmt(env, user, after.patient_id, after.next_visit, after.id));
  }
  stmts.push(auditStmt(env, user, 'update', 'visit', after.id, before, after));
  await env.DB.batch(stmts);
  return { visit: await loadVisitDetails(env, after) };
}

// DELETE /api/visits/:id (soft)
export async function deleteVisit(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await getVisitOr404(env, params.id);
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE visits SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(at, at, before.id),
    ...unlinkVisitStmts(env, before.id),
    auditStmt(env, user, 'delete', 'visit', before.id, before, null),
  ]);
  return { ok: true };
}

// GET /api/patients/:id/last-prescription — for the "copy last prescription" button
export async function lastPrescription(request, env, { user, params }) {
  requireRole(user, 'doctor');
  await getPatientOr404(env, params.id);
  return { rx_items: await currentMeds(env, params.id) };
}

// ---------- investigations not tied to a visit (e.g. old echo report) ----------

export async function listInvestigations(request, env, { user, params }) {
  requireRole(user, 'doctor');
  await getPatientOr404(env, params.id);
  const { results } = await env.DB.prepare(
    `SELECT id, visit_id, type, name, result, unit, done_on, created_at FROM investigations
      WHERE patient_id = ? AND deleted_at IS NULL ORDER BY done_on DESC, created_at DESC, rowid DESC`,
  ).bind(params.id).all();
  return { investigations: results };
}

export async function addInvestigation(request, env, { user, params }) {
  requireRole(user, 'doctor');
  await getPatientOr404(env, params.id);
  const body = await readJson(request);
  const iv = cleanInvestigation(body);
  const visitId = str(body, 'visit_id', { max: 64 });
  if (visitId) {
    const v = await getVisitOr404(env, visitId);
    if (v.patient_id !== params.id) throw new HttpError(400, 'invalid_field', 'visit_id belongs to another patient');
  }
  await env.DB.batch([
    invInsert(env, user, params.id, visitId, iv),
    auditStmt(env, user, 'create', 'investigation', iv.id, null, iv),
  ]);
  return { investigation: { ...iv, visit_id: visitId } };
}

export async function updateInvestigation(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await env.DB.prepare('SELECT * FROM investigations WHERE id = ? AND deleted_at IS NULL').bind(params.id).first();
  if (!before) throw new HttpError(404, 'not_found', 'Investigation not found');
  const body = await readJson(request);
  const after = { ...before };
  if (has(body, 'type')) after.type = oneOf(body, 'type', INV_TYPES);
  if (has(body, 'name')) after.name = str(body, 'name', { required: true, max: 120 });
  if (has(body, 'result')) after.result = str(body, 'result', { max: 2000 });
  if (has(body, 'unit')) after.unit = str(body, 'unit', { max: 30 });
  if (has(body, 'done_on')) after.done_on = date(body, 'done_on') || before.done_on;
  await env.DB.batch([
    env.DB.prepare('UPDATE investigations SET type = ?, name = ?, result = ?, unit = ?, done_on = ? WHERE id = ?')
      .bind(after.type, after.name, after.result, after.unit, after.done_on, after.id),
    auditStmt(env, user, 'update', 'investigation', after.id, before, after),
  ]);
  return { investigation: after };
}

export async function deleteInvestigation(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await env.DB.prepare('SELECT * FROM investigations WHERE id = ? AND deleted_at IS NULL').bind(params.id).first();
  if (!before) throw new HttpError(404, 'not_found', 'Investigation not found');
  await env.DB.batch([
    env.DB.prepare('UPDATE investigations SET deleted_at = ? WHERE id = ?').bind(nowIso(), before.id),
    auditStmt(env, user, 'delete', 'investigation', before.id, before, null),
  ]);
  return { ok: true };
}

// GET /api/visits?date=YYYY-MM-DD — the day list (both roles; reception gets the trimmed view)
export async function visitsByDay(request, env, { user }) {
  const url = new URL(request.url);
  const day = date({ d: url.searchParams.get('date') || today() }, 'd');
  const field = url.searchParams.get('by') === 'next_visit' ? 'next_visit' : 'visit_date';
  const { results } = await env.DB.prepare(
    `SELECT v.*, p.full_name, p.file_no, p.phone FROM visits v JOIN patients p ON p.id = v.patient_id
      WHERE v.${field} = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY v.created_at`,
  ).bind(day).all();
  const patientInfo = r => ({ patient: { id: r.patient_id, full_name: r.full_name, file_no: r.file_no, phone: r.phone } });
  return {
    date: day,
    by: field,
    visits: results.map(r => ({ ...(isDoctor(user) ? stripJoin(r) : forReception(r)), ...patientInfo(r) })),
  };
}

function stripJoin(r) {
  const { full_name, file_no, phone, ...rest } = r;
  return rest;
}
