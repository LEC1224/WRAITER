const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

async function main() {
  const { createServer } = await import('vite');
  const { openDocument, unlockAccountVault } = await import('../src/cloud-vault.js');
  const root = path.resolve(__dirname, '..');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-development-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3047), origin = 'http://127.0.0.1:' + port;
  const password = 'synthetic-development-2026', text = 'Saved through the development server.';
  const backend = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0' },
    sendMail: async () => { throw new Error('Unexpected development test email'); } });
  let vite, browser;
  try {
    await new Promise((resolve, reject) => backend.server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const user = backend.store.createUser('development@example.test', await hashPassword(password));
    backend.store.verify(user.id);
    await require('./vault-fixture.cjs').seedAccountVault(backend.store, user.id, password);
    const upstream = 'http://127.0.0.1:' + backend.server.address().port;
    vite = await createServer({ root, configFile: path.join(root, 'vite.web.config.js'),
      cacheDir: path.join(data, 'vite'), logLevel: 'error', server: { port, proxy: { '/api': upstream, '/admin': upstream } } });
    await vite.listen();
    browser = await launchBrowser();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.locator('input[name=email]').fill(user.email);
    await page.locator('input[name=password]').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Document library' }).waitFor();
    await page.getByRole('button', { name: 'New document', exact: true }).first().click();
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.fill(text);
    const id = await page.evaluate(() => window.wraiter.currentProject().id);
    await page.getByRole('button', { name: 'Library', exact: true }).first().click();
    await page.getByRole('heading', { name: 'Document library' }).waitFor();
    const key = await unlockAccountVault(user.id, backend.store.vault(user.id).vault, password);
    const stored = await openDocument(key, user.id, id, backend.store.document(user.id, id).sealed);
    assert.ok(stored.journal.length);
    assert.equal(stored.project.chapters[0].content.content[0].content[0].text, text);
    await page.goto(origin + '/?document=' + encodeURIComponent(id));
    await editor.getByText(text, { exact: true }).waitFor();
    const reset = await page.request.get(origin + '/reset');
    assert.match(await reset.text(), /src\/web\/main\.jsx/);
    const privacy = await page.request.get(origin + '/privacy.html');
    assert.match(await privacy.text(), /<h1>Your writing and your data<\/h1>/);
    assert.deepEqual(errors, []);
    console.log('PASS development URL, login, shared writing modules, proxy save, deep link and account routes');
  } finally {
    await browser?.close();
    await vite?.close();
    await new Promise(resolve => backend.server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
