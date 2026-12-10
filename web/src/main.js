import { loadDocument, markSaved, getContent, onDirtyChange, exportHtml, setImageResolver } from './renderer.js';
import { availableProviders } from './storage/detect.js';
import { DocumentSession } from './session/session.js';
import { openUtf8File } from './storage/provider.js';
import { t, applyDom } from './i18n/index.js';

const providers = availableProviders();
let currentProvider = null;
let session = null;
let conflictDialogOpen = false;
const dialog = document.getElementById('app-dialog');
const dialogTitle = document.getElementById('dialog-title');
const dialogContent = document.getElementById('dialog-content');
const dialogActions = document.getElementById('dialog-actions');
function showDialog(title, content, actions = [{ label: t('file.cancel'), value: null }]) {
  dialogTitle.textContent = title;
  dialogContent.replaceChildren();
  if (typeof content === 'string') dialogContent.textContent = content;
  else if (content) dialogContent.append(content);
  dialogActions.replaceChildren();
  return new Promise(resolve => {
    for (const action of actions) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = action.label;
      button.addEventListener('click', () => { dialog.close(); resolve(action.value); }, { once: true });
      dialogActions.append(button);
    }
    dialog.addEventListener('cancel', () => resolve(null), { once: true });
    dialog.showModal();
  });
}
function browseDrive(parentId = null, foldersOnly = false) {
  dialogTitle.textContent = foldersOnly ? t('file.chooseLocation') : t('file.openDrive');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    let currentParent = parentId;
    const stack = [];
    const finish = value => { dialog.returnValue = ''; dialog.close(); resolve(value); };
    const render = async () => {
      dialogContent.replaceChildren(); dialogActions.replaceChildren();
      if (stack.length) {
        const back = document.createElement('button'); back.textContent = '←'; back.setAttribute('aria-label', t('file.folder'));
        back.onclick = () => { currentParent = stack.pop(); render(); };
        dialogContent.append(back);
      }
      const list = document.createElement('div');
      try {
        const files = await providers.drive.list(currentParent);
        for (const file of files) {
          const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
          if (foldersOnly && !isFolder) continue;
          const button = document.createElement('button'); button.type = 'button'; button.textContent = `${isFolder ? '📁 ' : '📄 '}${file.name}`;
          button.addEventListener('click', () => {
            if (isFolder && foldersOnly) finish(file);
            else if (isFolder) { stack.push(currentParent); currentParent = file.id; render(); }
            else finish(file);
          });
          list.append(button);
        }
        if (!list.childNodes.length) { const empty = document.createElement('p'); empty.textContent = t('file.empty'); list.append(empty); }
      } catch (error) { const message = document.createElement('p'); message.textContent = error.message; list.append(message); }
      dialogContent.append(list);
    };
    const cancel = document.createElement('button'); cancel.textContent = t('file.cancel'); cancel.onclick = () => finish(null); dialogActions.append(cancel);
    dialog.addEventListener('cancel', () => resolve(null), { once: true });
    render();
  });
}
providers.drive.chooseFile = async () => browseDrive();
providers.fsa.chooseFile = async entries => {
  dialogTitle.textContent = t('file.openFolder'); dialogContent.replaceChildren(); dialogActions.replaceChildren();
  const list = document.createElement('div'); let selected = null;
  for (const entry of entries) { const button = document.createElement('button'); button.textContent = entry.name; button.onclick = () => { selected = entry; dialog.close(); }; list.append(button); }
  dialogContent.append(list); const cancel = document.createElement('button'); cancel.textContent = t('file.cancel'); cancel.onclick = () => dialog.close(); dialogActions.append(cancel);
  await new Promise(resolve => { dialog.addEventListener('close', resolve, { once: true }); dialog.showModal(); }); return selected;
};
providers.drive.chooseFolder = async () => browseDrive(null, true);

