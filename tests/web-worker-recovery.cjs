const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

async function main() {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-worker-retry-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3058), origin = 'http://127.0.0.1:' + port;
  const app = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw new Error('Unexpected mail'); } });
  let browser;
  try {
    const user = app.store.createUser('worker@example.test', await hashPassword('workerpassword2026'));
    app.store.verify(user.id);
    await require('./vault-fixture.cjs').seedAccountVault(app.store, user.id, 'workerpassword2026');
    await new Promise(resolve => app.server.listen(port, '127.0.0.1', resolve));
    browser = await launchBrowser();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.workerCheck = { failures: 0, scripts: 0, replies: 0, unhandled: 0 };
      const fetchResource = window.fetch.bind(window);
      window.fetch = async (input, options) => {
        try { return await fetchResource(input, options); }
        catch (error) {
          if (String(input).includes('/offline-grammar-worker-')) window.workerCheck.failures++;
          throw error;
        }
      };
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options);
          if (!String(url).includes('/offline-grammar-worker-')) return;
          window.workerCheck.scripts++;
          this.addEventListener('error', event => {
            setTimeout(() => { if (event.cancelable && !event.defaultPrevented) window.workerCheck.unhandled++; }, 0);
          });
          this.addEventListener('message', ({ data }) => { if (data.results) window.workerCheck.replies++; });
        }
      };
    });
    await page.goto(origin);
    await page.locator('input[name=email]').fill(user.email);
    await page.locator('input[name=password]').fill('workerpassword2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'New document', exact: true }).first().click();
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.waitFor();
    await page.context().setOffline(true);
    await editor.fill('The writer wrote this line twice twice.');
    await page.waitForFunction(() => window.workerCheck.failures > 0);
    assert.equal(await page.evaluate(() => window.workerCheck.scripts), 0, 'a cold, offline script never starts an unusable Worker');
    assert.equal(await editor.innerText(), 'The writer wrote this line twice twice.');
    await page.context().setOffline(false);
    await page.waitForFunction(() => window.workerCheck.replies > 0, undefined, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.workerCheck.unhandled), 0);
    assert.deepEqual(errors, [], 'Handled worker startup failures must not escape to the page');
    console.log('The editor kept its text and resumed local grammar checks after a failed worker download.');
  } finally {
    await browser?.close();
    await new Promise(resolve => app.server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
