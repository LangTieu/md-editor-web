import { decodeDocument, openUtf8File, encodeDocument } from './provider.js';
export class DownloadProvider {
  id = 'download';
  capabilities = { overwrite: false, relativeImages: false, needsAuth: false };
  async open() {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.md,.markdown,.txt,text/markdown,text/plain';
    const file = await new Promise(resolve => { input.onchange = () => resolve(input.files?.[0] || null); input.click(); });
    if (!file) return null;
    return { handle: { key: crypto.randomUUID(), name: file.name, providerId: this.id, ref: null }, content: await openUtf8File(file) };
  }
  async save(handle, content) { throw new DOMException('This browser can only download a new copy', 'NotSupportedError'); }
  async saveAs(content, suggestedName = 'Untitled.md') {
    const blob = new Blob([encodeDocument(content)], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = suggestedName; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { key: crypto.randomUUID(), name: suggestedName, providerId: this.id, ref: null };
  }
  async resolveImage() { return null; }
}
