import { openGrammarDictionary, sealGrammarDictionary, unlockVault } from '../cloud-vault.js';
import { rekeyRecoveries } from './recovery.js';

// Only archive decryption keys for periods when the user chose server-readable
// storage. An earlier private vault still requires its original credential.
let connection;
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const req = indexedDB.open('wraiter-unencrypted-storage', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('recovery', { keyPath: ['userId','id'] });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { connection = null; reject(req.error); };
  });
  return connection;
}

export async function rememberPlainRecovery(userId, state, key) {
  const db = await database();
  const raw = await crypto.subtle.exportKey('raw', key);
  let decryption;
  try { decryption = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']); }
  finally { new Uint8Array(raw).fill(0); }
  return new Promise((resolve,reject) => {
    const tx = db.transaction('recovery','readwrite');
    tx.objectStore('recovery').put({ userId,id:state.storageId,key:decryption });
    tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export async function rekeyBrowserData(userId, oldKey, newKey, current, previousStorageId) {
  const count = await rekeyRecoveries(userId, oldKey, newKey, current, previousStorageId);
  const slot = 'wraiter-grammar-exceptions:' + userId, dictionary = localStorage.getItem(slot);
  if (!dictionary || !current()) return count;
  let opened;
  try { opened = await openGrammarDictionary(oldKey,userId,JSON.parse(dictionary)); }
  catch { return count; } // Leave an unreadable dictionary intact and keep the recovered manuscripts.
  const next = await sealGrammarDictionary(newKey,userId,opened);
  if (current() && localStorage.getItem(slot) === dictionary) localStorage.setItem(slot, JSON.stringify(next));
  return count + 1;
}

export async function restorePlainRecoveries(userId, state, newKey, current) {
  const db = await database();
  const entries = await new Promise((resolve,reject) => {
    const req = db.transaction('recovery').objectStore('recovery').getAll(IDBKeyRange.bound([userId],[userId,[]]));
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  for (const entry of entries) if (entry.id !== state.storageId && current()) await rekeyBrowserData(userId, entry.key, newKey, current, entry.id);
}

export async function restorePrivateRecoveries(userId, previous, secret, newKey, current) {
  let count = 0, matched = false;
  for (const vault of previous) {
    if (!current()) throw new Error('Your sign-in changed.');
    const key = await unlockVault(userId, vault, secret, { recovery: secret.trim().startsWith('WRAITER-RECOVERY-1-') }).catch(() => null);
    if (key) { matched = true; count += await rekeyBrowserData(userId,key,newKey,current); }
  }
  if (!matched) throw new Error('This credential did not open an earlier document vault.');
  return count;
}
