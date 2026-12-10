export class ConflictError extends Error { constructor(message = 'Document changed elsewhere', details = null) { super(message); this.name = 'ConflictError'; this.details = details; } }
export class AuthError extends Error { constructor(message = 'Authentication required') { super(message); this.name = 'AuthError'; } }
export class NotSupportedError extends Error { constructor(message = 'Operation is not supported') { super(message); this.name = 'NotSupportedError'; } }
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export function decodeDocument(buffer) {
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) throw new RangeError('Document exceeds 10 MB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
export function encodeDocument(content) {
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new RangeError('Document exceeds 10 MB');
  return bytes;
}
export function openUtf8File(file) { return file.arrayBuffer().then(decodeDocument); }
