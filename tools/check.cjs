const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');
const root = path.resolve(__dirname, '..');

// Each area combines focused unit coverage with a few real user workflows.
// Paid-provider, production and publishing commands are intentionally separate.
const suites = {
  unit: { description: 'All desktop, editor and cloud unit tests', units: /./ },
  editor: { description: 'Rich editing, navigation, search and undo', units: /^(classic-|change-case|document-|format-painter|formatting-marks|pagination|paragraph-|print-layout|regex-search|search|word-count)/,
    desktop: ['formatting-ui', 'large-search-ui', 'large-replace-ui', 'undo-scroll-ui'] },
  agent: { description: 'Writing agents, context and applying edits', units: /^(agent-|ai-editor|ai-output|editorial-|references|writing-agent|web-ai|continuation)/,
    desktop: ['editorial-ui', 'continuation-ui'] },
  grammar: { description: 'Dictionaries, offline engines and proofreading', units: /grammar|dictionary|dictionaries|proofreading|thesaurus/,
    desktop: ['offline-grammar-ui', 'grammar-exception-ui', 'offline-grammar-dialects-ui', 'neural-grammar-shutdown-ui', 'ai-grammar-ignore-ui'] },
  formats: { description: 'Office round trips, document formats and export', units: /^(native-|schema-compatibility|export-|image-|deviantart-|highlight-appearance|comments|notes|tracked-changes)/,
    desktop: ['native-save-errors-ui', 'image-import-ui', 'pdf-export'], browser: ['formats-interoperability'] },
  settings: { description: 'Preferences, shortcuts, appearance and setup', units: /^(connection-settings|desktop-backend|color-palettes|local-discovery|local-models|model-visibility|onboarding|workspace-layout)/,
    desktop: ['settings-ui', 'onboarding-ui'] },
  history: { description: 'History, checkpoints, journals and recovery', units: /^(branch-|checkpoint-|history|journal-|recovery-|story-|web-checkpoints)/,
    desktop: ['history-recovery-ui', 'branch-merge-ui', 'journal-burst-ui'] },
  web: { description: 'Hosted editor, account access, encryption and mobile', units: /^(cloud|alternate-origin|suggestions|web-)/,
    browser: ['web-development', 'web-save-order-ui'], web: ['web-account-access-ui', 'web-social-ui', 'web-cloud-ui', 'web-merge-ui', 'cloud-mobile-ui', 'web-grammar-ui', 'web-inline-grammar-ui', 'web-worker-recovery'] },
  platform: { description: 'Desktop launch, associations, fonts and bundled engines', units: /^(file-open|desktop-backend|linux-launcher|release-checksums|verified-dependency|windows-release|store-package)/,
    desktop: ['platform-desktop', 'file-open-ui'] }
};

function plan(selected, unitOnly = false) {
  const files = ['tests', 'cloud'].flatMap(dir => fs.readdirSync(path.join(root, dir))
    .filter(file => /\.test\.[cm]js$/.test(file)).sort().map(file => dir + '/' + file));
  const units = files.filter(file => selected.some(name => suites[name].units.test(path.basename(file))));
  const steps = [{ name: 'Unit tests', target: 'node', files: units }];
  if (!unitOnly) {
    for (const target of ['desktop', 'browser', 'web']) {
      const scripts = new Set(selected.flatMap(name => suites[name][target] || []));
      for (const name of scripts) steps.push({ name, target, files: ['tests/' + name + '.cjs'] });
    }
  }
  return steps;
}

