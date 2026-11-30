// Patients: register, search, view file, edit (incl. file number), soft-delete. Problem list.

import {
  HttpError, nowIso, today, uuid, readJson, str, int, date, oneOf, has,
  normalizeSearch, normalizePhone, westernDigits,
} from '../util.js';
import { requireRole, isDoctor } from '../auth.js';
import { auditStmt } from '../audit.js';

const PATIENT_COLS = 'id, file_no, full_name, phone, phone2, sex, birth_date, birth_date_estimated, diagnosis, registered_on, address, allergies, notes, created_by, created_at, updated_at';

export async function getPatientOr404(env, id) {
  const p = await env.DB.prepare(`SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL`).bind(id).first();
  if (!p) throw new HttpError(404, 'not_found', 'Patient not found');
  return p;
}

function ageFrom(birthDate) {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T00:00:00Z`);
  const n = new Date();
  let age = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

export function present(p) {
  const out = {};
  for (const k of PATIENT_COLS.split(', ')) out[k] = p[k];
  out.birth_date_estimated = !!p.birth_date_estimated;
  out.age = ageFrom(p.birth_date);
  return out;
}

/** Apply body fields onto a patient object (create or patch). */
function applyFields(target, body, { creating }) {
  const set = (field, fn) => { if (creating || has(body, field)) target[field] = fn(); };
  set('full_name', () => str(body, 'full_name', { required: true, max: 160 }));
  set('phone', () => normalizePhone(str(body, 'phone', { max: 30 })));
  set('phone2', () => normalizePhone(str(body, 'phone2', { max: 30 })));
  set('sex', () => oneOf(body, 'sex', ['M', 'F']));
  set('address', () => str(body, 'address', { max: 300 }));
  set('allergies', () => str(body, 'allergies', { max: 1000 }));
  set('notes', () => str(body, 'notes', { max: 4000 }));
  set('diagnosis', () => str(body, 'diagnosis', { max: 4000 }));
  if (creating || has(body, 'registered_on')) target.registered_on = date(body, 'registered_on') || target.registered_on || today();
  // Either an exact birth date, or an age (converted to an estimated birth date).
  if (has(body, 'birth_date') && body.birth_date) {
    target.birth_date = date(body, 'birth_date');
    target.birth_date_estimated = 0;
  } else if (has(body, 'age') && body.age !== '' && body.age != null) {
    const age = int(body, 'age', { min: 0, max: 130 });
    const d = new Date();
    d.setUTCFullYear(d.getUTCFullYear() - age);
    target.birth_date = d.toISOString().slice(0, 10);
    target.birth_date_estimated = 1;
  } else if (creating || (has(body, 'birth_date') && !body.birth_date)) {
    target.birth_date = null;
    target.birth_date_estimated = 0;
  }
  if (target.full_name) target.name_search = normalizeSearch(target.full_name);
}

async function nextFileNo(env) {
  const row = await env.DB.prepare('SELECT COALESCE(MAX(file_no), 0) + 1 AS n FROM patients').first();
  return row.n;
}

async function assertFileNoFree(env, fileNo, exceptId = '') {
  const row = await env.DB.prepare('SELECT id, full_name FROM patients WHERE file_no = ? AND id != ?').bind(fileNo, exceptId).first();
  if (row) throw new HttpError(409, 'file_no_taken', `File number ${fileNo} already belongs to ${row.full_name}`);
}

// GET /api/patients?q=&limit=
export async function searchPatients(request, env) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
  let rows;
  if (!q) {
    ({ results: rows } = await env.DB.prepare(
      `SELECT ${PATIENT_COLS} FROM patients WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?`,
    ).bind(limit).all());
  } else {
    const digits = westernDigits(q).replace(/[\s-]/g, '');
    if (/^\d+$/.test(digits)) {
      // file number (exact first) or phone fragment
      ({ results: rows } = await env.DB.prepare(
        `SELECT ${PATIENT_COLS} FROM patients
          WHERE deleted_at IS NULL AND (file_no = ? OR phone LIKE ? OR phone2 LIKE ?)
          ORDER BY (file_no = ?) DESC, updated_at DESC LIMIT ?`,
      ).bind(Number(digits), `%${digits}%`, `%${digits}%`, Number(digits), limit).all());
    } else {
      const tokens = normalizeSearch(q).split(' ').filter(Boolean).slice(0, 5);
      if (!tokens.length) return { patients: [] };
      const where = tokens.map(() => 'name_search LIKE ?').join(' AND ');
      ({ results: rows } = await env.DB.prepare(
        `SELECT ${PATIENT_COLS} FROM patients
          WHERE deleted_at IS NULL AND ${where}
          ORDER BY (name_search LIKE ?) DESC, updated_at DESC LIMIT ?`,
      ).bind(...tokens.map(t => `%${t}%`), `${tokens[0]}%`, limit).all());
    }
  }
  return { patients: rows.map(present) };
}

// POST /api/patients
export async function createPatient(request, env, { user }) {
  requireRole(user, 'reception'); // the assistant registers patients
  const body = await readJson(request);
  const p = { id: uuid() };
  applyFields(p, body, { creating: true });

  // Duplicate guard: same phone already registered (client can resend with force: true)
  if (p.phone && !body.force) {
    const dup = await env.DB.prepare('SELECT id, file_no, full_name FROM patients WHERE deleted_at IS NULL AND (phone = ? OR phone2 = ?) LIMIT 1')
      .bind(p.phone, p.phone).first();
    if (dup) {
      const err = new HttpError(409, 'possible_duplicate', `A patient with this phone already exists: ${dup.full_name} (file ${dup.file_no})`);
      err.details = { existing: dup };
      throw err;
    }
  }

  const wantedFileNo = int(body, 'file_no', { min: 1, max: 99999999 });
  if (wantedFileNo) await assertFileNoFree(env, wantedFileNo);
  p.created_by = user.id;
  p.created_at = p.updated_at = nowIso();

  // Retry a couple of times in case two people register at the same moment and grab the same number.
  for (let attempt = 0; attempt < 3; attempt++) {
    p.file_no = wantedFileNo || await nextFileNo(env);
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO patients (id, file_no, full_name, name_search, phone, phone2, sex, birth_date, birth_date_estimated,
                                 address, allergies, notes, diagnosis, registered_on, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(p.id, p.file_no, p.full_name, p.name_search, p.phone, p.phone2, p.sex, p.birth_date, p.birth_date_estimated,
          p.address, p.allergies, p.notes, p.diagnosis, p.registered_on, p.created_by, p.created_at, p.updated_at),
        auditStmt(env, user, 'create', 'patient', p.id, null, p),
      ]);
      return { patient: present(p) };
    } catch (e) {
      if (!/UNIQUE/i.test(String(e.message)) || wantedFileNo) throw e;
    }
  }
  throw new HttpError(409, 'file_no_conflict', 'Could not assign a file number, please try again');
}

// GET /api/patients/:id — the patient file header + summary
export async function getPatient(request, env, { user, params }) {
  const p = await getPatientOr404(env, params.id);
  const out = { patient: present(p) };
  if (p.created_by) {
    const u = await env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(p.created_by).first();
    out.patient.created_by_name = u?.name || null;
  }
  const last = await env.DB.prepare(
    `SELECT id, visit_date, next_visit FROM visits WHERE patient_id = ? AND deleted_at IS NULL
      ORDER BY visit_date DESC, created_at DESC LIMIT 1`,
  ).bind(p.id).first();
  const counts = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM visits WHERE patient_id = ?1 AND deleted_at IS NULL) AS visits,
            (SELECT COUNT(*) FROM attachments WHERE patient_id = ?1 AND deleted_at IS NULL) AS attachments`,
  ).bind(p.id).first();
  out.summary = { last_visit: last?.visit_date || null, next_visit: last?.next_visit || null, ...counts };
  if (isDoctor(user)) {
    const { results: problems } = await env.DB.prepare(
      `SELECT id, name, status, noted_on, created_at FROM problems WHERE patient_id = ? AND deleted_at IS NULL
        ORDER BY status = 'active' DESC, created_at DESC`,
    ).bind(p.id).all();
    out.problems = problems;
    out.current_medications = last ? await currentMeds(env, p.id) : [];
  }
  return out;
}

