import { sealDocument, openStoredDocument, storageIdFor } from '../cloud-vault.js';
import { writeRecovery, markRecoveryUpload, confirmRecovery, acceptedUpload } from './recovery.js';

function enqueue(queue, id, action) {
  const work = (queue.get(id) || Promise.resolve()).catch(() => {}).then(action);
  queue.set(id, work);
  const remove = () => { if (queue.get(id) === work) queue.delete(id); };
  work.then(remove, remove);
  return work;
}

export function createDocumentSaves({ userId, getKey, request, onChanged }) {
  const localWrites = new Map(), uploads = new Map(), drafts = new WeakMap(), attempts = new Map();
  const writer = crypto.randomUUID();
  const serial = (id, action) => enqueue(uploads, id, action);

  function prepare(entry, pending = true) {
    const previous = drafts.get(entry);
    if (previous?.project === entry.project && previous.journalRef === entry.journal && previous.count === entry.journal.length && (pending || previous.confirmed)) return previous;
    const project = entry.project, key = getKey();
    if (!key) throw new Error('Unlock your documents before saving.');
    const draft = { project, journal: entry.journal.slice(), journalRef: entry.journal, count: entry.journal.length, confirmed: !pending };
    entry.pending = pending;
    draft.ready = enqueue(localWrites, project.id, async () => {
      const sealed = await sealDocument(key, userId, project.id, draft);
      await writeRecovery(userId, project.id, { sealed, storageId: storageIdFor(key), revision: entry.revision, cloudId: entry.cloudId, pending, writer, continuedIV: entry.continuedIV, upload: attempts.get(project.id) || entry.unconfirmedUpload });
      delete entry.continuedIV;
      if (pending) draft.sealed = sealed;
      else draft.journal = null;
    });
    drafts.set(entry, draft);
    draft.ready.catch(() => { if (drafts.get(entry) === draft) drafts.delete(entry); });
    return draft;
  }

  function acknowledge(entry, attempt, revision) {
    entry.cloudId = attempt.cloudId;
    entry.revision = revision;
    attempts.delete(entry.project.id);
    delete entry.unconfirmedUpload;
    return { writer, iv: attempt.draftIV, baseRevision: attempt.baseRevision, cloudId: attempt.cloudId, revision };
  }

  async function reconcile(entry, draft, key) {
    const previous = attempts.get(draft.project.id) || entry.unconfirmedUpload;
    if (!previous) return;
    let remote;
    try { remote = await request('/api/documents/' + encodeURIComponent(previous.cloudId)); }
    catch (error) { if (error.status === 404 && previous.baseRevision == null) return; throw error; }
    if (!acceptedUpload(previous, remote)) {
      if (remote.revision !== previous.baseRevision) throw Object.assign(new Error('Cloud revision conflict.'), { status: 409 });
      return;
    }
    // Verify the actual ciphertext under this account before accepting a lost response.
    await openStoredDocument(key, userId, previous.cloudId, remote);
    const ack = acknowledge(entry, previous, remote.revision);
    if (draft.sealed.payload.iv === previous.draftIV) draft.ack = ack;
    else await confirmRecovery(userId, draft.project.id, ack);
  }

  async function upload(entry, draft, key) {
    await reconcile(entry, draft, key);
    if (draft.ack) return;
    const id = draft.project.id, { cloudId, revision: baseRevision } = entry;
    // Older imports may use a different cloud row ID as authenticated data.
    const sealed = !cloudId || cloudId === id ? draft.sealed : await sealDocument(key, userId, cloudId, draft);
    const attempt = { cloudId: cloudId || id, baseRevision, draftIV: draft.sealed.payload.iv, payloadIV: sealed.payload.iv, metadataIV: sealed.metadata.iv };
    attempts.set(id, attempt);
    await markRecoveryUpload(userId, id, writer, attempt);
    if (!getKey()) throw new Error('Unlock your documents before saving.');
    const result = await request(cloudId ? '/api/documents/' + encodeURIComponent(cloudId) : '/api/documents', {
      method: cloudId ? 'PUT' : 'POST', body: { sealed, ...(cloudId ? { baseRevision } : { id }) }
    });
    draft.ack = acknowledge(entry, attempt, result.revision);
  }

  async function sync(entry, draft = prepare(entry)) {
    await draft.ready;
    const id = draft.project.id;
    if (!draft.confirmed) {
      if (!draft.ack) {
        const key = getKey();
        if (!key) throw new Error('Unlock your documents before saving.');
        try {
          await upload(entry, draft, key);
        } catch (cause) {
          if (cause.code === 'ACCOUNT_CHANGED') throw cause;
          const message = cause.status === 409
            ? 'This document changed in another window or device. Your edits are preserved in browser recovery. Open Library to download your recovery copy before reopening the cloud version.'
            : `${cause.message} Your latest draft is preserved in this browser. Retry Save when the connection returns.`;
          const error = new Error(message, { cause }); error.code = 'CLOUD_DRAFT_PENDING'; throw error;
        }
      }
      await confirmRecovery(userId, id, draft.ack);
      draft.confirmed = true;
      draft.sealed = null;
      draft.journal = null;
      if (drafts.get(entry) === draft) entry.pending = false;
      if (getKey()) onChanged?.();
    }
    return { path: `Cloud / ${entry.project.title}`, binding: null, recoveryOnly: false, revision: entry.revision };
  }

  function save(entry) {
    const draft = prepare(entry);
    return serial(entry.project.id, () => sync(entry, draft));
  }

  async function flush(entries, saveCurrent) {
    let saveError;
    try { await saveCurrent?.(); } catch (error) { saveError = error; }
    await Promise.allSettled([...uploads.values(), ...localWrites.values()]);
    const results = await Promise.allSettled([...entries.values()].filter(entry => entry.pending).map(save));
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    if (saveError && saveError.code !== 'CLOUD_DRAFT_PENDING') throw saveError;
  }

  function restoreConfirmed(entry) {
    // Saving a conflicted draft as a separate document restores the original
    // tab to the server revision. Its next edit starts a fresh upload.
    attempts.delete(entry.project.id);
    delete entry.unconfirmedUpload;
    return prepare(entry, false).ready;
  }
  return { save, sync, serial, flush, restoreConfirmed, preserve: (entry, pending = true) => prepare(entry, pending).ready,
    wait: id => Promise.all([uploads.get(id), localWrites.get(id)]) };
}