function prerequisites(steps) {
  const checks = [];
  function check(name, available, help) { checks.push({ name, available: Boolean(available), ...(available ? {} : { help }) }); }
  check('Node with SQLite', process.getBuiltinModule?.('node:sqlite'), 'Use Node 24, the version exercised by CI.');
  check('Installed dependencies', fs.existsSync(path.join(root, 'node_modules/vite/package.json')), 'Run npm ci.');
  const built = name => fs.existsSync(path.resolve(root, name));
  if (steps.some(step => step.target === 'desktop')) {
    if (process.env.WRAITER_EXECUTABLE) check('Packaged desktop executable', built(process.env.WRAITER_EXECUTABLE), 'Point WRAITER_EXECUTABLE to the executable inside an unpacked build.');
    else check('Desktop frontend', built('dist/index.html'), 'Run npm run build.');
  }
  if (steps.some(step => step.files.some(file => /(?:neural-grammar|offline-grammar\.test)/.test(file)))) {
    check('Offline grammar model', built('build/neural-grammar/model.onnx'), 'Run npm run build to prepare the pinned engines.');
  }
  if (steps.some(step => step.target === 'web')) {
    const directory = process.env.WRAITER_WEB_TEST_DIST || 'dist-web';
    check('Web frontend', built(path.join(directory, 'index.html')), 'Run npm run build:web or set WRAITER_WEB_TEST_DIST to a completed build.');
  }
  return checks;
}

function invocation(step) {
  const args = [...(step.target === 'node' ? ['--test'] : []), ...step.files];
  if (step.target === 'desktop' && process.platform === 'win32') {
    return [process.env.WRAITER_TEST_PYTHON || 'python', 'tools/windows-background-test.py', ...args];
  }
  if (step.target === 'desktop' && process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    return ['xvfb-run', '-a', process.execPath, ...args];
  }
  return [process.execPath, ...args];
}

async function execute(step, json) {
  const [command, ...args] = invocation(step), start = performance.now();
  let tail = '';
  if (!json) console.log('\n' + step.name + ' (' + step.target + ')');
  const child = spawn(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const [stream, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { tail = (tail + chunk).slice(-6000); if (!json) output.write(chunk); });
  }
  const code = await new Promise(resolve => {
    child.once('error', error => { tail += '\n' + error.message; if (!json) console.error(error.message); resolve(1); });
    child.once('close', code => resolve(code ?? 1));
  });
  return { ...step, passed: code === 0, exitCode: code, durationMs: Math.round(performance.now() - start), ...(code ? { outputTail: tail } : {}) };
}

async function main() {
  const { values } = parseArgs({ options: {
    suite: { type: 'string', multiple: true }, list: { type: 'boolean' }, plan: { type: 'boolean' },
    doctor: { type: 'boolean' }, json: { type: 'boolean' }, 'unit-only': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  } });
  const catalog = Object.entries(suites).map(([name, suite]) => ({ name, description: suite.description }));
  if (values.help || values.list) {
    if (values.json) console.log(JSON.stringify({ suites: catalog }));
    else {
      console.log('npm run check -- --suite <area> [--suite <area>] [--unit-only] [--plan | --doctor] [--json]\n');
      for (const { name, description } of catalog) console.log(name.padEnd(10) + description);
    }
    return;
  }
  const selected = [...new Set(values.suite || (values.doctor ? Object.keys(suites) : ['unit']))];
  for (const name of selected) if (!Object.hasOwn(suites, name)) throw new Error('Unknown suite ' + name + '. Run with --list to see the available areas.');
  const steps = plan(selected, values['unit-only']);
  const report = { suites: selected, platform: process.platform, arch: process.arch, node: process.version };
  if (values.plan) {
    if (values.json) console.log(JSON.stringify({ ...report, steps }));
    else for (const step of steps) console.log(step.name + ' (' + step.target + ')\n  ' + step.files.join('\n  '));
    return;
  }
  const checks = prerequisites(steps);
  if (!values.json) for (const check of checks) if (values.doctor || !check.available) console.log((check.available ? 'OK  ' : 'MISSING  ') + check.name + (check.help ? ' — ' + check.help : ''));
  const ready = checks.every(check => check.available);
  if (values.doctor || !ready) {
    if (values.json) console.log(JSON.stringify({ ...report, passed: ready, prerequisites: checks }));
    if (!ready) process.exitCode = 1;
    return;
  }
  const results = [];
  for (const step of steps) results.push(await execute(step, values.json));
  const passed = results.every(result => result.passed);
  if (values.json) console.log(JSON.stringify({ ...report, passed, results }));
  else console.log('\n' + results.filter(result => result.passed).length + '/' + results.length + ' checks passed.');
  if (!passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => {
  if (process.argv.includes('--json')) console.log(JSON.stringify({ passed: false, error: error.message }));
  else console.error(error.message);
  process.exitCode = 1;
});