function updateSaveStatus({ state, dirty, readOnly, detail = null }) {
  const el = document.getElementById('st-save-status');
  const key = readOnly ? 'file.readOnly' : ({ clean: 'file.statusClean', saved: 'file.statusClean', dirty: 'file.statusDirty', saving: 'file.statusSaving', needsAuth: 'file.statusNeedsAuth', conflict: 'file.statusConflict', error: 'file.statusError', readOnly: 'file.readOnly' }[state] || 'file.statusNew');
  el.textContent = t(key);
  el.dataset.state = state;
  el.dataset.dirty = String(!!dirty);
  document.getElementById('st-file').textContent = session?.name || t('file.untitled');
  if (state === 'conflict' && detail && !conflictDialogOpen) resolveConflict(detail);
}
async function resolveConflict(detail) {
  conflictDialogOpen = true;
  const choice = await showDialog(t('file.conflictTitle'), detail.message || t('file.statusConflict'), [
    { label: t('file.overwrite'), value: 'overwrite' }, { label: t('file.copy'), value: 'copy' }, { label: t('file.loadRemote'), value: 'remote' }, { label: t('file.cancel'), value: 'cancel' }
  ]);
  conflictDialogOpen = false;
  if (choice === 'overwrite' && session?.handle) {
    const remote = detail.details?.file || detail.file; if (remote && session.handle.base) session.handle.base.md5 = remote.md5Checksum || '';
    const ok = await providers.drive.save(session.handle, getContent(), { force: true }).catch(() => null);
    if (ok) { session.savedContent = getContent(); markSaved(getContent()); updateSaveStatus({ state: 'saved', dirty: false, readOnly: false }); }
  } else if (choice === 'copy') await saveAs(providers.drive);
  else if (choice === 'remote' && (detail.details?.file || detail.file)) {
    const remote = await providers.drive.openHandle(detail.details?.file || detail.file); await attachDocument(remote, providers.drive);
  }
}
async function draftChoice() {
  const choice = await showDialog(t('file.restoreDraft'), t('file.unsavedTitle'), [
    { label: t('file.restoreDraft'), value: 'restore' }, { label: t('file.discardDraft'), value: 'discard' }, { label: t('file.cancel'), value: 'discard' }
  ]);
  return choice || 'discard';
}
async function attachDocument(result, provider) {
  if (!result) return;
  session?.dispose();
  currentProvider = provider;
  const next = new DocumentSession({
    provider, handle: result.handle, content: result.content, name: result.handle.name,
    autosave: !!result.handle && provider.id !== 'download', onState: updateSaveStatus,
    onDraftConflict: draftChoice
  });
  session = next;
  const restored = await session.start();
  loadDocument({ content: restored.content, name: result.handle.name, key: result.handle.key });
  markSaved(result.content);
  if (restored.content !== result.content) { session.update(restored.content); }
  setImageResolver((_key, path) => provider.resolveImage(session?.handle, path));
  updateSaveStatus({ state: restored.readOnly ? 'readOnly' : (restored.content === result.content ? 'saved' : 'dirty'), dirty: restored.content !== result.content, readOnly: restored.readOnly });
}
async function currentSnapshotBeforeSwitch() {
  if (!session || getContent() === session.savedContent) return true;
  const choice = await showDialog(t('file.unsavedTitle'), t('file.saveFirst'), [
    { label: t('file.save'), value: 'save' }, { label: t('file.discard'), value: 'discard' }, { label: t('file.cancel'), value: null }
  ]);
  if (choice === 'save') return await save();
  return choice === 'discard';
}
async function openDrive() {
  if (!await currentSnapshotBeforeSwitch()) return;
  try { await attachDocument(await providers.drive.open(), providers.drive); }
  catch (error) { await showDialog(t('file.openFailed'), error.message); }
}
async function openLocal() {
  if (!await currentSnapshotBeforeSwitch()) return;
  try { await attachDocument(await providers.primary.open(), providers.primary); }
  catch (error) { await showDialog(t('file.openFailed'), error.message); }
}
async function saveAs(provider = null) {
  const selected = provider || await showDialog(t('file.chooseLocation'), '', [
    { label: t('file.drive'), value: providers.drive }, { label: t('file.device'), value: providers.primary }, { label: t('file.download'), value: providers.download }, { label: t('file.cancel'), value: null }
  ]);
  if (!selected) return false;
  const name = session?.name && session.name !== 'Untitled' ? session.name : 'Untitled.md';
  try {
    const handle = await selected.saveAs(getContent(), name);
    if (!handle) return false;
    await attachDocument({ handle, content: getContent() }, selected);
    markSaved(getContent());
    session.savedContent = getContent();
    return true;
  } catch (error) { await showDialog(t('file.statusError'), error.message); return false; }
}
async function save() {
  if (!session?.handle || !currentProvider?.capabilities.overwrite) return saveAs(session?.handle ? currentProvider : null);
  session.update(getContent());
  return session.saveNow();
}
async function createNew() {
  if (!await currentSnapshotBeforeSwitch()) return;
  session?.dispose();
  currentProvider = null;
  session = new DocumentSession({ provider: providers.drive, handle: null, content: '', name: 'Untitled', autosave: false, onState: updateSaveStatus });
  await session.start();
  loadDocument({ content: '', name: 'Untitled', key: session.key });
  setImageResolver(async () => null);
  updateSaveStatus({ state: 'dirty', dirty: true, readOnly: false });
}
async function exportFile(kind) {
  const html = await exportHtml(kind === 'pdf' ? 'pdf' : 'html');
  if (kind === 'pdf') {
    const frame = document.createElement('iframe'); frame.hidden = true; frame.sandbox = 'allow-same-origin allow-modals'; frame.srcdoc = html; document.body.append(frame);
    frame.onload = async () => { try { await frame.contentDocument.fonts.ready; await Promise.all([...frame.contentDocument.images].map(img => img.decode().catch(() => {}))); frame.contentWindow.print(); } finally { setTimeout(() => frame.remove(), 60_000); } };
    return;
  }
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = session?.name?.replace(/\.[^.]+$/, '.html') || t('file.exportName'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function handleAction(action) {
  document.getElementById('file-menu').open = false;
  if (action === 'new') return createNew();
  if (action === 'open-drive') return openDrive();
  if (action === 'open-local') return openLocal();
  if (action === 'open-folder') { if (!window.showDirectoryPicker) return openLocal(); if (!await currentSnapshotBeforeSwitch()) return; try { await attachDocument(await providers.fsa.openFolder(), providers.fsa); } catch (error) { await showDialog(t('file.openFailed'), error.message); } return; }
  if (action === 'save') return save();
  if (action === 'save-as') return saveAs();
  if (action === 'export-html') return exportFile('html');
  if (action === 'export-pdf') return exportFile('pdf');
  if (action === 'auth') location.reload();
}
document.querySelectorAll('[data-file-action]').forEach(button => button.addEventListener('click', () => handleAction(button.dataset.fileAction)));
onDirtyChange(dirty => { if (session) { session.update(getContent()); if (!dirty && getContent() === session.savedContent) updateSaveStatus({ state: 'clean', dirty: false, readOnly: session.readOnly }); } });
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing) return;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && !event.shiftKey && event.key.toLowerCase() === 's') { event.preventDefault(); save(); }
  else if (mod && event.shiftKey && event.key.toLowerCase() === 's') { event.preventDefault(); saveAs(); }
  else if (mod && !event.shiftKey && event.key.toLowerCase() === 'o') { event.preventDefault(); openLocal(); }
  else if (!mod && event.altKey && event.key.toLowerCase() === 'n') { event.preventDefault(); createNew(); }
}, true);
document.addEventListener('dragover', event => { if (event.dataTransfer?.files?.length) event.preventDefault(); });
document.addEventListener('drop', async event => {
  const file = event.dataTransfer?.files?.[0];
  if (!file || !/\.(md|markdown|txt)$/i.test(file.name)) return;
  event.preventDefault();
  if (!await currentSnapshotBeforeSwitch()) return;
  try { const content = await openUtf8File(file); await attachDocument({ handle: { key: `import:${crypto.randomUUID()}`, name: file.name, providerId: 'download', ref: null }, content }, providers.download); }
  catch (error) { await showDialog(t('file.openFailed'), error.message); }
}, true);
const initial = { handle: { key: `new:${crypto.randomUUID()}`, name: 'Untitled', providerId: 'drive', ref: null }, content: '' };
attachDocument(initial, providers.drive);
window.addEventListener('pagehide', () => { session?.update(getContent()); session?.flushDraft(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { session?.update(getContent()); session?.flushDraft(); } });
window.addEventListener('beforeunload', event => { if (session && getContent() !== session.savedContent) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('pagehide', () => session?.dispose());
applyDom();
