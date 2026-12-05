// Shared by the browser and Electron's main process. Vault versions 1 and 2
// remain readable. Version 3 uses a device-only passphrase and recovery key.
import { canonicalBase64Length } from '../cloud/base64.mjs';

const VERSION = 1;
const ITERATIONS = 600000;
const RECOVERY_PREFIX = 'WRAITER-RECOVERY-1-';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const fail = message => { throw new Error(message); };

function webCrypto() {
  if (!globalThis.crypto?.subtle) fail('Document encryption requires a secure HTTPS connection or the WRAITER desktop app.');
  return globalThis.crypto;
}
function identifier(value) {
  if (typeof value !== 'string' || !value.length || value.length > 200) fail('Invalid encrypted document identity.');
  return value;
}
function passphrase(value) {
  if (typeof value !== 'string' || [...value].length < 12 || value.length > 4096) fail('Use a document passphrase of at least 12 characters. Choose a different passphrase from your account password.');
  return value;
}
function accountPassword(value) {
  if (typeof value !== 'string' || [...value].length < 10 || value.length > 1024) fail('Use your account password of at least 10 characters.');
  return value;
}
function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  if (globalThis.Buffer) return globalThis.Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  // Whole triples can be encoded independently without padding inside the result.
  const chunks = [];
  for (let start = 0; start < bytes.length; start += 24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(start, start + 24576))));
  return chunks.join('');
}
function unbase64(value, length) {
  const byteLength = canonicalBase64Length(value, length, length);
  if (byteLength < 0) fail('Invalid encrypted document encoding.');
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value);
  if (globalThis.Buffer) return globalThis.Buffer.from(value, 'base64');
  const binary = atob(value), bytes = new Uint8Array(byteLength);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function aad(userId, id, purpose) {
  return encoder.encode(JSON.stringify(['WRAITER-CLOUD', VERSION, purpose, identifier(userId), id === '' ? '' : identifier(id)]));
}
function validateBox(value, length) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Invalid encrypted document envelope.');
  const iv = unbase64(value.iv, 12), ciphertext = unbase64(value.ciphertext, length);
  if (ciphertext.length < 16) fail('Invalid encrypted document envelope.');
  return { iv, ciphertext };
}
function validateVault(vault) {
  if (!vault || ![1, 2, 3].includes(vault.version) || (vault.version === 2 && vault.credential !== 'account-password') || vault.kdf?.name !== 'PBKDF2' || vault.kdf.hash !== 'SHA-256' || vault.kdf.iterations !== ITERATIONS) fail('This document vault format is not supported.');
  unbase64(vault.kdf.salt, 16); validateBox(vault.wrappedKey, 48);
  if (vault.version !== 2 || vault.recovery != null) validateBox(vault.recovery, 48);
  if (vault.version === 3) validateBox(vault.keyCheck, 32);
}
async function importAES(raw) {
  return webCrypto().subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function derive(pass, salt, account = false) {
  const material = encoder.encode(account ? accountPassword(pass) : passphrase(pass));
  try {
    const key = await webCrypto().subtle.importKey('raw', material, 'PBKDF2', false, ['deriveKey']);
    return webCrypto().subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt }, key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally { material.fill(0); }
}
async function encrypt(key, userId, id, purpose, bytes) {
  const iv = webCrypto().getRandomValues(new Uint8Array(12));
  const ciphertext = await webCrypto().subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(userId, id, purpose), tagLength: 128 }, key, bytes);
  return { iv: base64(iv), ciphertext: base64(new Uint8Array(ciphertext)) };
}
async function decrypt(key, userId, id, purpose, box, length) {
  const { iv, ciphertext } = validateBox(box, length);
  return new Uint8Array(await webCrypto().subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(userId, id, purpose), tagLength: 128 }, key, ciphertext));
}
function recoveryBytes(secret) {
  if (typeof secret !== 'string') fail('Enter your full WRAITER recovery key.');
  const text = secret.trim();
  if (!text.startsWith(RECOVERY_PREFIX) || !/^[A-Za-z0-9_-]{43}$/.test(text.slice(RECOVERY_PREFIX.length))) fail('Enter your full WRAITER recovery key.');
  return unbase64(text.slice(RECOVERY_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/') + '=', 32);
}
function parseDocument(bytes) {
  const value = JSON.parse(decoder.decode(bytes));
  if (!value?.project || typeof value.project !== 'object' || Array.isArray(value.project) || !Array.isArray(value.journal)) fail('The decrypted document is invalid.');
  return value;
}

const storageGenerations = new WeakMap();
const readableKeys = new WeakSet();
export const isUnencryptedKey = key => readableKeys.has(key);
export const storageIdFor = key => storageGenerations.get(key);
export function bindStorageKey(key, state) {
  if (state.storageId) storageGenerations.set(key, state.storageId);
  return key;
}
export async function openUnencryptedStorage(vault) {
  if (vault?.version !== 4 || vault.storage !== 'unencrypted') fail('Invalid unencrypted cloud storage setting.');
  const raw = unbase64(vault.transportKey, 32);
  try {
    const key = await importAES(raw);
    readableKeys.add(key);
    return key;
  } finally { raw.fill(0); }
}
export async function createUnencryptedStorage() {
  // Always generate a new key. Sending a private vault key would also give
  // the service access to old encrypted copies and their editing history.
  const raw = webCrypto().getRandomValues(new Uint8Array(32));
  try {
    const vault = { version: 4, storage: 'unencrypted', transportKey: base64(raw) };
    return { vault, key: await openUnencryptedStorage(vault) };
  } finally { raw.fill(0); }
}
export async function openStoredDocument(key, userId, id, detail) {
  if (detail.unencrypted && readableKeys.has(key) && detail.project && Array.isArray(detail.journal)) {
    return { project: detail.project, journal: detail.journal };
  }
  if (!detail.sealed) fail('Reopen your library to use its current cloud storage setting.');
  return openDocument(key, userId, id, detail.sealed);
}

export async function createVault(userId, secret) {
  return passphraseVault(userId, secret, 1);
}

// Reuse the document key and any existing recovery envelope. The user can
// save a newly issued recovery key before the client commits this descriptor.
export async function preparePrivateVault(userId, secret, previous, key) {
  if (previous) {
    validateVault(previous);
    if (!key) fail('Unlock the existing documents before changing their passphrase.');
    if (previous.version === 3) await verifyVaultKey(userId, previous, key);
    if (previous.version === 2) {
      const reused = await unlockAccountVault(userId, previous, secret).then(() => true, () => false);
      if (reused) fail('Choose a different passphrase from your account password.');
    }
  }
  const created = await passphraseVault(userId, secret, 3, previous, key);
  // Check that the new credential opens the same key before publishing it.
  const reopened = await unlockVault(userId, created.vault, secret);
  await verifyVaultKey(userId, created.vault, reopened);
  return created;
}

// Retain the v3 recovery format so older installations can still approve a
// device or use a saved recovery key. The random wrapping secret is discarded.
export async function prepareDeviceVault(userId) {
  const entropy = webCrypto().getRandomValues(new Uint8Array(32));
  try {
    const prepared = await preparePrivateVault(userId, base64(entropy));
    prepared.vault.unlockMethod = 'trusted-device';
    const recovered = await unlockVault(userId, prepared.vault, prepared.recoveryKey, { recovery: true });
    await verifyVaultKey(userId, prepared.vault, recovered);
    return prepared;
  } finally { entropy.fill(0); }
}

export async function verifyVaultKey(userId, vault, key) {
  try {
    const marker = await decrypt(key, userId, '', 'vault-key-check', vault.keyCheck, 32);
    if (marker.length === 16 && marker.every(byte => byte === 0)) return;
  } catch { /* Report a single key mismatch for all invalid envelopes. */ }
  fail('This device key does not open the current vault. Unlock this library again.');
}

async function passphraseVault(userId, secret, version, previous, existingKey) {
  identifier(userId); passphrase(secret);
  const raw = existingKey ? new Uint8Array(await webCrypto().subtle.exportKey('raw', existingKey)) : webCrypto().getRandomValues(new Uint8Array(32));
  const recovery = previous?.recovery ? null : webCrypto().getRandomValues(new Uint8Array(32));
  const salt = webCrypto().getRandomValues(new Uint8Array(16));
  try {
    const key = existingKey || await importAES(raw), wrapping = await derive(secret, salt);
    const vault = {
      version,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: base64(salt) },
      wrappedKey: await encrypt(wrapping, userId, '', 'vault-passphrase', raw),
      recovery: previous?.recovery || await encrypt(await importAES(recovery), userId, '', 'vault-recovery', raw)
    };
    if (version === 3) vault.keyCheck = previous?.keyCheck || await encrypt(key, userId, '', 'vault-key-check', new Uint8Array(16));
    const recoveryKey = recovery && RECOVERY_PREFIX + base64(recovery).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return { vault, key, recoveryKey };
  } finally { raw.fill(0); recovery?.fill(0); }
}

export async function unlockVault(userId, vault, secret, { recovery = false } = {}) {
  if (vault?.version === 2 && !recovery) return unlockAccountVault(userId, vault, secret);
  identifier(userId); validateVault(vault);
  let recoveryRaw, raw;
  try {
    const wrapping = recovery ? await importAES(recoveryRaw = recoveryBytes(secret)) : await derive(secret, unbase64(vault.kdf.salt, 16));
    raw = await decrypt(wrapping, userId, '', recovery ? 'vault-recovery' : 'vault-passphrase', recovery ? vault.recovery : vault.wrappedKey, 48);
    if (raw.length !== 32) fail('Invalid document vault key.');
    return await importAES(raw);
  } catch { fail(recovery ? 'The recovery key did not unlock this account’s document vault.' : 'The document passphrase did not unlock this account’s vault.'); }
  finally { raw?.fill(0); recoveryRaw?.fill(0); }
}

export async function rewrapVault(userId, vault, key, newPassphrase) {
  if (vault?.version === 3) return (await preparePrivateVault(userId, newPassphrase, vault, key)).vault;
  if (vault?.version === 2) return bindVaultToAccount(userId, vault, key, newPassphrase);
  identifier(userId); validateVault(vault); passphrase(newPassphrase);
  const raw = new Uint8Array(await webCrypto().subtle.exportKey('raw', key));
  try {
    if (raw.length !== 32 || key.algorithm.name !== 'AES-GCM') fail('Invalid document vault key.');
    const salt = webCrypto().getRandomValues(new Uint8Array(16)), wrapping = await derive(newPassphrase, salt);
    return { version: VERSION, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: base64(salt) }, wrappedKey: await encrypt(wrapping, userId, '', 'vault-passphrase', raw), recovery: { ...vault.recovery } };
  } finally { raw.fill(0); }
}

