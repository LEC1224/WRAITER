const { createDecipheriv } = require('node:crypto');
const { canonicalBase64Length } = require('./base64.mjs');

function plainVault(value) {
  return value?.version === 4 && value.storage === 'unencrypted' && Object.keys(value).length === 3 &&
    canonicalBase64Length(value.transportKey, 32, 32) === 32;
}

// Only the unencrypted storage option gives the service this transport key.
// Private vault keys never enter this code. The AAD is the published document format.
function plainRow(vault, userId, id, sealed) {
  if (!plainVault(vault)) throw new Error('Invalid unencrypted storage descriptor.');
  const key = Buffer.from(vault.transportKey, 'base64');
  function open(box, purpose) {
    const data = Buffer.from(box.ciphertext, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
    cipher.setAAD(Buffer.from(JSON.stringify(['WRAITER-CLOUD', 1, purpose, userId, id])));
    cipher.setAuthTag(data.subarray(-16));
    const bytes = Buffer.concat([cipher.update(data.subarray(0, -16)), cipher.final()]);
    try { return JSON.parse(bytes.toString('utf8')); } finally { bytes.fill(0); }
  }
  try {
    const { project, journal } = open(sealed.payload, 'document-payload');
    const { title } = open(sealed.metadata, 'document-metadata');
    if (!project || typeof project !== 'object' || Array.isArray(project) || !Array.isArray(journal) ||
        title !== (typeof project.title === 'string' ? project.title : 'Untitled manuscript')) throw new Error();
    const row = { title, project: JSON.stringify(project), journal: JSON.stringify(journal), sealed: null,
      receipt: JSON.stringify({ payloadIV: sealed.payload.iv, metadataIV: sealed.metadata.iv }) };
    row.bytes = Buffer.byteLength(row.title) + Buffer.byteLength(row.project) + Buffer.byteLength(row.journal) + Buffer.byteLength(row.receipt);
    return row;
  } catch {
    throw Object.assign(new Error('This document could not be opened for unencrypted storage. Reopen its library and try again.'), { status: 409, code: 'STORAGE_CONFLICT' });
  } finally { key.fill(0); }
}

function storedRow(vault, userId, id, sealed) {
  if (vault.version === 4) return plainRow(vault, userId, id, sealed);
  const json = JSON.stringify(sealed);
  return { title: 'Encrypted document', project: '{}', journal: '[]', sealed: json, receipt: null, bytes: Buffer.byteLength(json) };
}

module.exports = { plainVault, storedRow };
