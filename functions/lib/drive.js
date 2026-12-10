let cachedToken = null;
let cachedUntil = 0;
export async function accessToken(env) {
  if (cachedToken && Date.now() < cachedUntil - 60_000) return cachedToken;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) throw new Error('Drive credentials are not configured');
  const body = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token' });
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error('Google token refresh failed');
  cachedToken = result.access_token; cachedUntil = Date.now() + (result.expires_in || 3600) * 1000;
  return cachedToken;
}
export async function driveFetch(path, token, init = {}) {
  return fetch(`https://www.googleapis.com/drive/v3${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
}
export async function driveJson(path, token, init) {
  const response = await driveFetch(path, token, init);
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(value.error?.message || `Drive API ${response.status}`), { status: response.status });
  return value;
}