// The password protects a random document key rather than encrypting each
// document directly. Changing the password rewraps that same key and never
// replaces documents, histories or their authenticated identities.
export async function createAccountVault(userId, password) {
  identifier(userId); accountPassword(password);
  const raw = webCrypto().getRandomValues(new Uint8Array(32));
  try {
    const key = await importAES(raw);
    return { key, vault: await accountWrappedVault(userId, key, password, null) };
  } finally { raw.fill(0); }
}

async function accountWrappedVault(userId, key, password, recovery) {
  accountPassword(password);
  const raw = new Uint8Array(await webCrypto().subtle.exportKey('raw', key));
  try {
    if (raw.length !== 32 || key.algorithm.name !== 'AES-GCM') fail('Invalid document vault key.');
    const salt = webCrypto().getRandomValues(new Uint8Array(16)), wrapping = await derive(password, salt, true);
    return { version: 2, credential: 'account-password', kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: base64(salt) }, wrappedKey: await encrypt(wrapping, userId, '', 'account-password', raw), recovery: recovery ? { ...recovery } : null };
  } finally { raw.fill(0); }
}

export async function unlockAccountVault(userId, vault, password) {
  identifier(userId); validateVault(vault);
  if (vault.version !== 2 || vault.credential !== 'account-password') fail('This account needs a one-time document password migration.');
  let raw;
  try {
    const wrapping = await derive(password, unbase64(vault.kdf.salt, 16), true);
    raw = await decrypt(wrapping, userId, '', 'account-password', vault.wrappedKey, 48);
    if (raw.length !== 32) fail('Invalid document vault key.');
    return await importAES(raw);
  } catch { fail('Your account password did not unlock these documents. If you reset it, recover access with your previous password or saved recovery key.'); }
  finally { raw?.fill(0); }
}

