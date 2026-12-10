import { decodeDocument, encodeDocument } from './provider.js';
const DB_NAME = 'md-editor';
function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('handles');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function persist(key, handle) {
  const db = await openDb();
  await new Promise((resolve, reject) => { const tx = db.transaction('handles', 'readwrite'); tx.objectStore('handles').put(handle, key); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
}
async function permission(handle, write = false) {
  const descriptor = { mode: write ? 'readwrite' : 'read' };
  if (await handle.queryPermission(descriptor) === 'granted') return true;
  return await handle.requestPermission(descriptor) === 'granted';
}
export class FileSystemProvider {
  id = 'fsa';
  capabilities = { overwrite: true, relativeImages: true, needsAuth: false };
  async open() {
    if (!window.showOpenFilePicker) return null;
    const [handle] = await window.showOpenFilePicker({ types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown', '.txt'] } }] });
    if (!handle) return null;
    const key = crypto.randomUUID(); await persist(key, handle);
    const file = await handle.getFile();
    return { handle: { key, name: file.name, providerId: this.id, ref: { file: handle } }, content: decodeDocument(await file.arrayBuffer()) };
  }
  async openFolder() {
    if (!window.showDirectoryPicker) return null;
    const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
    const key = crypto.randomUUID(); await persist(key, directory);
    return { handle: { key, name: directory.name, providerId: this.id, ref: { directory } }, content: '' };
  }
  async save(handle, content) {
    const file = handle.ref?.file;
    if (!file) throw new DOMException('No writable file handle', 'NotSupportedError');
    if (!await permission(file, true)) throw new DOMException('Write permission denied', 'NotAllowedError');
    const writable = await file.createWritable(); await writable.write(encodeDocument(content)); await writable.close();
    return handle;
  }
  async saveAs(content, suggestedName = 'Untitled.md') {
    if (!window.showSaveFilePicker) return null;
    const file = await window.showSaveFilePicker({ suggestedName, types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }] });
    if (!file) return null;
    const key = crypto.randomUUID(); await persist(key, file);
    const handle = { key, name: file.name, providerId: this.id, ref: { file } };
    return this.save(handle, content);
  }
  async resolveImage(handle, relativePath) {
    const directory = handle.ref?.directory;
    if (!directory) return null;
    const parts = relativePath.replace(/\\/g, '/').split('/');
    let parent = directory;
    for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part);
    const image = await (await parent.getFileHandle(parts.at(-1))).getFile();
    return image;
  }
}
