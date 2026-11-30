// Today's list: who is expected / waiting / done on a given day.

import { HttpError, nowIso, today, uuid, readJson, str, date, oneOf, has } from '../util.js';
import { auditStmt } from '../audit.js';
import { requireRole, isDoctor } from '../auth.js';
import { getPatientOr404 } from './patients.js';

const STATUSES = ['scheduled', 'arrived', 'done', 'cancelled'];

// ---------- statements used by the visit routes ----------

/** Book (or keep) an appointment on a visit's next_visit date. */
export function bookNextVisitStmt(env, user, patientId, dateStr, fromVisitId) {
  const now = nowIso();
  return env.DB.prepare(
    `INSERT INTO appointments (id, patient_id, date, status, source, from_visit_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'scheduled', 'next_visit', ?, ?, ?, ?)
     ON CONFLICT(patient_id, date) DO UPDATE SET
       from_visit_id = excluded.from_visit_id,
       status = CASE WHEN appointments.status = 'cancelled' THEN 'scheduled' ELSE appointments.status END,
       updated_at = excluded.updated_at`,
  ).bind(uuid(), patientId, dateStr, fromVisitId, user.id, now, now);
}

/** A visit was recorded on a date: that day's appointment becomes "done" (created if it was a walk-in). */
export function completeByVisitStmt(env, user, patientId, dateStr, visitId) {
  const now = nowIso();
  return env.DB.prepare(
    `INSERT INTO appointments (id, patient_id, date, status, source, visit_id, done_at, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'done', 'walk_in', ?, ?, ?, ?, ?)
     ON CONFLICT(patient_id, date) DO UPDATE SET
       status = 'done', visit_id = excluded.visit_id,
       done_at = COALESCE(appointments.done_at, excluded.done_at),
       arrived_at = COALESCE(appointments.arrived_at, excluded.done_at),
       updated_at = excluded.updated_at`,
  ).bind(uuid(), patientId, dateStr, visitId, now, user.id, now, now);
}

/**
 * Which appointment does a new visit complete?
 *  1. the one the doctor started the visit from (appointment_id), if it belongs to this patient;
 *  2. else this patient's open appointment on the visit date, or one still "waiting" from the day before
 *     (a patient checked in before midnight and seen after it).
 * Returns the statement that marks it done, or a walk-in "done" row when nothing matches.
 */
export async function completeVisitAppointmentStmt(env, user, patientId, visitDate, visitId, appointmentId) {
  let target = null;
  if (appointmentId) {
    target = await env.DB.prepare('SELECT id FROM appointments WHERE id = ? AND patient_id = ?').bind(appointmentId, patientId).first();
  }
  if (!target) {
    target = await env.DB.prepare(
      `SELECT id FROM appointments
        WHERE patient_id = ?1
          AND ((date = ?2 AND status IN ('arrived', 'scheduled')) OR (date = date(?2, '-1 day') AND status = 'arrived'))
        ORDER BY status = 'arrived' DESC, date DESC LIMIT 1`,
    ).bind(patientId, visitDate).first();
  }
  if (!target) return completeByVisitStmt(env, user, patientId, visitDate, visitId);
  const now = nowIso();
  return env.DB.prepare(
    `UPDATE appointments SET status = 'done', visit_id = ?, done_at = COALESCE(done_at, ?), arrived_at = COALESCE(arrived_at, ?), updated_at = ?
      WHERE id = ?`,
  ).bind(visitId, now, now, now, target.id);
}

/** Undo the automatic bookings of a visit (used when the visit is deleted or its dates change). */
export function unlinkVisitStmts(env, visitId, { nextVisit = true, completed = true } = {}) {
  const out = [];
  if (nextVisit) {
    out.push(env.DB.prepare(`DELETE FROM appointments WHERE from_visit_id = ? AND status = 'scheduled'`).bind(visitId));
  }
  if (completed) {
    out.push(env.DB.prepare(`DELETE FROM appointments WHERE visit_id = ? AND source = 'walk_in'`).bind(visitId));
    out.push(env.DB.prepare(`UPDATE appointments SET status = 'arrived', visit_id = NULL, done_at = NULL, updated_at = ? WHERE visit_id = ?`)
      .bind(nowIso(), visitId));
  }
  return out;
}

// ---------- endpoints ----------

const present = r => ({
  id: r.id, date: r.date, status: r.status, source: r.source, visit_id: r.visit_id, note: r.note,
  arrived_at: r.arrived_at, done_at: r.done_at, created_at: r.created_at,
  patient: { id: r.patient_id, full_name: r.full_name, file_no: r.file_no, phone: r.phone },
});

const ORDER = `CASE a.status WHEN 'arrived' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'done' THEN 2 ELSE 3 END,
               COALESCE(a.arrived_at, a.created_at)`;

// GET /api/appointments?date=YYYY-MM-DD
export async function listAppointments(request, env) {
  const url = new URL(request.url);
  const day = date({ d: url.searchParams.get('date') || today() }, 'd');
  // "since" = the clinic's local midnight for that day (sent by the app), so yesterday's late patients
  // who were finished after midnight still show as done today.
  const sinceRaw = url.searchParams.get('since');
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : `${day}T00:00:00.000Z`;
  const { results } = await env.DB.prepare(
    `SELECT a.*, p.full_name, p.file_no, p.phone FROM appointments a JOIN patients p ON p.id = a.patient_id
      WHERE (a.date = ?1
             OR (a.date = date(?1, '-1 day') AND (a.status = 'arrived' OR (a.status = 'done' AND a.done_at >= ?2))))
        AND p.deleted_at IS NULL
      ORDER BY ${ORDER}`,
  ).bind(day, since).all();
  const counts = { scheduled: 0, arrived: 0, done: 0, cancelled: 0 };
  results.forEach(r => { counts[r.status]++; });
  // Follow-ups the doctor asked for on this day that the assistant has not booked yet.
  const { results: requested } = await env.DB.prepare(
    `SELECT p.id, p.full_name, p.file_no, p.phone, MAX(v.visit_date) AS requested_at_visit
       FROM visits v JOIN patients p ON p.id = v.patient_id
      WHERE v.next_visit = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = v.patient_id AND a.date = v.next_visit)
      GROUP BY p.id ORDER BY p.file_no`,
  ).bind(day).all();
  return { date: day, counts, appointments: results.map(r => ({ ...present(r), carried_over: r.date !== day })), requested };
}

