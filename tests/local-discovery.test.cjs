const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { modelFolder, writableModelFolder, localAdapters } = require('../electron/local-discovery.cjs');

test('discovers the Linux service library while honoring an existing user library or explicit location', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-model-folders-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, 'user'), system = path.join(root, 'service'), configured = path.join(root, 'configured');
  assert.equal(await modelFolder('', user, system), user);
  assert.equal(await writableModelFolder(path.join(user, 'new', 'models')), true);
  await fs.mkdir(path.join(system, 'manifests', 'registry.ollama.ai'), { recursive: true });
  assert.equal(await modelFolder('', user, system), system);
  assert.equal(await modelFolder('', user, null), user);
  await fs.mkdir(path.join(user, 'manifests', 'registry.ollama.ai'), { recursive: true });
  assert.equal(await modelFolder('', user, system), user);
  assert.equal(await modelFolder(configured, user, system), configured);
  const file = path.join(root, 'ordinary-file');
  await fs.writeFile(file, 'fixture');
  assert.equal(await writableModelFolder(file), false);
  if (process.getuid && process.getuid() !== 0) {
    await fs.chmod(system, 0o555);
    try { assert.equal(await writableModelFolder(system), false); }
    finally { await fs.chmod(system, 0o755); }
  }
});

test('shows Mac and Linux display adapters and only offers real NVIDIA identifiers for selection', async () => {
  const apple = await localAdapters('darwin', async command => {
    assert.equal(command, '/usr/sbin/system_profiler');
    return JSON.stringify({ SPDisplaysDataType: [{ sppci_model: 'Apple M4' }] });
  });
  assert.deepEqual(apple, { gpus: [], adapterNames: ['Apple M4'] });
  const nvidia = await localAdapters('linux', async name => {
    assert.equal(name, 'nvidia-smi');
    return 'GPU-ab12, Synthetic NVIDIA adapter, 4096\ninvalid, ignore, 12';
  });
  assert.deepEqual(nvidia.gpus, [{ id: 'GPU-ab12', name: 'Synthetic NVIDIA adapter', memory: 4096 * 1024 ** 2 }]);
  const fallback = await localAdapters('linux', async name => {
    if (name === 'nvidia-smi') throw new Error('unavailable');
    return '00:02.0 "VGA compatible controller" "Display vendor" "Graphics device"\n00:03.0 "Ethernet controller" "Other vendor" "Adapter"';
  });
  assert.deepEqual(fallback, { gpus: [], adapterNames: ['Display vendor Graphics device'] });
  assert.deepEqual(await localAdapters('linux', async () => { throw new Error('unavailable'); }), { gpus: [], adapterNames: [] });
});
