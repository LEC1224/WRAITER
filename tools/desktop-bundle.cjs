const fs = require('node:fs/promises');
const path = require('node:path');
const { getRawHeader } = require('@electron/asar');
const { Arch } = require('electron-builder');
const metadata = require('../package.json');

function filesForTarget(platform, arch) {
  // Keep the native exclusions in the same file set as the app allowlist.
  // A separate exclusion-only file set implicitly includes the whole checkout.
  const native = 'node_modules/onnxruntime-node/bin/napi-v6';
  return [...metadata.build.files,
    ...['win32', 'darwin', 'linux'].filter(os => os !== platform).map(os => `!${native}/${os}{,/**/*}`),
    `!${native}/${platform}/${arch === 'arm64' ? 'x64' : 'arm64'}{,/**/*}`];
}

async function afterPack({ appOutDir, electronPlatformName: platform, arch: builderArch, packager }) {
  const arch = Arch[builderArch];
  if (platform === 'linux') await fs.chmod(path.join(appOutDir, 'AppRun'), 0o755);
  const resources = platform === 'darwin'
    ? path.join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents', 'Resources')
    : path.join(appOutDir, 'resources');
  const { header } = getRawHeader(path.join(resources, 'app.asar'));
  const allowed = new Set([...metadata.build.files.map(pattern => pattern.split('/')[0]), 'node_modules']);
  const extra = Object.keys(header.files).filter(name => !allowed.has(name));
  if (extra.length) throw new Error(`Unexpected files in the application archive: ${extra.join(', ')}`);
  const native = header.files.node_modules?.files['onnxruntime-node']?.files.bin?.files['napi-v6']?.files || {};
  const expected = platform === 'darwin' && arch === 'x64' ? [] : [`${platform}/${arch}`];
  const found = Object.entries(native).flatMap(([os, entry]) => Object.keys(entry.files || {}).map(cpu => `${os}/${cpu}`));
  if (found.sort().join() !== expected.join()) throw new Error(`Unexpected ONNX Runtime architectures: ${found.join(', ')} (expected ${expected.join(', ') || 'WASM'}).`);
  await fs.access(path.join(resources, 'offline-grammar', 'runtime', 'bin', platform === 'win32' ? 'java.exe' : 'java'));
  await fs.access(path.join(resources, 'neural-grammar', 'model.onnx'));
  if (!expected.length) await fs.access(path.join(resources, 'grammar-wasm', 'ort-wasm-simd-threaded.wasm'));
}

module.exports = afterPack;
module.exports.filesForTarget = filesForTarget;
