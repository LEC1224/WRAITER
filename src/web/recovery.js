import { openDocument, sealDocument } from '../cloud-vault.js';

let connection;
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const opening = indexedDB.open('wraiter-cloud-recovery', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('documents', { keyPath: 'key' });
    opening.onsuccess = () => {
      const db = opening.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
    opening.onerror = () => {
      connection = undefined;
      reject(new Error('Browser recovery storage is unavailable. Check your browser storage settings before editing.'));
    };
  });
  return connection;
}
async function transaction(mode, run) {
  const db = await database();
  return new Promise((resolve, reject) => { const tx = db.transaction('documents', mode), store = tx.objectStore('documents'); let value; run(store, result => { value = result; }); tx.oncomplete = () => resolve(value); tx.onerror = tx.onabort = () => reject(tx.error || new Error('Your browser could not preserve the recovery copy.')); });
}
function requireKey(key) { if (!key) throw new Error('Unlock your documents before accessing browser recovery.'); }
const primaryKey = (userId, projectId) => `${userId}:${projectId}`;
// Array keys share the existing object store without colliding with older string keys.
const alternateKey = (userId, projectId, writer) => [userId, projectId, writer];

export async function writeRecovery(userId, projectId, { sealed, revision, cloudId, pending, writer, continuedIV, upload }) {
  const key = primaryKey(userId, projectId);
  return transaction('readwrite', store => {
    const request = store.get(key);
    request.onsuccess = () => {
      const current = request.result;
      if (current?.pending && current.writer !== writer && !(continuedIV && current.sealed?.payload?.iv === continuedIV)) {
        const owner = current.writer || current.sealed?.payload?.iv || crypto.randomUUID();
        store.put({ ...current, key: alternateKey(userId, projectId, owner), projectId });
      }
      store.delete(alternateKey(userId, projectId, writer));
      store.put({ key, userId, projectId, sealed, revision, cloudId, pending, writer, ...(pending && upload && { upload }), savedAt: new Date().toISOString() });
    };
  });
}

function updateWriterCopies(userId, projectId, writer, edit) {
  return transaction('readwrite', store => {
    for (const key of [primaryKey(userId, projectId), alternateKey(userId, projectId, writer)]) {
      const request = store.get(key);
      request.onsuccess = () => {
        const record = request.result;
        if (record?.pending && record.writer === writer) edit(store, key, record);
      };
    }
  });
}

export function markRecoveryUpload(userId, projectId, writer, upload) {
  return updateWriterCopies(userId, projectId, writer, (store, _key, record) => store.put({ ...record, upload }));
}

export function confirmRecovery(userId, projectId, { writer, iv, baseRevision, cloudId, revision }) {
  return updateWriterCopies(userId, projectId, writer, (store, key, record) => {
    const { upload, ...metadata } = record;
    if (record.sealed?.payload?.iv === iv) {
      if (Array.isArray(key)) store.delete(key);
      else store.put({ ...metadata, cloudId, revision, pending: false });
    } else if (record.revision === baseRevision) {
      // A newer local draft by the same writer follows this acknowledged revision.
      store.put({ ...metadata, ...(upload && upload.draftIV !== iv && { upload }), cloudId, revision });
    }
  });
}

export function acceptedUpload(upload, remote) {
  return Boolean(upload && upload.cloudId === remote.id && remote.revision === (upload.baseRevision ?? 0) + 1 &&
    upload.payloadIV === remote.sealed?.payload?.iv && upload.metadataIV === remote.sealed?.metadata?.iv);
}