/** Drugs from the latest visit that has a prescription, excluding stopped ones. */
export async function currentMeds(env, patientId) {
  const v = await env.DB.prepare(
    `SELECT v.id, v.visit_date FROM visits v
      WHERE v.patient_id = ? AND v.deleted_at IS NULL AND EXISTS (SELECT 1 FROM rx_items r WHERE r.visit_id = v.id)
      ORDER BY v.visit_date DESC, v.created_at DESC LIMIT 1`,
  ).bind(patientId).first();
  if (!v) return [];
  const { results } = await env.DB.prepare(
    `SELECT drug_id, drug_name, dose, frequency, duration, instructions, status FROM rx_items
      WHERE visit_id = ? AND status != 'stopped' ORDER BY position`,
  ).bind(v.id).all();
  return results.map(r => ({ ...r, since_visit: v.visit_date }));
}

// PATCH /api/patients/:id
export async function updatePatient(request, env, { user, params }) {
  const body = await readJson(request);
  const before = await getPatientOr404(env, params.id);
  const after = { ...before };
  applyFields(after, body, { creating: false });
  if (has(body, 'file_no')) {
    after.file_no = int(body, 'file_no', { min: 1, max: 99999999, required: true });
    if (after.file_no !== before.file_no) await assertFileNoFree(env, after.file_no, before.id);
  }
  after.updated_at = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE patients SET file_no = ?, full_name = ?, name_search = ?, phone = ?, phone2 = ?, sex = ?, birth_date = ?,
              birth_date_estimated = ?, address = ?, allergies = ?, notes = ?, diagnosis = ?, registered_on = ?, updated_at = ? WHERE id = ?`,
    ).bind(after.file_no, after.full_name, after.name_search, after.phone, after.phone2, after.sex, after.birth_date,
      after.birth_date_estimated, after.address, after.allergies, after.notes, after.diagnosis, after.registered_on, after.updated_at, after.id),
    auditStmt(env, user, 'update', 'patient', after.id, before, after),
  ]);
  return { patient: present(after) };
}

// DELETE /api/patients/:id (soft, doctor only)
export async function deletePatient(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await getPatientOr404(env, params.id);
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE patients SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(at, at, before.id),
    auditStmt(env, user, 'delete', 'patient', before.id, before, null),
  ]);
  return { ok: true };
}

// ---------- problem list (doctor) ----------

export async function addProblem(request, env, { user, params }) {
  requireRole(user, 'doctor');
  await getPatientOr404(env, params.id);
  const body = await readJson(request);
  const now = nowIso();
  const pr = {
    id: uuid(), patient_id: params.id,
    name: str(body, 'name', { required: true, max: 200 }),
    status: oneOf(body, 'status', ['active', 'resolved'], { fallback: 'active' }),
    noted_on: date(body, 'noted_on') || today(),
    created_by: user.id, created_at: now, updated_at: now,
  };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO problems (id, patient_id, name, status, noted_on, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(pr.id, pr.patient_id, pr.name, pr.status, pr.noted_on, pr.created_by, pr.created_at, pr.updated_at),
    auditStmt(env, user, 'create', 'problem', pr.id, null, pr),
  ]);
  return { problem: pr };
}

export async function updateProblem(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await env.DB.prepare('SELECT * FROM problems WHERE id = ? AND deleted_at IS NULL').bind(params.id).first();
  if (!before) throw new HttpError(404, 'not_found', 'Problem not found');
  const body = await readJson(request);
  const after = { ...before, updated_at: nowIso() };
  if (has(body, 'name')) after.name = str(body, 'name', { required: true, max: 200 });
  if (has(body, 'status')) after.status = oneOf(body, 'status', ['active', 'resolved']);
  if (body.deleted) after.deleted_at = after.updated_at;
  await env.DB.batch([
    env.DB.prepare('UPDATE problems SET name = ?, status = ?, updated_at = ?, deleted_at = ? WHERE id = ?')
      .bind(after.name, after.status, after.updated_at, after.deleted_at, after.id),
    auditStmt(env, user, body.deleted ? 'delete' : 'update', 'problem', after.id, before, after),
  ]);
  return { problem: after };
}