// GET /api/patients/:id/appointments?from=YYYY-MM-DD — this patient's appointments from a date on
export async function patientAppointments(request, env, { params }) {
  await getPatientOr404(env, params.id);
  const from = date({ d: new URL(request.url).searchParams.get('from') || today() }, 'd');
  const { results } = await env.DB.prepare(
    `SELECT a.*, p.full_name, p.file_no, p.phone FROM appointments a JOIN patients p ON p.id = a.patient_id
      WHERE a.patient_id = ? AND a.date >= ? AND a.status != 'cancelled' ORDER BY a.date LIMIT 20`,
  ).bind(params.id, from).all();
  return { appointments: results.map(present) };
}

async function getOr404(env, id) {
  const r = await env.DB.prepare(
    `SELECT a.*, p.full_name, p.file_no, p.phone FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?`,
  ).bind(id).first();
  if (!r) throw new HttpError(404, 'not_found', 'Appointment not found');
  return r;
}

function stampStatus(row, status, now) {
  row.status = status;
  if (status === 'arrived') { row.arrived_at = row.arrived_at || now; row.done_at = null; }
  if (status === 'done') { row.arrived_at = row.arrived_at || now; row.done_at = row.done_at || now; }
  if (status === 'scheduled') { row.arrived_at = null; row.done_at = null; }
}

// POST /api/appointments {patient_id, date?, status?, note?} — add to a day's list (or update if already there)
export async function createAppointment(request, env, { user }) {
  requireRole(user, 'reception'); // only the assistant books appointments
  const body = await readJson(request);
  const patientId = str(body, 'patient_id', { required: true, max: 64 });
  await getPatientOr404(env, patientId);
  const day = date(body, 'date') || today();
  const status = oneOf(body, 'status', ['scheduled', 'arrived', 'done'], { fallback: 'arrived' });
  const now = nowIso();
  const existing = await env.DB.prepare('SELECT * FROM appointments WHERE patient_id = ? AND date = ?').bind(patientId, day).first();
  const row = existing ? { ...existing } : {
    id: uuid(), patient_id: patientId, date: day, source: day === today() ? 'walk_in' : 'manual',
    from_visit_id: null, visit_id: null, arrived_at: null, done_at: null, created_by: user.id, created_at: now,
  };
  stampStatus(row, status, now);
  if (has(body, 'note')) row.note = str(body, 'note', { max: 300 });
  row.updated_at = now;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO appointments (id, patient_id, date, status, source, from_visit_id, visit_id, note, arrived_at, done_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(patient_id, date) DO UPDATE SET status = excluded.status, note = excluded.note,
         arrived_at = excluded.arrived_at, done_at = excluded.done_at, updated_at = excluded.updated_at`,
    ).bind(row.id, row.patient_id, row.date, row.status, row.source, row.from_visit_id, row.visit_id, row.note ?? null,
      row.arrived_at, row.done_at, row.created_by, row.created_at, row.updated_at),
    auditStmt(env, user, existing ? 'update' : 'create', 'appointment', row.id, existing, row),
  ]);
  return { appointment: present(await getOr404(env, row.id)) };
}

// PATCH /api/appointments/:id {status?, note?, date?}
export async function updateAppointment(request, env, { user, params }) {
  const before = await getOr404(env, params.id);
  const body = await readJson(request);
  if (isDoctor(user)) {
    // The doctor only closes a patient (done) or puts them back to waiting; booking changes belong to the assistant.
    const onlyStatus = Object.keys(body).every(k => k === 'status');
    if (!onlyStatus || !['done', 'arrived'].includes(body.status)) {
      throw new HttpError(403, 'assistant_only', 'Booking changes are made by the assistant');
    }
  }
  const now = nowIso();
  const after = { ...before };
  if (has(body, 'status')) stampStatus(after, oneOf(body, 'status', STATUSES), now);
  if (has(body, 'note')) after.note = str(body, 'note', { max: 300 });
  if (has(body, 'date')) {
    after.date = date(body, 'date', { required: true });
    if (after.date !== before.date) {
      const clash = await env.DB.prepare('SELECT 1 FROM appointments WHERE patient_id = ? AND date = ? AND id != ?')
        .bind(before.patient_id, after.date, before.id).first();
      if (clash) throw new HttpError(409, 'appointment_exists', 'This patient already has an appointment on that day');
    }
  }
  after.updated_at = now;
  await env.DB.batch([
    env.DB.prepare('UPDATE appointments SET status = ?, note = ?, date = ?, arrived_at = ?, done_at = ?, updated_at = ? WHERE id = ?')
      .bind(after.status, after.note, after.date, after.arrived_at, after.done_at, after.updated_at, after.id),
    auditStmt(env, user, 'update', 'appointment', after.id, before, after),
  ]);
  return { appointment: present(after) };
}
