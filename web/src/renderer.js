import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars } from '@codemirror/view';
import { EditorState, Compartment, EditorSelection } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput, HighlightStyle } from '@codemirror/language';
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import { tags as t } from '@lezer/highlight';
import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import hljs from 'highlight.js';
import DOMPurify from 'dompurify';
import { createMathContext, hydrateMath, installMath } from './math.js';
import katexCss from 'virtual:katex-css';
import { installPreviewLinkPolicy, filterPreviewInputs } from './security/links.js';
import { buildExportHtml } from './export/html.js';
import { t as translate, getLocale, setLocale as applyLocale, segmentWords, formatNumber } from './i18n/index.js';

import hljsLightCss from 'highlight.js/styles/github.css';
import hljsDarkCss from 'highlight.js/styles/github-dark.css';
import previewCss from './preview.css';
import guideEn from './help/guide.en.md';
import guideVi from './help/guide.vi.md';

// ---------------- styles ----------------
function addStyle(css, id) {
  const el = document.createElement('style');
  el.id = id;
  el.textContent = css;
  document.head.prepend(el);
  return el;
}
const previewStyle = addStyle(previewCss, 'preview-css');
const hljsLight = addStyle(hljsLightCss, 'hljs-light');
const hljsDark = addStyle(hljsDarkCss, 'hljs-dark');
const mathStyle = addStyle(katexCss, 'katex-css');

// ---------------- markdown renderer ----------------
const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: false,
  breaks: false,
  highlight(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return `<pre class="hljs"><code class="language-${lang}">${hljs.highlight(code, { language: lang, ignoreIllegals: true }).value}</code></pre>`;
      } catch (_) { /* fall through */ }
    }
    return `<pre class="hljs"><code>${md.utils.escapeHtml(code)}</code></pre>`;
  }
}).use(taskLists, { enabled: true, label: true });
installMath(md);

// add data-line to block tokens for scroll sync
function injectLineNumbers(tokens, idx, options, env, self) {
  const token = tokens[idx];
  if (token.map && token.level === 0) token.attrSet('data-line', String(token.map[0]));
  return self.renderToken(tokens, idx, options, env, self);
}
['paragraph_open', 'heading_open', 'blockquote_open', 'bullet_list_open', 'ordered_list_open', 'table_open', 'hr'].forEach(r => {
  md.renderer.rules[r] = injectLineNumbers;
});
const fenceRule = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const html = fenceRule(tokens, idx, options, env, self);
  const token = tokens[idx];
  return token.map ? html.replace(/^<pre/, `<pre data-line="${token.map[0]}"`) : html;
};

// The host resolves these paths against the current document and enforces the
// allowed filesystem scope. Never expose an absolute local path to the preview.
let currentFilePath = null;
let imageResolver = async () => null;
const imageUrls = new Map();
const imageRequests = new Map();
let dirtyCallback = () => {};
let locale = 'en';

function relativeImagePath(src) {
  if (!src) return null;
  // markdown-it has already URI-encoded Markdown destinations. Decode exactly
  // once before encoding the whole original path as the host's query value.
  let path;
  try { path = decodeURIComponent(src); }
  catch (_) { path = src; }
  if (!path || /^(?:[a-z][a-z0-9+.-]*:|[\\/]|#|\?)/i.test(path.trimStart())) return null;
  return path;
}

function isSafeRelativeImagePath(path) {
  let depth = 0;
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!depth) return false;
      depth--;
    } else {
      if (/[:\x00-\x1f]/.test(part)) return false;
      depth++;
    }
  }
  return true;
}

function renderMarkdown(src, imageMode = 'preview') {
  const mathContext = createMathContext();
  const fragment = DOMPurify.sanitize(md.render(src, { mathContext }), {
    ADD_ATTR: ['data-line', 'target', 'type', 'checked', 'disabled'],
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    RETURN_DOM_FRAGMENT: true
  });
  hydrateMath(fragment, mathContext, DOMPurify);
  filterPreviewInputs(fragment);
  const container = document.createElement('div');
  container.appendChild(fragment);
  // Also handle <img src> in permitted Markdown HTML. Setting file: URLs only
  // after sanitization prevents arbitrary file: markup from weakening DOMPurify.
  container.querySelectorAll('img').forEach(img => img.setAttribute('referrerpolicy', 'no-referrer'));
  container.querySelectorAll('img[src]').forEach(img => {
    const path = relativeImagePath(img.getAttribute('src'));
    if (path === null) return;
    if (!isSafeRelativeImagePath(path)) {
      img.removeAttribute('src');
      return;
    }
    img.dataset.mdSrc = path;
    if (imageMode === 'html') img.setAttribute('src', path);
  });
  return container.innerHTML;
}

