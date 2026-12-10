import { accessToken, driveFetch, driveJson } from '../../lib/drive.js';
import { md5 } from '../../lib/md5.js';
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const FIELDS = 'id,name,mimeType,parents,md5Checksum,version,headRevisionId,modifiedTime,lastModifyingUser(displayName,emailAddress)';
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.pathname === '/api/drive/csrf' && request.method === 'GET') {
    const token = crypto.randomUUID() + crypto.randomUUID();
    return new Response(JSON.stringify({ token }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': `md_csrf=${token}; Path=/api; Secure; SameSite=Strict`, 'Cache-Control': 'no-store' } });
  }
  try {
    const token = await accessToken(env);
    if (request.method === 'GET' && url.pathname === '/api/drive/files') return await listFiles(url, token);
    if (request.method === 'GET' && url.pathname.startsWith('/api/drive/files/')) return await readFile(url, token);
    if (request.method === 'POST' && url.pathname === '/api/drive/files') return await createFile(request, token);
    if (request.method === 'PUT' && url.pathname.startsWith('/api/drive/files/')) return await saveFile(request, url, token);
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    if (error.status === 409) return json(error.payload, 409);
    if (error.status === 401) return json({ error: 'Drive authorization expired' }, 401);
    return json({ error: error.message || 'Drive request failed' }, 502);
  }
}
async function listFiles(url, token) {
  const parent = url.searchParams.get('parent');
  const filters = ["trashed = false"];
  if (parent) filters.push(`'${parent.replace(/[^A-Za-z0-9_-]/g, '')}' in parents`);
  else filters.push("'root' in parents");
  const params = new URLSearchParams({ q: filters.join(' and '), pageSize: '100', orderBy: 'folder,name', fields: `files(${FIELDS}),nextPageToken` });
  return json(await driveJson(`/files?${params}`, token));
}
async function readFile(url, token) {
  const id = decodeURIComponent(url.pathname.split('/').at(-1));
  const metadata = await driveJson(`/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FIELDS)}`, token);
  const response = await driveFetch(`/files/${encodeURIComponent(id)}?alt=media`, token);
  if (!response.ok) throw Object.assign(new Error('Unable to read Drive file'), { status: response.status });
  const content = await response.arrayBuffer();
  if (url.searchParams.get('raw') === '1') return new Response(content, { headers: { 'Content-Type': metadata.mimeType || 'application/octet-stream', 'Cache-Control': 'private, no-store' } });
  return json({ file: metadata, content: new TextDecoder('utf-8', { fatal: true }).decode(content) });
}
async function createFile(request, token) {
  const { name, content, parentId } = await request.json();
  const boundary = `mde_${crypto.randomUUID()}`;
  const metadata = { name: String(name || 'Untitled.md'), mimeType: 'text/markdown', ...(parentId ? { parents: [parentId] } : {}) };
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${String(content || '')}\r\n--${boundary}--`;
  const created = await driveJson('/files?uploadType=multipart&fields=' + encodeURIComponent(FIELDS), token, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart });
  return json(created, 201);
}
async function saveFile(request, url, token) {
  const id = decodeURIComponent(url.pathname.split('/').at(-1));
  const { content, baseMd5, force = false } = await request.json();
  const before = await driveJson(`/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FIELDS)}`, token);
  if (!force && baseMd5 && before.md5Checksum !== baseMd5) throw Object.assign(new Error('Conflict'), { status: 409, payload: { error: 'conflict', file: before } });
  const body = new TextEncoder().encode(String(content ?? ''));
  if (body.byteLength > 10 * 1024 * 1024) return json({ error: 'Document exceeds 10 MB' }, 413);
  const expectedMd5 = md5(body);
  const written = await driveJson(`/files/${encodeURIComponent(id)}?uploadType=media&fields=${encodeURIComponent(FIELDS)}`, token, { method: 'PATCH', headers: { 'Content-Type': 'text/markdown; charset=UTF-8' }, body });
  if (written.md5Checksum !== expectedMd5) throw Object.assign(new Error('Written content checksum mismatch'), { status: 502 });
  const after = await driveJson(`/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FIELDS)}`, token);
  if (after.md5Checksum !== expectedMd5) throw Object.assign(new Error('A concurrent edit landed during this save'), { status: 409, payload: { error: 'concurrent-write-after-save', file: after, previousRevision: before.headRevisionId } });
  return json({ file: after, concurrentChangeDetected: false, previousRevision: before.headRevisionId });
}
