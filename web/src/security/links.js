export function installPreviewLinkPolicy(root) {
  root.addEventListener('click', event => {
    const anchor = event.target.closest('a');
    if (!anchor || !root.contains(anchor)) return;
    event.preventDefault();
    event.stopPropagation();
    const href = anchor.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (/^#[A-Za-z][\w:.-]*$/.test(href)) {
      const target = document.getElementById(decodeURIComponent(href.slice(1)));
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

export function filterPreviewInputs(root) {
  root.querySelectorAll('input').forEach(input => {
    if (input.type !== 'checkbox') input.remove();
  });
}