// ---------------- editor ----------------
const themeComp = new Compartment();
const wrapComp = new Compartment();
const lightHighlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.4em', fontWeight: 'bold', color: '#0b5394' },
  { tag: t.heading2, fontSize: '1.25em', fontWeight: 'bold', color: '#0b5394' },
  { tag: t.heading3, fontSize: '1.1em', fontWeight: 'bold', color: '#0b5394' },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: 'bold', color: '#0b5394' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: '#1a73e8', textDecoration: 'underline' },
  { tag: t.url, color: '#1a73e8' },
  { tag: t.monospace, fontFamily: 'Consolas, monospace', color: '#c7254e' },
  { tag: t.quote, color: '#6a737d', fontStyle: 'italic' },
  { tag: t.processingInstruction, color: '#999' },
  { tag: t.list, color: '#d73a49' }
]);
const darkExtras = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.4em', fontWeight: 'bold' },
  { tag: t.heading2, fontSize: '1.25em', fontWeight: 'bold' },
  { tag: t.heading3, fontSize: '1.1em', fontWeight: 'bold' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' }
]);
// default code colours, minus its underlined headings
const codeHighlight = HighlightStyle.define(
  defaultHighlightStyle.specs.filter(s => ![].concat(s.tag).some(tg => tg === t.heading || tg === t.link))
);
const lightTheme = [
  syntaxHighlighting(lightHighlight),
  syntaxHighlighting(codeHighlight),
  EditorView.theme({ '&': { backgroundColor: '#ffffff', color: '#24292e' } })
];
const darkTheme = [oneDark, syntaxHighlighting(darkExtras)];

let dark = localStorage.getItem('theme') === 'dark';
let wrap = localStorage.getItem('wrap') !== 'false';
let savedDoc = '';
let renderTimer = null;

function createEditorState(content) {
  return EditorState.create({
    doc: content,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      keymap.of([...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
      themeComp.of(dark ? darkTheme : lightTheme),
      wrapComp.of(wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of(u => {
        if (u.docChanged) {
          dirtyCallback(u.state.doc.toString() !== savedDoc);
          scheduleRender();
        }
        if (u.selectionSet || u.docChanged) updateStatus();
      }),
      EditorView.domEventHandlers({ scroll: () => syncFromEditor() })
    ]
  });
}

const view = new EditorView({
  parent: document.getElementById('editor'),
  state: createEditorState('')
});

// ---------------- preview ----------------
const preview = document.getElementById('preview');
const previewWrap = document.getElementById('preview-wrap');
installPreviewLinkPolicy(preview);

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderPreview, 120);
}
let previewRenderId = 0;
function clearImageUrls() {
  previewRenderId++;
  for (const url of imageUrls.values()) URL.revokeObjectURL(url);
  imageUrls.clear(); imageRequests.clear();
}
async function renderPreview() {
  const renderId = ++previewRenderId;
  preview.innerHTML = renderMarkdown(view.state.doc.toString());
  const images = [...preview.querySelectorAll('img[data-md-src]')];
  await Promise.all(images.map(async img => {
    const path = img.dataset.mdSrc;
    const key = `${currentFilePath || 'new'}\u0000${path}`;
    try {
      let url = imageUrls.get(key);
      if (!url) {
        let request = imageRequests.get(key);
        if (!request) { request = Promise.resolve(imageResolver(currentFilePath, path)); imageRequests.set(key, request); }
        const blob = await request;
        if (!blob || renderId !== previewRenderId || !img.isConnected) throw new Error('Image unavailable');
        url = URL.createObjectURL(blob); imageUrls.set(key, url); imageRequests.delete(key);
      }
      if (renderId === previewRenderId && img.isConnected) img.src = url;
    } catch (_) {
      imageRequests.delete(key);
      if (renderId === previewRenderId && img.isConnected) { img.removeAttribute('src'); img.classList.add('image-unavailable'); img.title = translate('image.unavailable'); }
    }
  }));
  if (renderId === previewRenderId) syncFromEditor();
}

