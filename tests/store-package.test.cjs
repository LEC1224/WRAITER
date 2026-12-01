const test = require('node:test');
const assert = require('node:assert/strict');
const { storeVersion, validateIdentity, manifest, storePlan } = require('../tools/store-package.cjs');
const identity = require('../build/store-identity.json');

test('Store verifier streams all entries and rejects damaged uncompressed bytes', async t => {
  const { inspectStoreArchive } = require('../tools/verify-store-package.cjs');
  const fs = require('node:fs/promises'), path = require('node:path');
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'wraiter-store-archive-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'fixture.msix'), asar = path.join(dir, 'app.asar');
  const zip = new (require('jszip'))();
  zip.file('app/resources/app.asar', Buffer.from('synthetic app archive'));
  zip.file('assets/StoreLogo.png', Buffer.alloc(1024, 17));
  zip.file('other', 'checksum marker');
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  await fs.writeFile(file, bytes);
  const { entries, headers } = await inspectStoreArchive(file, asar);
  assert.equal(entries.size, 3);
  assert.equal(await fs.readFile(asar, 'utf8'), 'synthetic app archive');
  assert.deepEqual(headers.get('assets/StoreLogo.png'), Buffer.alloc(24, 17));
  const marker = bytes.indexOf('checksum marker');
  assert.ok(marker > 0);
  bytes[marker] ^= 1;
  await fs.writeFile(file, bytes);
  await assert.rejects(inspectStoreArchive(file, path.join(dir, 'second.asar')), /CRC mismatch.*other/);
});

test('Store verifier follows imported renderer chunks and detects missing shipped policy controls', () => {
  const { verifyRenderer } = require('../tools/verify-store-package.cjs');
  const entry = 'dist/assets/index-hash.js', editor = 'dist/assets/editor-hash.js', policy = 'dist/assets/policy-hash.js';
  const files = new Map([
    ['dist/index.html', '<script type="module" src="./assets/index-hash.js"></script>'],
    [entry, 'import("./editor-hash.js");'],
    [editor, 'export {default} from "./policy-hash.js"; const example="./missing.js";'],
    [policy, '<h2>Local manuscripts</h2><h2>Optional cloud account and documents</h2><h2>Optional AI processing</h2> Privacy and AI data Report an AI concern mailto:carl.1224@outlook.com https://github.com/LEC1224/WRAITER/issues']
  ]);
  const read = name => { assert.ok(files.has(name), name); return files.get(name); };
  verifyRenderer(read, '0.22.0');
  files.set(editor, 'export default "the editor";');
  assert.throws(() => verifyRenderer(read, '0.22.0'), /missing privacy or reporting/);
});

test('Store version mapping supports updates from 0.x and reserves the last component', () => {
  assert.equal(storeVersion('0.17.0'), '1.17.0.0');
  assert.equal(storeVersion('0.17.1'), '1.17.1.0');
  assert.equal(storeVersion('1.0.0'), '2.0.0.0');
  for (const invalid of ['0.17.0-beta.1', '0.17', '1.2.3.4', '-1.2.3', '65535.0.0', '0.65536.0', '0.0.65536']) assert.throws(() => storeVersion(invalid));
});

test('Submission refuses guessed identities and unsupported identity fields', () => {
  assert.deepEqual(validateIdentity(identity), identity);
  assert.throws(() => validateIdentity(require('../build/store-identity.example.json')), /Preview\/example/);
  assert.throws(() => storePlan([], '0.17.0'), /Product identity/);
  assert.throws(() => validateIdentity({ ...identity, publisher: 'LEC1224' }), /CN=/);
  assert.throws(() => validateIdentity({ ...identity, identityName: 'WRAITER invalid' }), /Identity\/Name/);
  assert.throws(() => validateIdentity({ ...identity, publisherDisplayName: 'A\nB' }), /publisherDisplayName/);
  assert.throws(() => validateIdentity({ ...identity, applicationId: 'CON' }), /Application Id/);
  assert.throws(() => validateIdentity({ ...identity, publish: 'always' }), /only/);
});

test('Store build isolates preview outputs and cannot use direct-release signing or publish options', () => {
  const actual = storePlan([], '0.17.0', identity), preview = storePlan(['--preview'], '0.17.0');
  assert.equal(actual.preview, false);
  assert.equal(actual.config.directories.output, 'release/store/v0.17.0');
  assert.equal(preview.config.directories.output, 'release/store-preview/v0.17.0');
  for (const options of [['--output', 'release/separate'], ['--output=release/separate']]) {
    assert.equal(storePlan(options, '0.17.0', identity).config.directories.output, 'release/separate');
  }
  assert.throws(() => storePlan(['--output'], '0.17.0', identity), /output/);
  assert.notEqual(preview.identity.identityName, actual.identity.identityName);
  assert.equal(actual.config.extraMetadata.wraiterDistribution, 'microsoft-store');
  assert.equal(actual.config.extraMetadata.wraiterStorePackageVersion, '1.17.0.0');
  assert.equal(actual.config.win.signExecutable, false);
  assert.equal(actual.config.forceCodeSigning, false);
  assert.equal(actual.config.win.azureSignOptions, null);
  assert.equal(actual.config.win.signtoolOptions, null);
  assert.throws(() => storePlan(['--publish', 'always'], '0.17.0', identity), /never publishes/);
  assert.throws(() => storePlan(['--identity'], '0.17.0', identity), /identity/);
  assert.throws(() => storePlan(['--preview', '--identity', 'actual.json'], '0.17.0', identity), /not both/);
});

test('Manifest uses minimal desktop capabilities and safely quotes file activation paths', () => {
  const text = manifest(validateIdentity({ ...identity, publisherDisplayName: 'LEC & "Writer"', displayName: 'WRAITER <draft>' }), '1.17.0.0');
  assert.match(text, /LEC &amp; &quot;Writer&quot;/);
  assert.match(text, /WRAITER &lt;draft&gt;/);
  assert.match(text, /Parameters="&quot;%1&quot;"/);
  assert.match(text, /<uap:FileType>\.wraiter<\/uap:FileType>/);
  assert.match(text, /Executable="app\\WRAITER.exe"/);
  assert.match(text, /ProcessorArchitecture="x64"/);
  assert.match(text, /TargetDeviceFamily Name="Windows.Desktop"/);
  assert.equal((text.match(/:Capability /g) || []).length, 1);
  assert.match(text, /Capability Name="runFullTrust"/);
  assert.doesNotMatch(text, /broadFileSystemAccess|unvirtualizedResources|runAsAdministrator|windows\.startupTask/);
});

test('Store file mapping quotes Unicode payload names and excludes neighboring build products', async t => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'wraiter-store-map-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const app = path.join(dir, 'unpacked'), assets = path.join(dir, 'art'), manifestFile = path.join(dir, 'AppxManifest.xml');
  await fs.mkdir(path.join(app, 'multi word'), { recursive: true });
  await fs.mkdir(assets);
  for (const file of [manifestFile, path.join(assets, 'logo.png'), path.join(app, 'multi word', 'Änne.txt'), path.join(dir, 'existing.msix')]) await fs.writeFile(file, 'fixture');
  const mapping = await require('../tools/store-package.cjs').fileMapping(app, assets, manifestFile);
  assert.deepEqual(mapping.trimEnd().split('\r\n'), ['[Files]', `"${manifestFile}" "AppxManifest.xml"`,
    `"${path.join(app, 'multi word', 'Änne.txt')}" "app\\multi word\\Änne.txt"`, `"${path.join(assets, 'logo.png')}" "assets\\logo.png"`]);
});
