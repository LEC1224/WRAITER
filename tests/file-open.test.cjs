const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { documentArguments } = require('../electron/file-open.cjs');

test('desktop file-manager URLs decode once and coalesce with local paths', () => {
  const file = path.resolve('Åsa & 100%.wraiter');
  const url = require('node:url').pathToFileURL(file).href;
  assert.deepEqual(documentArguments(['wraiter', url, file, 'https://example.org/a.wraiter', 'file:///bad%00.wraiter'], process.cwd()), [file]);
});

test('Explorer arguments accept spaces, Unicode, and uppercase extensions', () => {
  const directory = path.resolve('Books & drafts');
  const target = path.join(directory, 'Ännu en story.WRAITER');
  assert.deepEqual(documentArguments(['WRAITER.exe', target], directory), [target]);
  assert.deepEqual(documentArguments(['WRAITER.exe', `"${target}"`], directory), [target]);
});

test('relative shell arguments resolve against the launching process directory', () => {
  const directory = path.resolve('Other folder');
  assert.deepEqual(documentArguments(['WRAITER.exe', 'My story.wraiter', '..' + path.sep + 'Second.wraiter'], directory), [path.join(directory, 'My story.wraiter'), path.resolve(directory, '..', 'Second.wraiter')]);
});

test('development entry points and Electron switches are not manuscripts', () => {
  const directory = path.resolve('Documents');
  assert.deepEqual(documentArguments(['electron.exe', 'application.wraiter', '--inspect=9222', '--user-data-dir=ignored.wraiter', '--updated', 'story.txt', 'real.wraiter'], directory, true), [path.join(directory, 'real.wraiter')]);
  assert.deepEqual(documentArguments(['WRAITER.exe', '--updated', '', null, 'bad\0.wraiter'], directory), []);
});

test('multiple requests retain their order and duplicate paths are coalesced', () => {
  const directory = path.resolve('Documents');
  const expected = [path.join(directory, 'First.wraiter'), path.join(directory, 'Second.wraiter')];
  assert.deepEqual(documentArguments(['WRAITER.exe', ...expected, 'First.wraiter'], directory), expected);
  if (process.platform === 'win32') assert.deepEqual(documentArguments(['WRAITER.exe', expected[0], expected[0].toUpperCase()], directory), [expected[0]]);
});

test('Unicode filenames are coalesced only when they identify the same file on this volume', async t => {
  const fs = require('node:fs/promises');
  const { samePath } = require('../electron/file-path.cjs');
  const directory = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'wraiter-paths-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const first = path.join(directory, 'Änne.wraiter'), second = path.join(directory, 'A\u0308nne.wraiter');
  await fs.writeFile(first, 'first');
  let distinct = true;
  try { await fs.writeFile(second, 'second', { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; distinct = false; }
  assert.equal(samePath(first, second), !distinct);
  assert.deepEqual(documentArguments(['wraiter', first, second], directory), distinct ? [first, second] : [first]);
});