export async function bindVaultToAccount(userId, vault, key, password) {
  identifier(userId); validateVault(vault);
  if (vault.version === 3) fail('A private vault requires a separate document passphrase.');
  return accountWrappedVault(userId, key, password, vault.recovery);
}

// The new device gives this 128-bit secret directly to the unlocked device.
// Only the independently derived request identifier is used in HTTP requests.
const approvalHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

export function newApprovalCode() {
  const secret = webCrypto().getRandomValues(new Uint8Array(16));
  try { return approvalHex(secret).toUpperCase().match(/.{4}/g).join('-'); }
  finally { secret.fill(0); }
}

export async function deviceTransfer(userId, state, code) {
  const vault = state?.vault;
  validateVault(vault);
  if (vault.version !== 3 || !Number.isSafeInteger(state.revision) || state.revision < 1) fail('Upgrade document protection on an unlocked device first.');
  if (typeof code !== 'string' || code.length > 100) fail('Enter the complete approval code from the new device.');
  const compact = code.replace(/[\s-]/g, '');
  if (!/^[\da-f]{32}$/i.test(compact)) fail('Enter the complete approval code from the new device.');
  const secret = Uint8Array.from(compact.match(/../g), pair => parseInt(pair, 16));
  const context = encoder.encode(JSON.stringify(['WRAITER-DEVICE-APPROVAL', 1, identifier(userId), state.revision, vault.keyCheck.iv, vault.keyCheck.ciphertext]));
  let seed;
  try { seed = await webCrypto().subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey', 'deriveBits']); }
  finally { secret.fill(0); }
  const parameters = label => ({ name: 'HKDF', hash: 'SHA-256', salt: context, info: encoder.encode(label) });
  const [locator, wrappingKey] = await Promise.all([
    webCrypto().subtle.deriveBits(parameters('request identifier'), seed, 256),
    webCrypto().subtle.deriveKey(parameters('document key transfer'), seed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  ]);
  const id = approvalHex(new Uint8Array(locator));
  const oaep = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const transport = { name: 'RSA-OAEP', label: aad(userId, id, 'approved-device-recipient') };
  return {
    id,
    async receiver() {
      const pair = await webCrypto().subtle.generateKey({
        ...oaep, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1])
      }, false, ['wrapKey', 'unwrapKey']);
      const publicKey = new Uint8Array(await webCrypto().subtle.exportKey('spki', pair.publicKey));
      const recipient = await encrypt(wrappingKey, userId, id, 'requesting-device-public-key', publicKey);
      return {
        recipient,
        async open(envelope) {
          const wrapped = await decrypt(wrappingKey, userId, id, 'approved-device-key', envelope, 400);
          const key = await webCrypto().subtle.unwrapKey('raw', wrapped, pair.privateKey, transport, 'AES-GCM', true, ['encrypt', 'decrypt']);
          await verifyVaultKey(userId, vault, key);
          return key;
        }
      };
    },
    async seal(key, recipient) {
      await verifyVaultKey(userId, vault, key);
      if (canonicalBase64Length(recipient?.ciphertext, 400, 560) < 0) fail('Invalid requesting device key.');
      // Authenticate the recipient with the out-of-band code before wrapping
      // any document key. Only the requesting device holds the RSA private key.
      const spki = await decrypt(wrappingKey, userId, id, 'requesting-device-public-key', recipient);
      const publicKey = await webCrypto().subtle.importKey('spki', spki, oaep, false, ['wrapKey']);
      if (publicKey.algorithm.modulusLength !== 3072 || approvalHex(publicKey.algorithm.publicExponent) !== '010001') fail('Invalid requesting device key.');
      const wrapped = await webCrypto().subtle.wrapKey('raw', key, publicKey, transport);
      return encrypt(wrappingKey, userId, id, 'approved-device-key', new Uint8Array(wrapped));
    }
  };
}

