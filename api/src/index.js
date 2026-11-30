// Clinic API — Cloudflare Worker backed by D1 (records) and R2 (files).

import { HttpError } from './util.js';
import { authenticate } from './auth.js';
import * as users from './routes/users.js';
import * as patients from './routes/patients.js';
import * as visits from './routes/visits.js';
import * as files from './routes/files.js';
import * as appts from './routes/appointments.js';

// [method, path pattern, handler, { public: true } for routes that need no login]
const ROUTES = [
  ['GET', '/api/health', async (req, env) => ({ ok: true, db: !!env.DB, files: !!env.FILES }), { public: true }],
  ['GET', '/api/setup', users.setupStatus, { public: true }],
  ['POST', '/api/setup', users.setup, { public: true }],
  ['POST', '/api/auth/login', users.login, { public: true }],
  ['POST', '/api/auth/logout', users.logout, { public: true }],
  ['GET', '/api/auth/me', users.me],
  ['POST', '/api/auth/password', users.changeOwnPassword],

  ['GET', '/api/users', users.listUsers],
  ['POST', '/api/users', users.createUser],
  ['PATCH', '/api/users/:id', users.updateUser],

  ['GET', '/api/patients', patients.searchPatients],
  ['POST', '/api/patients', patients.createPatient],
  ['GET', '/api/patients/:id', patients.getPatient],
  ['PATCH', '/api/patients/:id', patients.updatePatient],
  ['DELETE', '/api/patients/:id', patients.deletePatient],
  ['POST', '/api/patients/:id/problems', patients.addProblem],
  ['PATCH', '/api/problems/:id', patients.updateProblem],

  ['GET', '/api/visits', visits.visitsByDay],
  ['GET', '/api/patients/:id/visits', visits.listVisits],
  ['POST', '/api/patients/:id/visits', visits.createVisit],
  ['GET', '/api/patients/:id/last-prescription', visits.lastPrescription],
  ['GET', '/api/visits/:id', visits.getVisit],
  ['PATCH', '/api/visits/:id', visits.updateVisit],
  ['DELETE', '/api/visits/:id', visits.deleteVisit],
  ['GET', '/api/patients/:id/investigations', visits.listInvestigations],
  ['POST', '/api/patients/:id/investigations', visits.addInvestigation],
  ['PATCH', '/api/investigations/:id', visits.updateInvestigation],
  ['DELETE', '/api/investigations/:id', visits.deleteInvestigation],

  ['GET', '/api/appointments', appts.listAppointments],
  ['POST', '/api/appointments', appts.createAppointment],
  ['PATCH', '/api/appointments/:id', appts.updateAppointment],
  ['GET', '/api/patients/:id/appointments', appts.patientAppointments],

  ['GET', '/api/drugs', files.searchDrugs],
  ['POST', '/api/drugs', files.createDrug],

  ['GET', '/api/patients/:id/attachments', files.listAttachments],
  ['POST', '/api/patients/:id/attachments', files.uploadAttachment],
  ['GET', '/api/attachments/:id/file', files.downloadAttachment],
  ['PATCH', '/api/attachments/:id', files.updateAttachment],
  ['DELETE', '/api/attachments/:id', files.deleteAttachment],

  ['GET', '/api/stats', files.stats],
  ['GET', '/api/audit', files.auditTrail],
].map(([method, path, handler, opts = {}]) => ({
  method,
  handler,
  opts,
  keys: [...path.matchAll(/:(\w+)/g)].map(m => m[1]),
  re: new RegExp(`^${path.replace(/:(\w+)/g, '([^/]+)')}$`),
}));

function match(method, pathname) {
  let pathFound = false;
  for (const r of ROUTES) {
    const m = pathname.match(r.re);
    if (!m) continue;
    pathFound = true;
    if (r.method !== method) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    return { route: r, params };
  }
  if (pathFound) throw new HttpError(405, 'method_not_allowed', 'Method not allowed');
  throw new HttpError(404, 'not_found', 'Unknown endpoint');
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = !origin || allowed.includes(origin);
  return {
    ok,
    headers: {
      'Access-Control-Allow-Origin': ok && origin ? origin : (allowed[0] || ''),
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Setup-Token, X-Filename',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors.headers });
    try {
      if (!cors.ok) throw new HttpError(403, 'origin_not_allowed', 'This website is not allowed to use the clinic API');
      const url = new URL(request.url);
      const { route, params } = match(request.method, url.pathname);
      const user = route.opts.public ? null : await authenticate(request, env);
      const result = await route.handler(request, env, { user, params });
      if (result instanceof Response) {
        for (const [k, v] of Object.entries(cors.headers)) result.headers.set(k, v);
        return result;
      }
      return json(result, request.method === 'POST' && !url.pathname.startsWith('/api/auth') ? 201 : 200, cors.headers);
    } catch (e) {
      if (e instanceof HttpError) {
        return json({ error: { code: e.code, message: e.message, ...(e.details || {}) } }, e.status, cors.headers);
      }
      console.error(e && e.stack || e);
      return json({ error: { code: 'server_error', message: 'Something went wrong on the server' } }, 500, cors.headers);
    }
  },
};
