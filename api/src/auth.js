// Passwords (PBKDF2-SHA256), sessions (random bearer tokens, stored hashed) and roles.

import { HttpError, nowIso } from './util.js';

const ITERATIONS = 100000; // Workers' PBKDF2 maximum
const SESSION_DAYS = 14;

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

function equal(a, b) {
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  if (x.length !== y.length) return false;
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export function checkPasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'weak_password', 'Password must be at least 8 characters');
  if (pw.length > 200) throw new HttpError(400, 'weak_password', 'Password is too long');
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, iter, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2') return false;
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  return equal(got, unb64(hash));
}

async function sha256(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export async function createSession(env, userId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now.toISOString(), expires.toISOString()).run();
  return { token, expires_at: expires.toISOString() };
}

export async function deleteSession(env, token) {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
}

export function bearer(request) {
  const h = request.headers.get('Authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/** Returns the logged-in user or throws 401. */
export async function authenticate(request, env) {
  const token = bearer(request);
  if (!token) throw new HttpError(401, 'not_logged_in', 'Please log in');
  const row = await env.DB.prepare(
    `SELECT u.id, u.username, u.name, u.role, u.active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  ).bind(await sha256(token)).first();
  if (!row || !row.active || row.expires_at < nowIso()) {
    throw new HttpError(401, 'session_expired', 'Your session has expired — please log in again');
  }
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}

export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new HttpError(403, 'forbidden', 'You do not have permission for this action');
}

export const isDoctor = user => user.role === 'doctor';