// ---------------- scroll sync (editor -> preview) ----------------
let syncLock = false;
function syncFromEditor() {
  if (syncLock || !document.body.classList.contains('view-split')) return;
  const scroller = view.scrollDOM;
  if (scroller.scrollTop <= 0) { previewWrap.scrollTop = 0; return; }
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
    previewWrap.scrollTop = previewWrap.scrollHeight;
    return;
  }
  const topBlock = view.lineBlockAtHeight(scroller.scrollTop);
  const line = view.state.doc.lineAt(topBlock.from).number - 1;
  const els = [...preview.querySelectorAll('[data-line]')];
  if (!els.length) return;
  let prev = els[0], next = null;
  for (const el of els) {
    const l = +el.dataset.line;
    if (l <= line) prev = el; else { next = el; break; }
  }
  const prevLine = +prev.dataset.line;
  let target = prev.offsetTop;
  if (next) {
    const nextLine = +next.dataset.line;
    const frac = nextLine > prevLine ? (line - prevLine) / (nextLine - prevLine) : 0;
    target += (next.offsetTop - prev.offsetTop) * Math.max(0, Math.min(1, frac));
  }
  syncLock = true;
  previewWrap.scrollTop = Math.max(0, target - 10);
  requestAnimationFrame(() => { syncLock = false; });
}

// ---------------- formatting commands ----------------
function wrapSelection(before, after = before, placeholder = translate('insert.text')) {
  view.dispatch(view.state.changeByRange(range => {
    const text = view.state.sliceDoc(range.from, range.to);
    if (text.startsWith(before) && text.endsWith(after) && text.length >= before.length + after.length) {
      const inner = text.slice(before.length, text.length - after.length);
      return { changes: { from: range.from, to: range.to, insert: inner }, range: EditorSelection.range(range.from, range.from + inner.length) };
    }
    const inner = text || placeholder;
    return {
      changes: { from: range.from, to: range.to, insert: before + inner + after },
      range: EditorSelection.range(range.from + before.length, range.from + before.length + inner.length)
    };
  }));
  view.focus();
}

function prefixLines(prefixFn, stripRe) {
  const { state } = view;
  const changes = [];
  const seen = new Set();
  for (const r of state.selection.ranges) {
    const startLine = state.doc.lineAt(r.from).number;
    const endLine = state.doc.lineAt(r.to).number;
    let n = 0;
    for (let i = startLine; i <= endLine; i++) {
      if (seen.has(i)) continue;
      seen.add(i);
      const line = state.doc.line(i);
      const m = line.text.match(stripRe);
      if (m && m[0].length) changes.push({ from: line.from, to: line.from + m[0].length, insert: '' });
      else changes.push({ from: line.from, insert: prefixFn(++n) });
    }
  }
  view.dispatch({ changes });
  view.focus();
}

