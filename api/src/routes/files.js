// Drug catalog, attachments (images/PDFs in R2), and storage stats.

import { HttpError, nowIso, uuid, readJson, str, int, oneOf, has, normalizeSearch } from '../util.js';
import { requireRole } from '../auth.js';
import { auditStmt } from '../audit.js';
import { getPatientOr404 } from './patients.js';

// ---------- drugs ----------

export async function searchDrugs(request, env) {
  const q = (new URL(request.url).searchParams.get('q') || '').trim();
  const limit = 20;
  if (!q) {
    const { results } = await env.DB.prepare('SELECT * FROM drugs ORDER BY brand_name LIMIT 500').all();
    return { drugs: results };
  }
  const like = `%${normalizeSearch(q)}%`;
  const { results } = await env.DB.prepare(
    `SELECT * FROM drugs WHERE lower(brand_name) LIKE ? OR lower(generic_name) LIKE ?
      ORDER BY (lower(brand_name) LIKE ?) DESC, brand_name LIMIT ?`,
  ).bind(like, like, `${normalizeSearch(q)}%`, limit).all();
  return { drugs: results };
}

export async function createDrug(request, env, { user }) {
  requireRole(user, 'doctor');
  const body = await readJson(request);
  const d = {
    id: uuid(),
    brand_name: str(body, 'brand_name', { required: true, max: 120 }),
    generic_name: str(body, 'generic_name', { max: 160 }),
    strength: str(body, 'strength', { max: 60 }),
    form: str(body, 'form', { max: 60 }),
    created_at: nowIso(),
  };
  const exists = await env.DB.prepare('SELECT * FROM drugs WHERE brand_name = ?').bind(d.brand_name).first();
  if (exists) throw new HttpError(409, 'drug_exists', `${exists.brand_name} is already in the catalog`);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO drugs (id, brand_name, generic_name, strength, form, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(d.id, d.brand_name, d.generic_name, d.strength, d.form, d.created_at),
    auditStmt(env, user, 'create', 'drug', d.id, null, d),
  ]);
  return { drug: d };
}

// ---------- attachments ----------

const MAX_BYTES = 15 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const KINDS = ['old_card', 'report', 'image', 'other'];

const presentAtt = a => ({
  id: a.id, patient_id: a.patient_id, visit_id: a.visit_id, investigation_id: a.investigation_id || null, kind: a.kind, mime: a.mime, size_bytes: a.size_bytes,
  original_name: a.original_name, page: a.page, caption: a.caption, ocr_status: a.ocr_status,
  ocr_json: a.ocr_json ? JSON.parse(a.ocr_json) : null, created_at: a.created_at,
  file_url: `/api/attachments/${a.id}/file`,
});

// POST /api/patients/:id/attachments?kind=old_card&page=1&caption=…&visit_id=…   body = raw file bytes
export async function uploadAttachment(request, env, { user, params }) {
  await getPatientOr404(env, params.id);
  const url = new URL(request.url);
  const q = Object.fromEntries(url.searchParams);
  const mime = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[mime]) throw new HttpError(415, 'unsupported_type', 'Only JPEG, PNG, WebP images or PDF files are accepted');
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BYTES) throw new HttpError(413, 'too_large', 'File is larger than 15 MB');
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new HttpError(400, 'empty_file', 'The file is empty');
  if (bytes.byteLength > MAX_BYTES) throw new HttpError(413, 'too_large', 'File is larger than 15 MB');

  let visitId = str(q, 'visit_id', { max: 64 });
  const investigationId = str(q, 'investigation_id', { max: 64 });
  if (investigationId) {
    const iv = await env.DB.prepare('SELECT patient_id, visit_id FROM investigations WHERE id = ? AND deleted_at IS NULL').bind(investigationId).first();
    if (!iv || iv.patient_id !== params.id) throw new HttpError(400, 'invalid_field', 'investigation_id does not belong to this patient');
    visitId = visitId || iv.visit_id;
  }
  if (visitId) {
    const v = await env.DB.prepare('SELECT patient_id FROM visits WHERE id = ? AND deleted_at IS NULL').bind(visitId).first();
    if (!v || v.patient_id !== params.id) throw new HttpError(400, 'invalid_field', 'visit_id does not belong to this patient');
  }
  const a = {
    id: uuid(), patient_id: params.id, visit_id: visitId, investigation_id: investigationId,
    kind: oneOf(q, 'kind', KINDS, { fallback: investigationId ? 'report' : 'old_card' }),
    mime, size_bytes: bytes.byteLength,
    original_name: str({ n: request.headers.get('X-Filename') ? decodeURIComponent(request.headers.get('X-Filename')) : null }, 'n', { max: 200 }),
    page: int(q, 'page', { min: 1, max: 999 }),
    caption: str(q, 'caption', { max: 300 }),
    created_by: user.id, created_at: nowIso(),
  };
  a.storage_key = `patients/${a.patient_id}/${a.id}.${TYPES[mime]}`;

  await env.FILES.put(a.storage_key, bytes, {
    httpMetadata: { contentType: mime },
    customMetadata: { patient_id: a.patient_id, uploaded_by: user.id },
  });
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO attachments (id, patient_id, visit_id, investigation_id, kind, storage_key, mime, size_bytes, original_name, page, caption, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(a.id, a.patient_id, a.visit_id, a.investigation_id, a.kind, a.storage_key, a.mime, a.size_bytes, a.original_name, a.page, a.caption, a.created_by, a.created_at),
      auditStmt(env, user, 'create', 'attachment', a.id, null, a),
    ]);
  } catch (e) {
    await env.FILES.delete(a.storage_key); // keep R2 and the index in step
    throw e;
  }
  return { attachment: presentAtt(a) };
}

