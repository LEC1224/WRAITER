const fs = require('node:fs/promises');
const { createReadStream, createWriteStream } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const JSZip = require('jszip');

const root = path.resolve(__dirname, '..');
const cloud = path.join(root, 'cloud');
const runtimeFiles = ['server.cjs', 'store.cjs', 'device-approvals.cjs', 'plain-storage.cjs', 'storage-changes.cjs', 'base64.mjs', 'auth.cjs', 'mail.cjs', 'site-origins.cjs', 'social-providers.cjs', 'social-login.cjs', 'library-storage.cjs', 'suggestions.cjs', 'backup.cjs'];
const ignored = new Set(['config', 'data', 'node_modules']);

async function copyPublicTree(source, destination) {
  await fs.cp(source, destination, {
    recursive: true,
    filter: async input => {
      const name = path.basename(input);
      if (name.startsWith('.') || ignored.has(name) || /\.(?:map|env)$/i.test(name)) return false;
      const stat = await fs.lstat(input);
      if (!stat.isFile() && !stat.isDirectory()) throw new Error('Unsupported release file: ' + input);
      return true;
    }
  });
}

async function verifyBrowserBuild(directory) {
  const { grammarPackPath, grammarPackFiles } = await import('../src/web/grammar-pack-assets.js');
  await fs.access(path.join(directory, 'index.html'));
  for (const file of grammarPackFiles) {
    const target = path.join(directory, grammarPackPath.slice(1), file.name);
    if ((await fs.stat(target)).size !== file.bytes) throw new Error('Incomplete browser grammar file: ' + file.name);
  }
}

async function addToArchive(zip, directory, prefix = '') {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name, full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await addToArchive(zip, full, relative + '/');
    } else {
      // JSZip consumes each member in order. Open its descriptor when the
      // archive requests its first bytes, including for large grammar models.
      async function* contents() { yield* createReadStream(full); }
      zip.file(relative, Readable.from(contents(), { objectMode: false }));
    }
  }
}

async function main() {
  const { version } = require('../package.json');
  const { grammarPackPath, grammarPackFiles } = await import('../src/web/grammar-pack-assets.js');
  const manifest = {
    ...require('../cloud/package.json'), version,
    scripts: { start: 'node cloud/server.cjs', verify: 'node cloud/ops/verify-release.cjs' },
    wraiterGrammar: { path: grammarPackPath, files: grammarPackFiles.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })) }
  };
  const lock = structuredClone(require('../cloud/package-lock.json'));
  lock.version = version;
  lock.packages[''].version = version;
  const output = path.join(root, 'tmp');
  await fs.mkdir(output, { recursive: true });
  const staging = await fs.mkdtemp(path.join(output, 'cloud-release-' + version + '-'));
  const web = path.join(staging, 'browser-build');
  const archive = path.join(output, 'WRAITER-Cloud-' + version + '.zip');
  const partial = archive + '.' + randomUUID() + '.partial';
  try {
    const vite = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
    execFileSync(process.execPath, [vite, 'build', '--config', 'vite.web.config.js', '--outDir', web], { cwd: root, stdio: 'inherit' });
    await fs.mkdir(path.join(staging, 'cloud'));
    for (const name of runtimeFiles) await fs.copyFile(path.join(cloud, name), path.join(staging, 'cloud', name));
    await copyPublicTree(path.join(cloud, 'ops'), path.join(staging, 'cloud', 'ops'));
    await copyPublicTree(web, path.join(staging, 'dist-web'));
    await verifyBrowserBuild(path.join(staging, 'dist-web'));
    await fs.rm(web, { recursive: true, force: true });
    for (const name of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) await fs.copyFile(path.join(root, name), path.join(staging, name));
    await fs.writeFile(path.join(staging, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    await fs.writeFile(path.join(staging, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
    const zip = new JSZip();
    await addToArchive(zip, staging);
    await pipeline(zip.generateNodeStream({ streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } }),
      createWriteStream(partial, { flags: 'wx' }));
    await fs.rename(partial, archive);
  } catch (error) {
    await fs.rm(partial, { force: true });
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
  console.log(JSON.stringify({ archive, staging, bytes: (await fs.stat(archive)).size, version }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
