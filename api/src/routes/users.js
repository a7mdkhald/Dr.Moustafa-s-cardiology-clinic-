// Login, logout, first-time setup, and staff accounts.

import { HttpError, nowIso, readJson, str, oneOf, uuid, has } from '../util.js';
import {
  hashPassword, verifyPassword, createSession, deleteSession, bearer,
  checkPasswordStrength, requireRole,
} from '../auth.js';
import { auditStmt } from '../audit.js';

const MAX_FAILURES = 8;
const FAILURE_WINDOW_MIN = 15;

const publicUser = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: !!u.active, created_at: u.created_at });

/** GET /api/setup — tells the app whether the first doctor account still has to be created. */
export async function setupStatus(request, env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  return { needs_setup: row.n === 0 };
}

/** POST /api/setup — create the first doctor. Only works while there are no users, and needs SETUP_TOKEN. */
export async function setup(request, env) {
  if (!env.SETUP_TOKEN) throw new HttpError(503, 'setup_disabled', 'SETUP_TOKEN is not configured on the server');
  if (request.headers.get('X-Setup-Token') !== env.SETUP_TOKEN) throw new HttpError(403, 'bad_setup_token', 'Wrong setup token');
  const body = await readJson(request);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (count.n > 0) throw new HttpError(409, 'already_setup', 'The system already has users');
  const user = await insertUser(env, null, { ...body, role: 'doctor' });
  const session = await createSession(env, user.id);
  return { user: publicUser(user), ...session };
}

export async function login(request, env) {
  const body = await readJson(request);
  const username = str(body, 'username', { required: true, max: 64 });
  const password = typeof body.password === 'string' ? body.password : '';
  const since = new Date(Date.now() - FAILURE_WINDOW_MIN * 60000).toISOString();
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE username = ? AND at > ?').bind(username, since).first();
  if (fails.n >= MAX_FAILURES) throw new HttpError(429, 'too_many_attempts', `Too many failed logins. Try again in ${FAILURE_WINDOW_MIN} minutes.`);

  const user = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
  const ok = user && user.active && await verifyPassword(password, user.password_hash);
  if (!ok) {
    await env.DB.prepare('INSERT INTO login_failures (username, at) VALUES (?, ?)').bind(username, nowIso()).run();
    throw new HttpError(401, 'bad_credentials', 'Wrong username or password');
  }
  const session = await createSession(env, user.id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_failures WHERE username = ?').bind(username),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()),
    auditStmt(env, user, 'login', 'user', user.id),
  ]);
  return { user: publicUser(user), ...session };
}

export async function logout(request, env) {
  const token = bearer(request);
  if (token) await deleteSession(env, token);
  return { ok: true };
}

export async function me(request, env, { user }) {
  return { user };
}

export async function changeOwnPassword(request, env, { user }) {
  const body = await readJson(request);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!await verifyPassword(String(body.current_password || ''), row.password_hash)) {
    throw new HttpError(400, 'bad_current_password', 'Current password is wrong');
  }
  checkPasswordStrength(body.new_password);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(body.new_password), nowIso(), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, ''),
    auditStmt(env, user, 'password_change', 'user', user.id),
  ]);
  const session = await createSession(env, user.id); // old sessions are gone; hand back a fresh one
  return { ok: true, ...session };
}

// ---------- staff management (doctor only) ----------

async function insertUser(env, actor, body) {
  const username = str(body, 'username', { required: true, max: 64 });
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) throw new HttpError(400, 'invalid_field', 'username: use 3–64 letters, digits, dot, dash or underscore');
  const name = str(body, 'name', { required: true, max: 120 });
  const role = oneOf(body, 'role', ['doctor', 'reception'], { fallback: 'reception' });
  checkPasswordStrength(body.password);
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first();
  if (exists) throw new HttpError(409, 'username_taken', 'That username is already used');
  const now = nowIso();
  const user = { id: uuid(), username, name, role, password_hash: await hashPassword(body.password), active: 1, created_at: now, updated_at: now };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, username, name, role, password_hash, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, user.username, user.name, user.role, user.password_hash, 1, now, now),
    auditStmt(env, actor || user, 'create', 'user', user.id, null, user),
  ]);
  return user;
}

export async function listUsers(request, env, { user }) {
  requireRole(user, 'doctor');
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY created_at').all();
  return { users: results.map(publicUser) };
}

export async function createUser(request, env, { user }) {
  requireRole(user, 'doctor');
  const created = await insertUser(env, user, await readJson(request));
  return { user: publicUser(created) };
}

export async function updateUser(request, env, { user, params }) {
  requireRole(user, 'doctor');
  const body = await readJson(request);
  const before = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(params.id).first();
  if (!before) throw new HttpError(404, 'not_found', 'User not found');
  const after = { ...before };
  if (has(body, 'name')) after.name = str(body, 'name', { required: true, max: 120 });
  if (has(body, 'role')) after.role = oneOf(body, 'role', ['doctor', 'reception']);
  if (has(body, 'active')) after.active = body.active ? 1 : 0;
  if (has(body, 'password')) {
    // Passwords are personal: each user changes their own via /api/auth/password.
    throw new HttpError(403, 'password_self_only', 'Only the account owner can change this password');
  }
  if (params.id === user.id && (after.role !== 'doctor' || !after.active)) {
    throw new HttpError(400, 'cannot_lock_self', 'You cannot remove your own doctor access');
  }
  after.updated_at = nowIso();
  const stmts = [
    env.DB.prepare('UPDATE users SET name = ?, role = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?')
      .bind(after.name, after.role, after.active, after.password_hash, after.updated_at, params.id),
    auditStmt(env, user, 'update', 'user', params.id, before, after),
  ];
  if (!after.active) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id));
  await env.DB.batch(stmts);
  return { user: publicUser(after) };
}
