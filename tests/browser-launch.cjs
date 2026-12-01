const { chromium, firefox, webkit } = require('playwright');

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

function launchBrowserProfile(directory, options = {}) {
  const { engine, options: defaults } = browserSettings();
  return engine.launchPersistentContext(directory, { ...defaults, ...options });
}

module.exports = { launchBrowser, launchBrowserProfile };
