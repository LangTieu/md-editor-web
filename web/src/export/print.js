export function printHtml(html, { timeoutMs = 10_000, cleanupMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true; frame.title = 'Print document'; frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    let cleaned = false;
    const cleanup = () => { if (cleaned) return; cleaned = true; clearTimeout(cleanupTimer); frame.removeEventListener('afterprint', cleanup); frame.remove(); };
    const cleanupTimer = setTimeout(cleanup, cleanupMs);
    frame.addEventListener('load', async () => {
      try {
        const doc = frame.contentDocument;
        const readiness = Promise.all([doc.fonts?.ready, ...[...doc.images].map(img => img.decode().catch(() => {}))]);
        await Promise.race([readiness, new Promise((_, rejectReady) => setTimeout(() => rejectReady(new Error('Print assets timed out')), timeoutMs))]);
        frame.contentWindow.addEventListener('afterprint', cleanup, { once: true });
        frame.contentWindow.print(); resolve(true);
      } catch (error) { cleanup(); reject(error); }
    }, { once: true });
    frame.srcdoc = html; document.body.append(frame);
  });
}
