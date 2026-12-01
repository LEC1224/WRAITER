const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { version } = require('../package.json');

function releaseFiles(version) {
  const prefix = 'WRAITER-' + version + '-';
  return [
    'Setup.exe', 'Windows.exe', 'macOS-arm64.dmg', 'macOS-x64.dmg',
    'Linux-amd64.deb', 'Linux-x86_64.AppImage', 'Linux-arm64.deb',
    'Linux-arm64.AppImage', 'Store-x64.msix'
  ].map(suffix => prefix + suffix).concat('WRAITER-Cloud-' + version + '.zip').sort();
}

async function checksum(file) {
  const handle = await fs.open(file, 'r');
  try {
    const before = await handle.stat();
    if (!before.isFile() || !before.size) throw new Error('Empty or non-file release asset: ' + file);
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      hash.update(chunk);
      bytes += chunk.length;
    }
    const after = await handle.stat();
    if (bytes !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error('Release asset changed while hashing: ' + file);
    }
    return { bytes, sha256: hash.digest('hex') };
  } finally { await handle.close(); }
}

async function releaseChecksums(directory, verify = false) {
  const manifest = path.join(directory, 'WRAITER-' + version + '-SHA256SUMS.txt');
  const assets = [];
  for (const name of releaseFiles(version)) {
    assets.push({ name, ...await checksum(path.join(directory, name)) });
  }
  const content = assets.map(({ name, sha256 }) => sha256 + '  ' + name).join('\n') + '\n';
  if (verify) {
    if (await fs.readFile(manifest, 'utf8') !== content) throw new Error('SHA-256 manifest differs from the release files: ' + manifest);
  } else {
    const temporary = manifest + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, content, { flag: 'wx' });
      await fs.rename(temporary, manifest);
    } finally { await fs.rm(temporary, { force: true }); }
  }
  return { version, manifest, assets };
}

module.exports = { releaseFiles, releaseChecksums };
if (require.main === module) {
  (async () => {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { verify: { type: 'boolean' }, json: { type: 'boolean' } } });
    if (positionals.length !== 1) throw new Error('Usage: npm run release:checksums -- <release-directory> [--verify] [--json]');
    const result = await releaseChecksums(path.resolve(positionals[0]), values.verify);
    console.log(values.json ? JSON.stringify(result) : (values.verify ? 'Verified ' : 'Wrote ') + result.manifest + ' (' + result.assets.length + ' release files)');
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
