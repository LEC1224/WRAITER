const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { childTask } = require('./local-runtime.cjs');

async function modelFolder(configured, userFolder, systemFolder) {
  if (configured && path.isAbsolute(configured)) return configured;
  if (!systemFolder) return userFolder;
  async function hasManifests(folder) {
    const entries = await fs.readdir(path.join(folder, 'manifests'), { withFileTypes: true }).catch(() => []);
    return entries.some(entry => entry.isDirectory());
  }
  if (await hasManifests(userFolder)) return userFolder;
  return await hasManifests(systemFolder) ? systemFolder : userFolder;
}

async function writableModelFolder(directory) {
  // A new library can be created if its nearest existing parent is writable.
  let candidate = directory;
  for (;;) {
    try {
      if (!(await fs.stat(candidate)).isDirectory()) return false;
      await fs.access(candidate, constants.W_OK | constants.X_OK);
      return true;
    } catch (error) {
      const parent = path.dirname(candidate);
      if (error.code !== 'ENOENT' || candidate === parent) return false;
      candidate = parent;
    }
  }
}

async function localAdapters(platform, run = childTask) {
  const read = (command, args) => run(command, args, { timeout: 8000, env: { ...process.env, LC_ALL: 'C' } }).catch(() => '');
  if (platform === 'darwin') {
    const output = await read('/usr/sbin/system_profiler', ['SPDisplaysDataType', '-json']);
    let displays = [];
    try { displays = JSON.parse(output).SPDisplaysDataType || []; } catch {}
    return { gpus: [], adapterNames: displays.map(item => item.sppci_model || item._name).filter(Boolean) };
  }
  const nvidia = await read(platform === 'win32' ? 'nvidia-smi.exe' : 'nvidia-smi', ['--query-gpu=uuid,name,memory.total', '--format=csv,noheader,nounits']);
  const gpus = nvidia.split('\n').map(line => line.split(',').map(value => value.trim()))
    .filter(([id, name, memory]) => /^GPU-[a-fA-F0-9-]+$/.test(id) && name && memory && Number.isFinite(Number(memory)))
    .map(([id, name, memory]) => ({ id, name, memory: Number(memory) * 1024 ** 2 }));
  if (gpus.length) return { gpus, adapterNames: [] };
  if (platform === 'win32') {
    const names = await read('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController).Name']);
    return { gpus, adapterNames: names.split('\n').map(value => value.trim()).filter(Boolean) };
  }
  const pci = await read('lspci', ['-mm']);
  const adapters = [...pci.matchAll(/^\S+ "(?:VGA compatible controller|3D controller|Display controller)" "([^"]+)" "([^"]+)"/gm)];
  return { gpus, adapterNames: adapters.map(([, vendor, model]) => vendor + ' ' + model) };
}
module.exports = { modelFolder, writableModelFolder, localAdapters };
