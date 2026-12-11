function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
  });
}
function dataUrlToBlob(value) {
  const match = value.match(/^data:([^;,]*)(;base64)?,(.*)$/s);
  if (!match) return null;
  const type = match[1] || 'application/octet-stream';
  if (match[2]) { const binary = atob(match[3]); const bytes = Uint8Array.from(binary, c => c.charCodeAt(0)); return new Blob([bytes], { type }); }
  return new Blob([decodeURIComponent(match[3])], { type });
}
async function shrinkImage(blob) {
  if (blob.type === 'image/svg+xml') return blob;
  if (!globalThis.createImageBitmap) return blob;
  const image = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  if (scale === 1 && blob.size <= 1024 * 1024) { image.close?.(); return blob; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, canvas.width, canvas.height); image.close?.();
  const preserveAlpha = blob.type === 'image/png';
  const outputType = preserveAlpha ? 'image/png' : 'image/jpeg';
  return new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Image conversion failed')), outputType, 0.85));
}
export async function embedDocumentImages(article, resolveImage) {
  for (const image of article.querySelectorAll('img')) {
    let blob = null;
    const relativePath = image.dataset.mdSrc;
    if (relativePath) {
      try { blob = await resolveImage(relativePath); } catch (_) { /* preserve the Markdown URL as a fallback */ }
    } else {
      const src = image.getAttribute('src') || '';
      if (src.startsWith('data:')) blob = dataUrlToBlob(src);
    }
    if (!blob) {
      const src = image.getAttribute('src') || '';
      if (relativePath || /^(?:blob:|file:)/i.test(src)) { image.removeAttribute('src'); image.classList.add('image-unavailable'); image.alt = image.alt || 'Image unavailable'; }
      continue;
    }
    try { image.src = await blobToDataUrl(await shrinkImage(blob)); }
    catch (_) { image.removeAttribute('src'); image.alt = image.alt || 'Image unavailable'; }
    image.removeAttribute('data-md-src');
    image.setAttribute('referrerpolicy', 'no-referrer');
  }
}
export async function buildExportHtml({ content, locale, renderMarkdown, resolveImage, styles }) {
  const parsed = new DOMParser().parseFromString(`<article>${renderMarkdown(content, 'html')}</article>`, 'text/html');
  const article = parsed.querySelector('article');
  await embedDocumentImages(article, resolveImage);
  // These offsets belong to the live editor's scroll synchronization and are
  // not part of the exported document markup.
  for (const element of article.querySelectorAll('[data-line]')) element.removeAttribute('data-line');
  const title = article.querySelector('h1')?.textContent?.trim() || (locale === 'vi' ? 'Tài liệu' : 'Document');
  return `<!DOCTYPE html><html lang="${locale}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'"><title>${escapeHtml(title)}</title><style>${styles.math}\n${styles.preview}\n${styles.highlight}\n@page{size:A4;margin:15mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;background:#fff}</style></head><body><article class="markdown-body">${article.innerHTML}</article></body></html>`;
}
function escapeHtml(value) { return value.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]); }
