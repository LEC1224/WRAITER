const path = require('node:path');
const { parseArgs } = require('node:util');
const { build, Platform, Arch } = require('electron-builder');
const { developmentGrammarDirectory } = require('../electron/offline-grammar.cjs');
const root = path.resolve(__dirname, '..');

async function main() {
  if (process.platform === 'win32') return require('./package-windows.cjs').main();
  const mac = process.platform === 'darwin';
  if (!mac && process.platform !== 'linux') throw new Error('Build WRAITER on Windows, macOS or Linux.');
  const { values } = parseArgs({ options: {
    arch: { type: 'string', default: process.arch }, output: { type: 'string' }, target: { type: 'string' },
    'unsigned-preview': { type: 'boolean', default: false }
  } });
  const { arch } = values;
  if (!['arm64', 'x64'].includes(arch)) throw new Error('Choose x64 or arm64.');
  const formats = mac ? ['dmg'] : ['AppImage', 'deb'];
  if (values.target && !formats.includes(values.target)) throw new Error('Choose a package target: ' + formats.join(', ') + '.');
  const { version } = require('../package.json');
  await require('./prepare-offline-grammar.cjs').prepare({ arch });
  await require('./prepare-neural-grammar.cjs').prepare();
  require('./third-party-notices.cjs');
  await (await import('vite')).build({ root });

  const extraResources = [{ from: developmentGrammarDirectory(process.platform, arch), to: 'offline-grammar' }];
  if (mac) extraResources.push('LICENSE', 'THIRD-PARTY-NOTICES.md');
  if (mac && arch === 'x64') extraResources.push({ from: 'node_modules/onnxruntime-web/dist', to: 'grammar-wasm',
    filter: ['ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.wasm'] });
  const signed = mac && !values['unsigned-preview'] && Boolean(process.env.CSC_NAME || process.env.CSC_LINK);
  const config = {
    directories: { output: values.output || `release/${process.platform}-${arch}/v${version}` },
    forceCodeSigning: signed,
    files: require('./desktop-bundle.cjs').filesForTarget(process.platform, arch),
    [mac ? 'mac' : 'linux']: {
      extraResources,
      ...(mac && (signed ? { identity: process.env.CSC_NAME, type: 'distribution' } : { identity: '-', hardenedRuntime: false, notarize: false }))
    }
  };
  const targets = (mac ? Platform.MAC : Platform.LINUX).createTarget(values.target ? [values.target] : null, Arch[arch]);
  const artifacts = await build({ targets, config, publish: 'never' });
  for (const artifact of artifacts) console.log(artifact);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
