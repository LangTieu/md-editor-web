import { getDraft, putDraft, deleteDraft, hashContent } from './drafts.js';

export class DocumentSession {
  constructor({ provider, handle, content = '', name = 'Untitled', onState = () => {}, onDraftConflict = async () => 'restore', autosave = true }) {
    this.provider = provider; this.handle = handle; this.name = name; this.savedContent = content; this.content = content;
    this.onState = onState; this.onDraftConflict = onDraftConflict; this.autosave = autosave; this.status = 'clean';
    this.saveQueue = Promise.resolve(); this.saveInFlight = false; this.lastSavedAt = 0; this.timer = null; this.maxTimer = null; this.draftTimer = null;
    this.readOnly = false; this.releaseLock = null;
    this.key = handle?.key || `new:${crypto.randomUUID()}`;
  }
  async start() {
    await this.acquireLock();
    const draft = await getDraft(this.key).catch(() => null);
    if (draft && draft.content !== this.savedContent) {
      const decision = await this.onDraftConflict({ draft, savedContent: this.savedContent });
      if (decision === 'restore') { this.content = draft.content; this.setState('dirty'); }
      else if (decision === 'both') { this.content = draft.content; this.setState('dirty'); }
      else await deleteDraft(this.key);
    }
    this.persistDraft();
    return { content: this.content, readOnly: this.readOnly };
  }
  async acquireLock() {
    if (!navigator.locks || !this.key) return;
    let resolveAcquired;
    const acquiredPromise = new Promise(resolve => { resolveAcquired = resolve; });
    const held = new Promise(resolve => { this.releaseLock = resolve; });
    navigator.locks.request(`doc:${this.key}`, { ifAvailable: true }, async lock => {
      resolveAcquired(!!lock);
      if (lock) await held;
    }).catch(error => { resolveAcquired(false); this.setState('error', error); });
    this.readOnly = !(await acquiredPromise);
    if (this.readOnly) this.setState('readOnly');
  }
  update(content) {
    this.content = content;
    this.setState(content === this.savedContent ? 'clean' : 'dirty');
    this.scheduleDraft();
    if (this.autosave && content !== this.savedContent && !this.readOnly) this.scheduleSave();
  }
  setState(state, detail = null) { this.status = state; this.onState({ state, detail, dirty: this.content !== this.savedContent, readOnly: this.readOnly }); }
  scheduleDraft() {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => this.persistDraft(), 800);
  }
  async persistDraft() {
    const savedContentHash = await hashContent(this.savedContent).catch(() => '');
    await putDraft(this.key, { content: this.content, name: this.name, base: this.handle?.base || null, savedContentHash, updatedAt: Date.now() }).catch(error => this.setState('error', error));
  }
  scheduleSave() {
    clearTimeout(this.timer);
    const delay = 10_000;
    this.timer = setTimeout(() => this.save(), delay);
    if (!this.maxTimer) this.maxTimer = setTimeout(() => this.save(), 60_000);
  }
  saveNow() { clearTimeout(this.timer); clearTimeout(this.maxTimer); this.timer = this.maxTimer = null; return this.save(); }
  save() {
    if (this.readOnly) return Promise.resolve(false);
    if (this.saveInFlight) { this.scheduleSave(); return this.saveQueue; }
    const snapshot = this.content;
    this.saveInFlight = true;
    this.setState('saving');
    this.saveQueue = this.saveQueue.then(async () => {
      try {
        if (!this.handle) throw new Error('Document has no storage handle');
        this.handle = await this.provider.save(this.handle, snapshot);
        this.savedContent = snapshot; this.lastSavedAt = Date.now();
        await this.persistDraft();
        if (this.content === snapshot) { this.setState('saved'); await deleteDraft(this.key).catch(() => {}); }
        else { this.setState('dirty'); this.scheduleSave(); }
        return true;
      } catch (error) {
        this.setState(error.name === 'ConflictError' ? 'conflict' : error.name === 'AuthError' ? 'needsAuth' : 'error', error);
        await this.persistDraft(); return false;
      } finally { this.saveInFlight = false; this.maxTimer = null; }
    });
    return this.saveQueue;
  }
  async flushDraft() { clearTimeout(this.draftTimer); return this.persistDraft(); }
  dispose() { clearTimeout(this.timer); clearTimeout(this.maxTimer); clearTimeout(this.draftTimer); this.releaseLock?.(); }
}

export function installUnloadProtection(session, getContent) {
  window.addEventListener('pagehide', () => { session.update(getContent()); session.flushDraft(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { session.update(getContent()); session.flushDraft(); } });
  window.addEventListener('beforeunload', event => {
    if (getContent() !== session.savedContent) { event.preventDefault(); event.returnValue = ''; }
  });
}
