'use strict';
// Build-time only: installed applications never fetch these weights.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { matchesFile, writeVerified, writeIfChanged } = require('./verified-dependency.cjs');
const root = path.resolve(__dirname, '..');
const { revision, source, files: assets } = require('../src/neural-grammar-assets.json');
const files = assets.map(({ name, sha256, bytes }) => [name, sha256, bytes]);
async function prepare() {
  const cache = path.join(root, 'build', 'neural-grammar-cache');
  const output = path.join(root, 'build', 'neural-grammar');
  await fs.mkdir(cache, { recursive: true });
  await fs.mkdir(output, { recursive: true });
  for (const [name, checksum, size] of files) {
    const destination = path.join(output, name === 'README.md' ? 'MODEL-CARD.md' : name);
    if (await matchesFile(destination, checksum, size)) continue;
    const cached = path.join(cache, name);
    if (!await matchesFile(cached, checksum, size)) {
      console.log('Fetching pinned neural grammar dependency ' + name);
      const response = await fetch(source + '/resolve/' + revision + '/' + name, { signal: AbortSignal.timeout(300000) });
      if (!response.ok) throw new Error('Neural grammar download failed (' + response.status + '): ' + name);
      await writeVerified(response.body, cached, checksum, size);
    }
    await writeVerified(createReadStream(cached), destination, checksum, size);
  }
  for (const name of ['Apache-2.0.txt', 'RoBERTa-MIT.txt', 'NEURAL-NOTICE.txt']) {
    await writeIfChanged(path.join(output, name), await fs.readFile(path.join(root, 'tools', 'grammar-model', 'licenses', name)));
  }
  await writeIfChanged(path.join(output, 'manifest.json'), JSON.stringify({
    model: 'deepquillapp/gector-grammar', source, revision, license: 'Apache-2.0',
    files: files.map(([name, sha256, bytes]) => ({ name: name === 'README.md' ? 'MODEL-CARD.md' : name, sha256, bytes }))
  }, null, 2) + '\n');
  console.log('Prepared pinned offline neural grammar resources in ' + output);
}
module.exports = { prepare, revision, files };
if (require.main === module) prepare().catch(error => { console.error(error.message); process.exitCode = 1; });