function setHeading(level) {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const m = line.text.match(/^#{1,6}\s+/);
  const hashes = '#'.repeat(level) + ' ';
  const already = m && m[0].trim().length === level;
  view.dispatch({ changes: { from: line.from, to: line.from + (m ? m[0].length : 0), insert: already ? '' : hashes } });
  view.focus();
}

function insertBlock(text, cursorOffset) {
  const { state } = view;
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  const needNl = line.text.length ? '\n\n' : '';
  const insertAt = line.text.length ? line.to : line.from;
  const insert = needNl + text + '\n';
  view.dispatch({
    changes: { from: insertAt, insert },
    selection: { anchor: insertAt + needNl.length + (cursorOffset ?? text.length) }
  });
  view.focus();
}

function setView(mode) {
  document.body.classList.remove('view-split', 'view-editor', 'view-preview');
  document.body.classList.add('view-' + mode);
  localStorage.setItem('view', mode);
  document.querySelectorAll('#toolbar [data-cmd^="view-"]').forEach(b => b.classList.toggle('active', b.dataset.cmd === 'view-' + mode));
  view.requestMeasure();
  if (mode !== 'editor') renderPreview();
}

function applyTheme() {
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('light', !dark);
  hljsLight.disabled = dark;
  hljsDark.disabled = !dark;
  view.dispatch({ effects: themeComp.reconfigure(dark ? darkTheme : lightTheme) });
}

const commands = {
  undo: () => undo(view),
  redo: () => redo(view),
  find: () => openSearchPanel(view),
  bold: () => wrapSelection('**'),
  italic: () => wrapSelection('*'),
  strike: () => wrapSelection('~~'),
  code: () => wrapSelection('`', '`', 'code'),
  h1: () => setHeading(1),
  h2: () => setHeading(2),
  h3: () => setHeading(3),
  quote: () => prefixLines(() => '> ', /^>\s?/),
  ul: () => prefixLines(() => '- ', /^[-*+]\s(?!\[)/),
  ol: () => prefixLines(n => `${n}. `, /^\d+\.\s/),
  task: () => prefixLines(() => '- [ ] ', /^[-*+]\s\[[ xX]\]\s/),
  link: () => {
    const r = view.state.selection.main;
    const text = view.state.sliceDoc(r.from, r.to) || translate('insert.link');
    const insert = `[${text}](https://)`;
    view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: { anchor: r.from + text.length + 3, head: r.from + insert.length - 1 } });
    view.focus();
  },
  image: () => {
    const r = view.state.selection.main;
    const alt = view.state.sliceDoc(r.from, r.to) || translate('insert.imageAlt');
    const insert = `![${alt}](${translate('insert.imagePath')})`;
    view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: { anchor: r.from + alt.length + 4, head: r.from + insert.length - 1 } });
    view.focus();
  },
  codeblock: () => {
    const r = view.state.selection.main;
    const text = view.state.sliceDoc(r.from, r.to);
    if (text) {
      view.dispatch({ changes: { from: r.from, to: r.to, insert: '```\n' + text + '\n```' } });
      view.focus();
    } else insertBlock('```js\n\n```', 6);
  },
  table: () => insertBlock(translate('insert.table'), 2),
  hr: () => insertBlock('---'),
  'view-split': () => setView('split'),
  'view-editor': () => setView('editor'),
  'view-preview': () => setView('preview'),
  theme: () => { dark = !dark; localStorage.setItem('theme', dark ? 'dark' : 'light'); applyTheme(); },
  wrap: () => {
    wrap = !wrap;
    localStorage.setItem('wrap', String(wrap));
    view.dispatch({ effects: wrapComp.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }
};

function runCommand(name) {
  if (Object.prototype.hasOwnProperty.call(commands, name)) commands[name]();
}

document.querySelectorAll('#toolbar button').forEach(b => {
  b.addEventListener('mousedown', e => e.preventDefault()); // keep editor focus
  b.addEventListener('click', () => runCommand(b.dataset.cmd));
});

// File operations and menu accelerators are native. These editor shortcuts are
// also handled here when the host does not consume the accelerator first.
window.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing) return;
  const control = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  let name = null;
  if (control && !e.altKey && !e.shiftKey) {
    name = { b: 'bold', i: 'italic', k: 'link', f: 'find' }[key];
    if (e.code === 'Backquote') name = 'code';
  } else if (control && !e.altKey && e.shiftKey) {
    name = { d: 'theme', k: 'codeblock', q: 'quote', u: 'ul', o: 'ol', t: 'task' }[key];
    if (e.altKey && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) name = { Digit1: 'h1', Digit2: 'h2', Digit3: 'h3' }[e.code];
    if (e.altKey && key === 'i') name = 'image';
  } else if (control && e.altKey && !e.shiftKey) {
    name = { Digit1: 'view-split', Digit2: 'view-editor', Digit3: 'view-preview' }[e.code];
  } else if (!control && e.altKey && e.shiftKey && e.code === 'Digit5') {
    name = 'strike';
  }
  if (name) {
    e.preventDefault();
    e.stopPropagation();
    runCommand(name);
  }
}, true);

// ---------------- status bar ----------------
const stPos = document.getElementById('st-pos');
const stCount = document.getElementById('st-count');
const stFile = document.getElementById('st-file');
let countTimer = null;
function updateStatus() {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  stPos.textContent = translate('status.position', { line: formatNumber(line.number), column: formatNumber(head - line.from + 1) });
  clearTimeout(countTimer);
  countTimer = setTimeout(() => { const text = view.state.doc.toString(); stCount.textContent = translate('status.count', { words: formatNumber(segmentWords(text)), chars: formatNumber(text.length) }); }, 300);
}

