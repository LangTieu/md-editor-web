import { verifyAccessJwt } from './lib/access.js';

function cookieValue(header, name) {
  return (header || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1) || '';
}
export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return next();
  const identity = await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), env);
  if (!identity || !isAllowed(identity.email, env.ALLOWED_EMAILS)) return new Response('Unauthorized', { status: 401 });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const origin = request.headers.get('Origin');
    if (!origin || origin !== url.origin) return new Response('Invalid origin', { status: 403 });
    const cookie = cookieValue(request.headers.get('Cookie'), 'md_csrf');
    const header = request.headers.get('X-CSRF-Token') || '';
    if (!cookie || !header || !constantTimeEqual(cookie, header)) return new Response('CSRF check failed', { status: 403 });
  }
  const response = await next();
  const secured = new Response(response.body, response);
  secured.headers.set('Cache-Control', 'no-store');
  secured.headers.set('X-Content-Type-Options', 'nosniff');
  return secured;
}
function isAllowed(email, configured = '') {
  const allowed = configured.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  return !!email && allowed.includes(email.toLowerCase());
}
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