export async function sealDocument(key, userId, id, { project, journal = [] }) {
  identifier(userId); identifier(id);
  if (!project || typeof project !== 'object' || Array.isArray(project) || !Array.isArray(journal)) fail('A document and its editing history are required.');
  const metadata = encoder.encode(JSON.stringify({ title: typeof project.title === 'string' ? project.title : 'Untitled manuscript' }));
  const payload = encoder.encode(JSON.stringify({ project, journal }));
  try {
    return { version: VERSION, metadata: await encrypt(key, userId, id, 'document-metadata', metadata), payload: await encrypt(key, userId, id, 'document-payload', payload) };
  } finally { metadata.fill(0); payload.fill(0); }
}

export async function openDocument(key, userId, id, sealed) {
  if (sealed?.version !== VERSION) fail('This encrypted document format is not supported.');
  let raw;
  try {
    const metadata = await openMetadata(key, userId, id, sealed.metadata);
    raw = await decrypt(key, userId, id, 'document-payload', sealed.payload);
    const document = parseDocument(raw);
    if (metadata.title !== (typeof document.project.title === 'string' ? document.project.title : 'Untitled manuscript')) fail('The encrypted document title changed.');
    return document;
  }
  catch { fail('This document could not be decrypted. It may belong to another account, or its encrypted data changed.'); }
  finally { raw?.fill(0); }
}

export async function openMetadata(key, userId, id, metadata) {
  let raw;
  try {
    raw = await decrypt(key, userId, id, 'document-metadata', metadata);
    const value = JSON.parse(decoder.decode(raw));
    if (typeof value?.title !== 'string') fail('Invalid document title.');
    return { title: value.title };
  } catch { fail('This encrypted document title could not be decrypted.'); }
  finally { raw?.fill(0); }
}

// Grammar exceptions can include example text from a manuscript.
export async function sealGrammarDictionary(key, userId, json) {
  const bytes = encoder.encode(json);
  try { return await encrypt(key, userId, '', 'personal-grammar-dictionary', bytes); }
  finally { bytes.fill(0); }
}
export async function openGrammarDictionary(key, userId, box) {
  const bytes = await decrypt(key, userId, '', 'personal-grammar-dictionary', box);
  try { return decoder.decode(bytes); } finally { bytes.fill(0); }
}
