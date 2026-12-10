import { AuthError, ConflictError, NotSupportedError, encodeDocument } from './provider.js';

export class DriveProvider {
  id = 'drive';
  capabilities = { overwrite: true, relativeImages: true, needsAuth: true };
  constructor({ chooseFile = files => files[0] || null, chooseFolder = folders => folders[0] || null } = {}) {
    this.chooseFile = chooseFile; this.chooseFolder = chooseFolder; this.csrfToken = null;
  }
  async request(path, init = {}) {
    if (init.method && init.method !== 'GET') await this.ensureCsrf();
    const headers = new Headers(init.headers || {});
    if (this.csrfToken && init.method && init.method !== 'GET') headers.set('X-CSRF-Token', this.csrfToken);
    const response = await fetch(`/api/drive${path}`, { ...init, headers, credentials: 'same-origin' });
    if (response.status === 401) throw new AuthError('Cloudflare Access or Drive authorization expired');
    if (response.status === 409) { const detail = await response.json(); throw new ConflictError(detail.error || 'Drive file changed elsewhere', detail); }
    if (response.status === 404) throw new NotSupportedError('Drive file is unavailable');
    if (!response.ok) { const detail = await response.json().catch(() => ({})); throw new Error(detail.error || `Drive request failed (${response.status})`); }
    return response;
  }
  async ensureCsrf() {
    if (this.csrfToken) return;
    const response = await this.request('/csrf');
    this.csrfToken = (await response.json()).token;
  }
  async list(parentId = null) {
    const query = parentId ? `?parent=${encodeURIComponent(parentId)}` : '';
    const data = await (await this.request(`/files${query}`)).json();
    return data.files || [];
  }
  async open() {
    const items = await this.list();
    const item = await this.chooseFile(items);
    if (!item) return null;
    return this.openHandle(item);
  }
  async openHandle(file) {
    const result = await (await this.request(`/files/${encodeURIComponent(file.id)}`)).json();
    return { handle: { key: `drive:${result.file.id}`, name: result.file.name, providerId: this.id, base: { md5: result.file.md5Checksum || '', version: result.file.version, headRevisionId: result.file.headRevisionId }, ref: { id: result.file.id, parentId: result.file.parents?.[0] || null } }, content: result.content };
  }
  async save(handle, content, { force = false } = {}) {
    const id = handle.ref?.id;
    if (!id) throw new NotSupportedError('Drive document has no file id');
    const bytes = encodeDocument(content);
    const response = await this.request(`/files/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: new TextDecoder().decode(bytes), baseMd5: handle.base?.md5 || '', force }) });
    const result = await response.json();
    handle.base = { md5: result.file.md5Checksum || '', version: result.file.version, headRevisionId: result.file.headRevisionId };
    if (result.concurrentChangeDetected) throw new ConflictError('A concurrent edit was written during this save', result);
    return handle;
  }
  async saveAs(content, suggestedName = 'Untitled.md', parentId = null) {
    const folder = parentId ? null : await this.chooseFolder((await this.list()).filter(item => item.mimeType === 'application/vnd.google-apps.folder'));
    const parent = parentId || folder?.id || null;
    const result = await (await this.request('/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: suggestedName, content: new TextDecoder().decode(encodeDocument(content)), parentId: parent }) })).json();
    return { key: `drive:${result.id}`, name: result.name, providerId: this.id, base: { md5: result.md5Checksum || '', version: result.version, headRevisionId: result.headRevisionId }, ref: { id: result.id, parentId: result.parents?.[0] || null } };
  }
  async resolveImage(handle, relativePath) {
    const path = relativePath.replace(/\\/g, '/').split('/');
    if (path.length < 2 || path.some(p => !p || p === '.' || p === '..')) return null;
    const doc = handle?.ref;
    if (!doc?.id) return null;
    const parent = doc.parentId ? await this.list(doc.parentId) : await this.list();
    const folderName = `${handle.name.replace(/\.(md|markdown|txt)$/i, '')}.assets`;
    const folder = parent.find(item => item.mimeType === 'application/vnd.google-apps.folder' && item.name === folderName);
    if (!folder) return null;
    const assetPath = path[0] === folderName ? path.slice(1) : path;
    if (!assetPath.length) return null;
    let children = await this.list(folder.id);
    for (const name of assetPath.slice(0, -1)) {
      const child = children.find(item => item.mimeType === 'application/vnd.google-apps.folder' && item.name === name);
      if (!child) return null;
      children = await this.list(child.id);
    }
    const file = children.find(item => item.name === assetPath.at(-1) && item.mimeType !== 'application/vnd.google-apps.folder');
    if (!file) return null;
    return await (await this.request(`/files/${encodeURIComponent(file.id)}?raw=1`)).blob();
  }
}
