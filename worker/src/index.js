// Rx Reader API proxy (Cloudflare Worker).
// Holds the Gemini API key as a Worker secret so the public website never sees it.
// Only two Gemini endpoints are exposed: list models, and generateContent.

const GOOGLE = 'https://generativelanguage.googleapis.com';
const ALLOWED_PATH = /^\/v1beta\/(models|models\/[A-Za-z0-9.\-_]+:generateContent)$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const originOk = !origin || !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': originOk && origin ? origin : allowed[0] || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Password',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const error = (status, message) =>
      new Response(JSON.stringify({ error: { code: status, message } }), {
        status,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!originOk) return error(403, `Origin ${origin} is not allowed`);

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, keyConfigured: !!env.GEMINI_API_KEY, passwordRequired: !!env.APP_PASSWORD }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (!ALLOWED_PATH.test(url.pathname)) return error(404, 'Not found');
    if (request.method !== 'GET' && request.method !== 'POST') return error(405, 'Method not allowed');
    if (env.APP_PASSWORD && request.headers.get('X-App-Password') !== env.APP_PASSWORD) {
      return error(401, 'Wrong or missing clinic password');
    }
    if (!env.GEMINI_API_KEY) return error(500, 'GEMINI_API_KEY is not configured on the proxy');

    const upstream = new URL((env.UPSTREAM || GOOGLE) + url.pathname);
    for (const k of ['pageSize', 'pageToken']) {
      if (url.searchParams.has(k)) upstream.searchParams.set(k, url.searchParams.get(k));
    }
    const resp = await fetch(upstream, {
      method: request.method,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: request.method === 'POST' ? request.body : undefined,
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', resp.headers.get('Content-Type') || 'application/json');
    return new Response(resp.body, { status: resp.status, headers });
  },
};
