import { sealDocument } from '../cloud-vault.js';
import { writeRecovery, confirmRecovery } from './recovery.js';

function enqueue(queue, id, action) {
  const work = (queue.get(id) || Promise.resolve()).catch(() => {}).then(action);
  queue.set(id, work);
  const remove = () => { if (queue.get(id) === work) queue.delete(id); };
  work.then(remove, remove);
  return work;
}

export function createDocumentSaves({ userId, getKey, request, onChanged }) {
  const localWrites = new Map(), uploads = new Map(), drafts = new WeakMap();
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
      await writeRecovery(userId, project.id, { sealed, revision: entry.revision, cloudId: entry.cloudId, pending, writer, continuedIV: entry.continuedIV });
      delete entry.continuedIV;
      if (pending) draft.sealed = sealed;
      else draft.journal = null;
    });
    drafts.set(entry, draft);
    draft.ready.catch(() => { if (drafts.get(entry) === draft) drafts.delete(entry); });
    return draft;
  }

  async function sync(entry, draft = prepare(entry)) {
    await draft.ready;
    const id = draft.project.id;
    if (!draft.confirmed) {
      if (!draft.ack) {
        const key = getKey();
        if (!key) throw new Error('Unlock your documents before saving.');
        const { cloudId, revision: baseRevision } = entry;
        // Older imports may use a different cloud row ID as authenticated data.
        const sealed = !cloudId || cloudId === id ? draft.sealed : await sealDocument(key, userId, cloudId, draft);
        let result;
        try {
          result = await request(cloudId ? '/api/documents/' + encodeURIComponent(cloudId) : '/api/documents', {
            method: cloudId ? 'PUT' : 'POST', body: { sealed, ...(cloudId ? { baseRevision } : { id }) }
          });
        } catch (cause) {
          if (cause.code === 'ACCOUNT_CHANGED') throw cause;
          const message = cause.status === 409
            ? 'This document changed in another window or device. Your edits are preserved in browser recovery. Open Library to download your recovery copy before reopening the cloud version.'
            : `${cause.message} Your latest draft is preserved in this browser. Retry Save when the connection returns.`;
          const error = new Error(message, { cause }); error.code = 'CLOUD_DRAFT_PENDING'; throw error;
        }
        entry.cloudId = result.id || cloudId || id;
        entry.revision = result.revision;
        draft.ack = { writer, iv: draft.sealed.payload.iv, baseRevision, cloudId: entry.cloudId, revision: entry.revision };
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

  return { save, sync, serial, flush, preserve: (entry, pending = true) => prepare(entry, pending).ready,
    wait: id => Promise.all([uploads.get(id), localWrites.get(id)]) };
}
