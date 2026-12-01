'use strict';
const { createHash, randomUUID } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const fs = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

async function publish(partial, destination) {
  for (let attempt = 0; ; attempt++) {
    try { return await fs.rename(partial, destination); }
    catch (error) {
      // Windows scanners and concurrent builders can briefly hold the target.
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await delay(20 * 2 ** attempt);
    }
  }
}

async function matchesFile(file, checksum, size) {
  try {
    if (size !== undefined && (await fs.stat(file)).size !== size) return false;
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash);
    return hash.digest('hex') === checksum;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// Make a verified file visible in a single rename. A cancelled download or a
// concurrent build must never expose unverified bytes as a reusable cache hit.
async function writeVerified(stream, destination, checksum, size) {
  const partial = destination + '.partial-' + randomUUID();
  const hash = createHash('sha256');
  let bytes = 0;
  const verify = new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > size) return done(new Error('Dependency exceeds its pinned size.'));
      hash.update(chunk);
      done(null, chunk);
    }
  });
  try {
    await pipeline(stream, verify, createWriteStream(partial, { flags: 'wx' }));
    if (bytes !== size || hash.digest('hex') !== checksum) throw new Error('Dependency checksum mismatch: ' + destination);
    await publish(partial, destination);
  } finally {
    await fs.rm(partial, { force: true });
  }
}

async function writeIfChanged(file, contents) {
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
  const old = await fs.readFile(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (old?.equals(bytes)) return;
  const partial = file + '.partial-' + randomUUID();
  try {
    await fs.writeFile(partial, bytes, { flag: 'wx' });
    await publish(partial, file);
  } finally {
    await fs.rm(partial, { force: true });
  }
}

module.exports = { matchesFile, writeVerified, writeIfChanged };
