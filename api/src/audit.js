import { nowIso } from './util.js';

const SECRET_FIELDS = new Set(['password_hash']);

function clean(obj) {
  if (!obj) return null;
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (!SECRET_FIELDS.has(k)) out[k] = v;
  return JSON.stringify(out);
}

/** Prepared statement that records one change; add it to the same batch as the change itself. */
export function auditStmt(env, user, action, entity, entityId, before = null, after = null) {
  return env.DB.prepare(
    'INSERT INTO audit_log (at, user_id, action, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(nowIso(), user ? user.id : null, action, entity, entityId ?? null, clean(before), clean(after));
}
