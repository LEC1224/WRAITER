const { chromium, firefox, webkit } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

function browserSettings() {
  const name = process.env.WRAITER_TEST_ENGINE || 'chromium';
  const engine = { chromium, firefox, webkit }[name];
  if (!engine) throw new Error('Choose chromium, firefox, or webkit for WRAITER_TEST_ENGINE.');
  const channel = name === 'chromium' ? process.env.WRAITER_TEST_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined) : undefined;
  return { engine, options: { headless: true, ...(channel && { channel }) } };
}

function launchBrowser(options = {}) {
  const { engine, options: defaults } = browserSettings();
  return engine.launch({ ...defaults, ...options });
}

async function launchBrowserProfile(directory, options = {}) {
  const { engine, options: defaults } = browserSettings();
  const executable = process.env.WRAITER_TEST_CHROMIUM_PATH;
  if (engine !== chromium || !executable || Object.keys(options).length) return engine.launchPersistentContext(directory, { ...defaults, ...options });

  // Large Network.requestWillBeSent messages can be corrupted on the Windows
  // anonymous debugging pipe. A fresh, loopback-only browser endpoint carries
  // the same real requests over a WebSocket for persistent-profile tests.
  await fs.mkdir(directory, { recursive: true });
  const portFile = path.join(directory, 'DevToolsActivePort');
  await fs.rm(portFile, { force: true });
  const child = spawn(executable, ['--headless', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + directory, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let launchError;
  const exited = new Promise(resolve => { child.once('exit', resolve); child.once('error', error => { launchError = error; resolve(); }); });
  try {
    let endpoint;
    const deadline = Date.now() + 45000;
    while (!endpoint && Date.now() < deadline) {
      if (launchError) throw launchError;
      if (child.exitCode !== null) throw new Error('The isolated browser exited with ' + child.exitCode);
      const state = await fs.readFile(portFile, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return ''; });
      const [port, route] = state.trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && /^\/devtools\/browser\/[a-f0-9-]+$/i.test(route)) endpoint = 'ws://127.0.0.1:' + port + route;
      else await delay(100);
    }
    if (!endpoint) throw new Error('The isolated browser did not open its debugging endpoint.');
    const browser = await chromium.connectOverCDP(endpoint), context = browser.contexts()[0];
    context.close = async () => {
      const session = await browser.newBrowserCDPSession().catch(() => null);
      await session?.send('Browser.close').catch(() => {});
      await browser.close().catch(() => {});
      await Promise.race([exited, delay(2500)]);
      if (child.exitCode === null) { child.kill(); await Promise.race([exited, delay(2500)]); }
    };
    return context;
  } catch (error) { child.kill(); throw error; }
}

module.exports = { launchBrowser, launchBrowserProfile };