export async function listAttachments(request, env, { params }) {
  await getPatientOr404(env, params.id);
  const { results } = await env.DB.prepare(
    `SELECT * FROM attachments WHERE patient_id = ? AND deleted_at IS NULL ORDER BY kind, COALESCE(page, 0), created_at`,
  ).bind(params.id).all();
  return { attachments: results.map(presentAtt) };
}

async function getAttachmentOr404(env, id) {
  const a = await env.DB.prepare('SELECT * FROM attachments WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!a) throw new HttpError(404, 'not_found', 'File not found');
  return a;
}

// GET /api/attachments/:id/file — streams the bytes (needs the login token like every other call)
export async function downloadAttachment(request, env, { params }) {
  const a = await getAttachmentOr404(env, params.id);
  const obj = await env.FILES.get(a.storage_key);
  if (!obj) throw new HttpError(404, 'file_missing', 'The file is missing from storage');
  return new Response(obj.body, {
    headers: {
      'Content-Type': a.mime,
      'Content-Length': String(a.size_bytes),
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': `inline; filename="${a.id}.${TYPES[a.mime] || 'bin'}"`,
    },
  });
}

// PATCH /api/attachments/:id — caption, page, kind, visit link, OCR result
export async function updateAttachment(request, env, { user, params }) {
  const before = await getAttachmentOr404(env, params.id);
  const body = await readJson(request);
  const after = { ...before };
  if (has(body, 'caption')) after.caption = str(body, 'caption', { max: 300 });
  if (has(body, 'page')) after.page = int(body, 'page', { min: 1, max: 999 });
  if (has(body, 'kind')) after.kind = oneOf(body, 'kind', KINDS);
  if (has(body, 'ocr_status')) after.ocr_status = oneOf(body, 'ocr_status', ['none', 'pending', 'done', 'reviewed']);
  if (has(body, 'ocr_json')) {
    const s = body.ocr_json == null ? null : JSON.stringify(body.ocr_json);
    if (s && s.length > 200000) throw new HttpError(400, 'invalid_field', 'ocr_json is too large');
    after.ocr_json = s;
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE attachments SET caption = ?, page = ?, kind = ?, ocr_status = ?, ocr_json = ? WHERE id = ?')
      .bind(after.caption, after.page, after.kind, after.ocr_status, after.ocr_json, after.id),
    auditStmt(env, user, 'update', 'attachment', after.id, before, after),
  ]);
  return { attachment: presentAtt(after) };
}

// DELETE /api/attachments/:id — soft delete (file kept in R2 so it can be restored)
export async function deleteAttachment(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const before = await getAttachmentOr404(env, params.id);
  await env.DB.batch([
    env.DB.prepare('UPDATE attachments SET deleted_at = ? WHERE id = ?').bind(nowIso(), before.id),
    auditStmt(env, user, 'delete', 'attachment', before.id, before, null),
  ]);
  return { ok: true };
}

// ---------- stats (doctor) ----------

const FREE_DB_BYTES = 500 * 1024 * 1024;
const FREE_FILES_BYTES = 10 * 1024 * 1024 * 1024;

export async function stats(request, env, { user }) {
  requireRole(user, 'doctor');
  const res = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM patients WHERE deleted_at IS NULL) AS patients,
            (SELECT COUNT(*) FROM visits WHERE deleted_at IS NULL) AS visits,
            (SELECT COUNT(*) FROM attachments WHERE deleted_at IS NULL) AS attachments,
            (SELECT COALESCE(SUM(size_bytes), 0) FROM attachments) AS files_bytes`,
  ).run();
  const row = res.results[0];
  const dbBytes = res.meta?.size_after ?? null;
  return {
    counts: { patients: row.patients, visits: row.visits, attachments: row.attachments },
    storage: {
      database_bytes: dbBytes,
      database_free_limit_bytes: FREE_DB_BYTES,
      database_used_pct: dbBytes ? Math.round((dbBytes / FREE_DB_BYTES) * 1000) / 10 : null,
      files_bytes: row.files_bytes,
      files_free_limit_bytes: FREE_FILES_BYTES,
      files_used_pct: Math.round((row.files_bytes / FREE_FILES_BYTES) * 1000) / 10,
    },
  };
}

// GET /api/audit?entity=patient&id=… (doctor) — history of a record
export async function auditTrail(request, env, { user }) {
  requireRole(user, 'doctor');
  const url = new URL(request.url);
  const entity = url.searchParams.get('entity');
  const id = url.searchParams.get('id');
  if (!entity || !id) throw new HttpError(400, 'invalid_field', 'entity and id are required');
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.at, a.action, a.before_json, a.after_json, u.name AS user_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity = ? AND a.entity_id = ? ORDER BY a.id DESC LIMIT 200`,
  ).bind(entity, id).all();
  return {
    history: results.map(r => ({ ...r, before: r.before_json && JSON.parse(r.before_json), after: r.after_json && JSON.parse(r.after_json), before_json: undefined, after_json: undefined })),
  };
}