// ---------------- document API ----------------
function loadDocument({ content = '', name = '', key = null } = {}) {
  clearTimeout(renderTimer);
  renderTimer = null;
  clearImageUrls();
  currentFilePath = key;
  view.setState(createEditorState(content));
  savedDoc = view.state.doc.toString();
  view.scrollDOM.scrollTop = 0;
  previewWrap.scrollTop = 0;
  stFile.textContent = name || translate('file.untitled');
  updateStatus();
  dirtyCallback(false);
  renderPreview();
  view.focus();
}
function markSaved(snapshot = view.state.doc.toString()) {
  savedDoc = typeof snapshot === 'string' ? snapshot : snapshot.content;
  dirtyCallback(view.state.doc.toString() !== savedDoc);
}
function getContent() { return view.state.doc.toString(); }
function onDirtyChange(callback) { dirtyCallback = typeof callback === 'function' ? callback : () => {}; }
function setImageResolver(resolver) { clearImageUrls(); imageResolver = typeof resolver === 'function' ? resolver : async () => null; renderPreview(); }
function setLocale(value) { locale = value === 'vi' ? 'vi' : 'en'; applyLocale(locale); updateStatus(); }

function openMarkdownGuide() {
  const dialog = document.getElementById('app-dialog');
  const content = document.getElementById('dialog-content');
  const actions = document.getElementById('dialog-actions');
  document.getElementById('dialog-title').textContent = translate('guide.title');
  const article = document.createElement('article');
  article.className = 'markdown-body';
  article.innerHTML = renderMarkdown(getLocale() === 'vi' ? guideVi : guideEn);
  content.replaceChildren(article);
  actions.replaceChildren();
  const sample = document.createElement('button');
  sample.type = 'button';
  sample.textContent = translate('guide.openSample');
  sample.addEventListener('click', () => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: getLocale() === 'vi' ? guideVi : guideEn } });
    dialog.close();
    view.focus();
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = translate('guide.close');
  close.addEventListener('click', () => dialog.close());
  actions.append(sample, close);
  dialog.showModal();
}

document.getElementById('markdown-guide').addEventListener('click', openMarkdownGuide);
document.querySelector('[data-file-action="markdown-guide"]').addEventListener('click', openMarkdownGuide);

async function exportDocument(imageMode) {
  const content = getContent();
  return buildExportHtml({
    content, locale: getLocale(), renderMarkdown,
    resolveImage: path => imageResolver(currentFilePath, path),
    styles: { math: mathStyle.textContent, preview: previewStyle.textContent, highlight: hljsLight.textContent }
  });
}

async function exportHtml(mode = 'html') { return exportDocument(mode); }

// Opening a dropped file is a native host operation. Only suppress the web
// page's default file-drop navigation; never try to recover a native path here.
function isFileDrop(e) {
  return e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
}
document.addEventListener('dragover', e => {
  if (isFileDrop(e)) e.preventDefault();
}, true);
document.addEventListener('drop', e => {
  if (isFileDrop(e)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);

// clicking a task checkbox in preview toggles it in the source
preview.addEventListener('click', e => {
  const cb = e.target.closest('input.task-list-item-checkbox');
  if (!cb) return;
  e.preventDefault();
  const boxes = [...preview.querySelectorAll('input.task-list-item-checkbox')];
  const index = boxes.indexOf(cb);
  const text = view.state.doc.toString();
  const re = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])/gm;
  let m, i = 0;
  while ((m = re.exec(text))) {
    if (i++ === index) {
      const pos = m.index + m[1].length;
      view.dispatch({ changes: { from: pos, to: pos + 1, insert: m[2] === ' ' ? 'x' : ' ' } });
      break;
    }
  }
});

// draggable divider
const divider = document.getElementById('divider');
const editorEl = document.getElementById('editor');
divider.addEventListener('mousedown', e => {
  e.preventDefault();
  const main = document.getElementById('main');
  const onMove = ev => {
    const rect = main.getBoundingClientRect();
    const pct = Math.min(85, Math.max(15, ((ev.clientX - rect.left) / rect.width) * 100));
    editorEl.style.flexBasis = pct + '%';
    localStorage.setItem('split', String(pct));
  };
  const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); view.requestMeasure(); };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
});
if (localStorage.getItem('split')) editorEl.style.flexBasis = localStorage.getItem('split') + '%';

// ---------------- init ----------------
applyLocale(getLocale());
document.getElementById('locale-vi').addEventListener('click', () => setLocale('vi'));
document.getElementById('locale-en').addEventListener('click', () => setLocale('en'));
applyTheme();
setView(localStorage.getItem('view') || 'split');
updateStatus();
renderPreview();
view.focus();

export { loadDocument, markSaved, getContent, onDirtyChange, runCommand, exportHtml, setImageResolver, setLocale };
