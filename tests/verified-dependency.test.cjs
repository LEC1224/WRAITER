const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { matchesFile, writeVerified, writeIfChanged } = require('../tools/verified-dependency.cjs');

test('dependency cache writes verify streamed bytes before replacement and clean partial files', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-dependency-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'dependency');
  const digest = createHash('sha256').update('verified').digest('hex');
  const save = (...parts) => writeVerified(Readable.from(parts.map(value => Buffer.from(value))), file, digest, 8);
  assert.equal(await matchesFile(file, digest, 8), false);
  await Promise.all([save('ver', 'ified'), save('verified')]);
  assert.equal(await matchesFile(file, digest, 8), true);
  for (const corrupt of ['bad', '12345678', '0123456789']) {
    await assert.rejects(save(corrupt), /size|checksum/);
    assert.equal(await fs.readFile(file, 'utf8'), 'verified');
  }
  assert.deepEqual(await fs.readdir(dir), ['dependency']);
  await writeIfChanged(file, 'corrupt!');
  assert.equal(await matchesFile(file, digest, 8), false);
  const before = await fs.stat(file, { bigint: true });
  await writeIfChanged(file, Buffer.from('corrupt!'));
  const after = await fs.stat(file, { bigint: true });
  assert.equal(after.mtimeNs, before.mtimeNs);
  assert.equal(after.ino, before.ino);
});