async function openRecovery(userId, record, key, migrate = true) {
  if (!record || record.userId !== userId) return undefined;
  if (record.sealed) {
    try { return { ...record, ...await openDocument(key, userId, record.projectId, record.sealed) }; }
    catch (cause) { throw Object.assign(new Error('Cannot decrypt browser recovery.', { cause }), { record }); }
  }
  if (!record.project?.id) throw Object.assign(new Error('Cannot open browser recovery.'), { record });
  const projectId = record.project.id;
  if (!migrate) return { ...record, projectId, raw: record };
  const sealed = await sealDocument(key, userId, projectId, { project: record.project, journal: record.journal || [] });
  const updated = await transaction('readwrite', (store, done) => {
    const request = store.get(record.key);
    request.onsuccess = () => {
      const current = request.result;
      if (!current || current.userId !== userId || current.sealed ||
          JSON.stringify(current.project) !== JSON.stringify(record.project) ||
          JSON.stringify(current.journal) !== JSON.stringify(record.journal)) {
        done({ current });
        return;
      }
      const { project: _prose, journal: _history, ...metadata } = current;
      const encrypted = { ...metadata, projectId, sealed };
      store.put(encrypted);
      done({ encrypted });
    };
  });
  if (updated.encrypted) return { ...updated.encrypted, project: record.project, journal: record.journal || [] };
  // An older tab can still write plaintext during encryption. Return its
  // current copy and leave migration to the next read.
  return openRecovery(userId, updated.current, key, false);
}
export async function readRecovery(userId, projectId, key) {
  requireKey(key);
  const record = await transaction('readonly', (store, done) => { const req = store.get(`${userId}:${projectId}`); req.onsuccess = () => done(req.result); });
  try { return await openRecovery(userId, record, key); }
  catch { throw new Error('This browser recovery copy cannot be decrypted. Download or discard it from Library before opening this document. Its stored record has been preserved.'); }
}
export async function listRecovery(userId, key) {
  requireKey(key);
  const keys = await transaction('readonly', (store, done) => {
    const result = [];
    for (const range of [IDBKeyRange.bound(userId + ':', userId + ';', false, true), IDBKeyRange.bound([userId], [userId, []])]) {
      const request = store.getAllKeys(range);
      request.onsuccess = () => { for (const key of request.result) result.push(key); };
    }
    done(result);
  });
  const opened = [];
  // A library can contain hundreds of megabytes of confirmed manuscripts.
  // Keep only a few encrypted bodies at a time while checking their integrity.
  const batchSize = 3;
  for (let start = 0; start < keys.length; start += batchSize) {
    const records = await transaction('readonly', (store, done) => {
      const result = [];
      for (const key of keys.slice(start, start + batchSize)) {
        const request = store.get(key);
        request.onsuccess = () => { if (request.result?.userId === userId) result.push(request.result); };
      }
      done(result);
    });
    const batch = await Promise.all(records.map(async record => {
      try {
        const value = await openRecovery(userId, record, key);
        return value?.pending ? value : undefined;
      } catch (error) {
        const raw = error.record || record;
        const id = raw.projectId || (Array.isArray(raw.key) ? raw.key[1] : raw.key.slice(userId.length + 1));
        return { ...raw, raw, unreadable: true, project: { id, title: 'Unable to decrypt browser recovery' } };
      }
    }));
    for (const record of batch) if (record) opened.push(record);
  }
  return opened;
}
export function discardRecovery(userId, record) {
  const projectId = record.projectId || record.project?.id;
  if (record.userId !== userId || !projectId) throw new Error('This recovery copy belongs to a different document.');
  const primary = primaryKey(userId, projectId), iv = record.sealed?.payload?.iv;
  const owner = record.writer || iv || (Array.isArray(record.key) && record.key[2]);
  return transaction('readwrite', (store, done) => {
    done(false);
    for (const key of owner ? [primary, alternateKey(userId, projectId, owner)] : [primary]) {
      const request = store.get(key);
      request.onsuccess = () => {
        const current = request.result;
        if (!current || current.userId !== userId) return;
        const matches = iv ? current.sealed?.payload?.iv === iv : current.savedAt === record.savedAt && JSON.stringify(current) === JSON.stringify(record.raw);
        if (matches) { store.delete(key); done(true); }
      };
    }
  });
}
