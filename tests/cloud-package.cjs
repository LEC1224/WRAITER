// Compare an extracted release with the source pins, then exercise the shipped verifier.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

async function main() {
  if (!process.argv[2]) throw new Error('Pass the extracted release directory after running npm ci there.');
  const directory = await fs.realpath(process.argv[2]);
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
  const { grammarPackPath, grammarPackFiles } = await import('../src/web/grammar-pack-assets.js');
  assert.equal(manifest.version, require('../package.json').version);
  assert.equal(manifest.wraiterGrammar.path, grammarPackPath);
  assert.deepEqual(manifest.wraiterGrammar.files, grammarPackFiles.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })));
  execFileSync(process.execPath, [path.join(directory, 'cloud/ops/verify-release.cjs')], { cwd: directory, stdio: 'inherit' });
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
