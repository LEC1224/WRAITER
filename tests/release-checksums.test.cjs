const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { releaseFiles, releaseChecksums } = require('../tools/release-checksums.cjs');
const { version } = require('../package.json');

test('release checksums cover every download and preserve the manifest when an input is missing', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-checksums-'));
  t.after(() => fs.rm(directory, { force: true, recursive: true }));
  const names = releaseFiles(version);
  assert.equal(new Set(names).size, 10);
  for (const name of names) await fs.writeFile(path.join(directory, name), name.repeat(4000));
  const result = await releaseChecksums(directory);
  const original = await fs.readFile(result.manifest, 'utf8');
  for (const item of result.assets) {
    const bytes = Buffer.from(item.name.repeat(4000));
    assert.equal(item.bytes, bytes.length);
    assert.equal(item.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.ok(original.includes(item.sha256 + '  ' + item.name + '\n'));
  }
  assert.deepEqual(await releaseChecksums(directory, true), result);
  const changed = path.join(directory, names[0]);
  await fs.appendFile(changed, 'changed');
  await assert.rejects(releaseChecksums(directory, true), /manifest differs/);
  await fs.truncate(changed, 0);
  await assert.rejects(releaseChecksums(directory), /Empty/);
  await fs.unlink(changed);
  await assert.rejects(releaseChecksums(directory), { code: 'ENOENT' });
  assert.equal(await fs.readFile(result.manifest, 'utf8'), original);
  const one = names[1];
  assert.deepEqual((await releaseChecksums(directory, true, [one, one])).assets, [result.assets[1]]);
  await assert.rejects(releaseChecksums(directory, true, ['../other.exe']), /exact filename/);
  await assert.rejects(releaseChecksums(directory, false, [one]), /with --verify/);
  await fs.writeFile(result.manifest, original.replace(names[0], '../other.exe'));
  await assert.rejects(releaseChecksums(directory, true, [one]), /Invalid SHA-256/);
  await fs.writeFile(result.manifest, original.split('\n').slice(1).join('\n'));
  await assert.rejects(releaseChecksums(directory, true, [one]), /Incomplete/);
});
