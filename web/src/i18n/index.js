import en from './en.json';
import vi from './vi.json';
const messages = { en, vi };
let locale = localStorage.getItem('locale') || ((navigator.languages || [navigator.language]).some(lang => /^vi(?:-|$)/i.test(lang)) ? 'vi' : 'en');
export function setLocale(value) {
  locale = value === 'vi' ? 'vi' : 'en';
  try { localStorage.setItem('locale', locale); } catch (_) {}
  document.documentElement.lang = locale;
  applyDom();
}
export function getLocale() { return locale; }
export function t(key, params = {}) {
  const template = messages[locale]?.[key] ?? messages.en[key];
  if (template == null) { console.warn(`Missing translation: ${key}`); return key; }
  return template.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`);
}
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  document.documentElement.lang = locale;
}
export function segmentWords(value) {
  if (Intl.Segmenter) return [...new Intl.Segmenter(locale, { granularity: 'word' }).segment(value)].filter(part => part.isWordLike).length;
  return (value.match(/[\p{L}][\p{L}\p{M}\p{N}'’-]*/gu) || []).length;
}
export function formatNumber(value) { return new Intl.NumberFormat(locale).format(value); }
