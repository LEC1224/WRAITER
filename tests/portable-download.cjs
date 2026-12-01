const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

async function waitFor(check, description, milliseconds = 60000) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error(description);
}

async function launchPortable(executable, profile, file, exercise) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  await fs.rm(portFile, { force: true });
  const env = { ...process.env, WRAITER_USER_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(executable, ['--user-data-dir=' + profile, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', file], { env, windowsHide: true, stdio: 'ignore' });
  let launchError, browser, page;
  child.on('error', error => { launchError = error; });
  try {
    const endpoint = await waitFor(async () => {
      if (launchError) throw launchError;
      if (child.exitCode !== null) throw new Error('Portable launcher exited with ' + child.exitCode);
      const info = await fs.readFile(portFile, 'utf8').catch(error => {
        // Chromium can still hold an exclusive write handle when the file first appears.
        if (error.code === 'ENOENT' || error.code === 'EBUSY') return '';
        throw error;
      });
      const [port, route] = info.trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && /^\/devtools\/browser\/[a-f0-9-]+$/i.test(route)) return 'ws://127.0.0.1:' + port + route;
    }, 'The portable executable did not start its isolated editor', 120000);
    browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];
    page = context.pages()[0] || await context.waitForEvent('page');
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.getByText(/Portable manuscript/).waitFor({ timeout: 60000 });
    assert.equal(await page.evaluate(() => window.wraiter.os), 'win32');
    await exercise(page, editor);
    await page.evaluate(() => window.wraiter.finishClose());
    await waitFor(() => child.exitCode !== null, 'The portable wrapper stayed open after the editor quit');
    assert.equal(child.exitCode, 0);
  } finally {
    await browser?.close().catch(() => {});
    if (child.pid && child.exitCode === null) {
      // The portable wrapper owns its extracted Electron child and helpers.
      spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    }
  }
}

async function main() {
  assert.equal(process.platform, 'win32', 'Run the actual portable Windows executable on Windows.');
  if (!process.argv[2]) throw new Error('Pass the portable Windows release executable.');
  const executable = await fs.realpath(process.argv[2]);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-portable-'));
  const file = path.join(profile, 'Portable writing å.wraiter');
  const project = { format: 'wraiter', version: 1, id: 'portable-check', title: 'Portable manuscript',
    chapters: [{ id: 'chapter', title: 'Opening', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Portable manuscript.' }] }] } }] };
  await fs.writeFile(file, JSON.stringify(project));
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ startup: 'new', setupComplete: true, tutorialComplete: true, enabled: false }));
  await launchPortable(executable, profile, file, async (page, editor) => {
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Saved from the portable download.');
    await page.keyboard.press('Control+s');
    await waitFor(async () => (await fs.readFile(file, 'utf8')).includes('Saved from the portable download.'), 'The portable edit did not reach the named file.');
  });
  await launchPortable(executable, profile, file, async (_page, editor) => {
    await editor.getByText('Portable manuscript. Saved from the portable download.', { exact: true }).waitFor();
  });
  console.log('Portable Windows download opened, saved, quit and reopened the same named manuscript.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
