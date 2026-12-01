const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { crc32 } = require('node:zlib');
const { Open } = require('unzipper');
const { assets } = require('./store-assets.cjs');

function verifyRenderer(read, version) {
  const html = read('dist/index.html');
  const entry = html.match(/<script\b[^>]*\bsrc=["']\.\/(assets\/[\w.-]+\.js)["'][^>]*>/i)?.[1];
  if (!entry) throw new Error('The packaged desktop HTML has no renderer entry.');
  const legacy = Number(version.split('.')[0]) === 0 && Number(version.split('.')[1]) < 21;
  const required = new Set([...(legacy ? ['Your writing stays on your computer'] : ['<h2>Local manuscripts</h2>', '<h2>Optional cloud account and documents</h2>', '<h2>Optional AI processing</h2>']),
    'Privacy and AI data', 'Report an AI concern', 'mailto:carl.1224@outlook.com', 'https://github.com/LEC1224/WRAITER/issues']);
  const chunks = new Set(['dist/' + entry]);
  // Follow references from the actual entry, including bundled lazy imports.
  for (const file of chunks) {
    const code = read(file);
    for (const literal of required) if (code.includes(literal)) required.delete(literal);
    for (const match of code.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'`]\.\/([\w.-]+\.js)["'`]/g)) {
      chunks.add(path.posix.join(path.posix.dirname(file), match[1]));
    }
  }
  if (required.size) throw new Error('The packaged renderer is missing privacy or reporting controls: ' + [...required].join(', '));
}

async function inspectStoreArchive(file, archivePath) {
  const zip = await Open.file(file), entries = new Set(), paths = new Set(), headers = new Map();
  for (const entry of zip.files) {
    const name = entry.path, normalized = name.replace(/\/$/, '').toLowerCase();
    if (!normalized || name.startsWith('/') || name.includes('\\') || normalized.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Store package contains an unsafe archive path.');
    if (paths.has(normalized)) throw new Error(`Duplicate Store package path: ${name}.`);
    paths.add(normalized);
    if (entry.type === 'Directory') continue;
    entries.add(name);
    const manifest = name === 'AppxManifest.xml', logo = name.startsWith('assets/');
    if (manifest && entry.uncompressedSize > 1024 * 1024) throw new Error('Store package manifest exceeds 1 MiB.');
    const limit = manifest ? entry.uncompressedSize : logo ? 24 : 0;
    const header = Buffer.alloc(limit);
    let bytes = 0, checksum = 0;
    function inspect(chunk) {
      checksum = crc32(chunk, checksum);
      if (bytes < limit) chunk.copy(header, bytes, 0, Math.min(chunk.length, limit - bytes));
      bytes += chunk.length;
      if (bytes > entry.uncompressedSize) throw new Error(`Unexpected uncompressed size: ${name}.`);
    }
    if (name === 'app/resources/app.asar') {
      await pipeline(entry.stream(), async function* (chunks) {
        for await (const chunk of chunks) { inspect(chunk); yield chunk; }
      }, createWriteStream(archivePath, { flags: 'wx' }));
    } else {
      for await (const chunk of entry.stream()) inspect(chunk);
    }
    if (bytes !== entry.uncompressedSize || checksum !== entry.crc32) throw new Error(`Size or CRC mismatch in Store package: ${name}.`);
    if (manifest || logo) headers.set(name, header.subarray(0, Math.min(limit, bytes)));
  }
  return { entries, headers };
}

function verifyLayout(entries, headers, expected) {
  const required = ['AppxManifest.xml', 'AppxBlockMap.xml', '[Content_Types].xml', 'app/WRAITER.exe', 'app/resources/app.asar', 'app/LICENSE', 'app/THIRD-PARTY-NOTICES.md', ...assets.map(([name]) => 'assets/' + name)];
  for (const name of required) if (!entries.has(name)) throw new Error(`Store package is missing ${name}.`);
  const text = headers.get('AppxManifest.xml').toString('utf8');
  const { manifest } = require('./store-package.cjs');
  if (text.replaceAll('\r\n', '\n').trim() !== manifest(expected.identity, expected.packageVersion).trim()) throw new Error('The packaged Store manifest does not match the intended identity, version and capabilities.');
  for (const name of entries) {
    if (/(?:^|\/)(?:Uninstall[^/]*\.exe|setup-mode\.txt)$/i.test(name)) throw new Error('Store packages must not contain the NSIS installer or its setup state.');
    if (name.startsWith('assets/') && !assets.some(([asset]) => name === 'assets/' + asset)) throw new Error('Store package includes unexpected/default logo assets.');
  }
  for (const [name, width, height] of assets) {
    const png = headers.get('assets/' + name);
    if (png.length < 24 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error(`Invalid Store logo dimensions: ${name}.`);
  }
}

async function verifyStorePackage(file, expected) {
  const asar = require('@electron/asar');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-store-verify-'));
  let contents;
  try {
    const archivePath = path.join(temporary, 'app.asar');
    contents = await inspectStoreArchive(file, archivePath);
    verifyLayout(contents.entries, contents.headers, expected);
    const appMetadata = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'));
    if (appMetadata.wraiterDistribution !== 'microsoft-store' || appMetadata.wraiterStorePackageVersion !== expected.packageVersion) throw new Error('The embedded app has an incorrect Store runtime marker/version.');
    for (const [key, value] of Object.entries(expected.identity)) if (appMetadata.wraiterStoreIdentity?.[key] !== value) throw new Error(`Embedded app has an incorrect Store ${key}.`);
    verifyRenderer(name => asar.extractFile(archivePath, path.normalize(name)).toString('utf8'), appMetadata.version);
  } finally {
    const resolved = path.resolve(temporary);
    if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('wraiter-store-verify-')) throw new Error('Refusing to remove an unexpected verification directory.');
    await fs.rm(resolved, { recursive: true, force: true });
  }
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  const report = { passed: true, file: path.resolve(file), sha256: hash.digest('hex'), bytes: (await fs.stat(file)).size, packageVersion: expected.packageVersion, identity: expected.identity, preview: expected.preview, signed: contents.entries.has('AppxSignature.p7x'), fileCount: contents.entries.size, checks: ['Package CRCs and required payload files verified.', 'Exact identity/version manifest, x64 desktop target, runFullTrust and quoted .wraiter activation verified.', 'Embedded app has the matching Store identity/version and privacy policy; package contains no NSIS uninstall/setup state.', 'Branded logo PNGs have the required dimensions; no default Store logos are included.'], limits: ['Package has not been installed under Windows package identity or tested with the Windows App Certification Kit.', 'Microsoft Store review and clean-PC deployment remain required.'] };
  if (expected.preview) report.limits.push('Preview publisher and identity are deliberately synthetic and cannot be submitted.');
  return report;
}

module.exports = { verifyStorePackage, verifyRenderer, inspectStoreArchive };
if (require.main === module) (async () => {
  const file = process.argv[2]; if (!file) throw new Error('Specify the .msix file to inspect.');
  const report = JSON.parse(await fs.readFile(path.join(path.dirname(file), 'STORE-PACKAGE-RESULTS.json'), 'utf8'));
  console.log(JSON.stringify(await verifyStorePackage(file, report), null, 2));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
