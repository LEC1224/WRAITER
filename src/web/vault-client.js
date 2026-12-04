import { openStoredDocument, storageIdFor, openMetadata, sealDocument } from '../cloud-vault.js';
import { request, getRequestSession } from './api.js';
import { listRecovery } from './recovery.js';
const userRequest = (userId, key, sessionTag, path, options = {}) => request(path, { ...options, storageId: storageIdFor(key), expectedUser: userId, expectedSession: sessionTag });

export async function readCloudDocument(userId, key, id, sessionTag = getRequestSession()) {
  const detail = await userRequest(userId, key, sessionTag, `/api/documents/${encodeURIComponent(id)}`);
  if (!detail.sealed && !detail.unencrypted) throw new Error('This document must be encrypted before it can be opened. Use Retry encryption in your library.');
  return { ...detail, ...await openStoredDocument(key, userId, id, detail) };
}

async function openListing(userId, key, result) {
  const documents = await Promise.all(result.documents.map(async item => {
    if (item.unencrypted) return item;
    if (item.legacy) return { ...item, title: item.title || 'Earlier unencrypted document' };
    try {
      if (!item.encrypted || !item.metadata) throw new Error('Document encryption is incomplete.');
      return { ...item, ...await openMetadata(key, userId, item.id, item.metadata) };
    } catch { return { ...item, title: 'Unable to decrypt document', unreadable: true }; }
  }));
  return { ...result, documents };
}

async function readListing(userId, key, sessionTag, migrate, onProgress) {
  const list = () => userRequest(userId, key, sessionTag, '/api/documents');
  const result = await list();
  const legacy = migrate ? result.documents.filter(item => item.legacy) : [];
  const failures = [];
  for (let index = 0; index < legacy.length; index++) {
    onProgress(`Encrypting document ${index + 1} of ${legacy.length}…`);
    const item = legacy[index];
    try {
      const detail = await userRequest(userId, key, sessionTag, `/api/documents/${encodeURIComponent(item.id)}`);
      if (detail.sealed) continue;
      if (!detail.project || !Array.isArray(detail.journal)) throw new Error('The older document or its history is invalid.');
      const sealed = await sealDocument(key, userId, item.id, { project: detail.project, journal: detail.journal });
      await userRequest(userId, key, sessionTag, `/api/documents/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { sealed, baseRevision: detail.revision } });
    }
    catch (error) {
      if (error.code === 'ACCOUNT_CHANGED') throw error;
      failures.push({ id: item.id, message: error.status === 409 ? 'Document changed during encryption. Retry with its current version.' : error.message });
    }
  }
  // Migration can change the stored revision, encrypted metadata and quota.
  const listing = await openListing(userId, key, legacy.length ? await list() : result);
  return { listing, failures };
}

export async function readLibrary(userId, key, sessionTag, { migrate = false, onProgress = () => {} } = {}) {
  const [{ listing, failures }, recoveries] = await Promise.all([
    readListing(userId, key, sessionTag, migrate, onProgress),
    listRecovery(userId, key)
  ]);
  return { listing, failures, recoveries };
}
