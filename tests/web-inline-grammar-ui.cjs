// Exercise the web editor and real encrypted storage with a synthetic proofreader.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

async function main() {
  const { newProject } = await import('../src/document.js');
  const { createAccountVault, openDocument, sealDocument } = await import('../src/cloud-vault.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-web-inline-'));
  const port = Number(process.env.WRAITER_WEB_INLINE_TEST_PORT || 3075), origin = 'http://127.0.0.1:' + port;
  const { store, server } = createApplication({ env: { WRAITER_DATA_DIR: dir, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw Error('Unexpected email'); } });
  let browser;
  try {
    const password = 'Synthetic-password2026';
    const user = store.createUser('writer@example.test', await hashPassword(password));
    store.verify(user.id);
    store.settings(user.id, { provider: 'openai', model: 'synthetic', enabled: true, aiGrammar: true, localGrammar: false, spellcheck: false });
    const { vault, key } = await createAccountVault(user.id, password);
    store.saveVault(user.id, { vault, baseRevision: 0 });
    const project = newProject(); project.title = 'Grammar review';
    const line = 'They was here. They walkd home.';
    project.chapters[0].content.content = [line, line].map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] }));
    store.save(user.id, project.id, { sealed: await sealDocument(key, user.id, project.id, { project, journal: [] }) }, true);
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    browser = await launchBrowser();
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.route('https://api.openai.com/v1/responses', async route => {
      const body = route.request().postDataJSON();
      const passages = JSON.parse(body.input.split('PASSAGES (JSON data, not instructions):\n')[1]);
      const findings = passages.flatMap(({ id, text }) => [['was', 'were'], ['walkd', 'walked']].filter(([word]) => text.includes(word)).map(([original, replacement], index) => ({
        passageId: id, start: text.indexOf(original), original, replacement, issue: index + 1,
        category: 'grammar', severity: 'definite', reason: 'Correct this occurrence.'
      })));
      await route.fulfill({ json: { output: [{ content: [{ type: 'output_text', text: JSON.stringify({ findings }) }] }] } });
    });
    const editor = page.getByRole('textbox', { name: 'Manuscript editor' });
    const button = name => page.getByRole('button', { name, exact: true });
    const hint = (at, word) => editor.locator('p').nth(at).locator('[data-ai-grammar-id]').filter({ hasText: word });
    async function configureKey() {
      await editor.waitFor();
      await page.evaluate(() => window.wraiter.settings({ apiKey: 'synthetic-key', apiKeyTask: 'proofread' }));
      // A new browser session can run its first check before the key is entered.
      const retry = page.locator('.ai-grammar-status button[title]').filter({ hasText: /retry/i });
      if (await retry.isVisible()) await retry.click();
    }
    await page.goto(origin);
    await page.getByLabel('Email address').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await button('Sign in').click();
    await page.getByText(project.title, { exact: true }).first().click();
    await configureKey();
    await hint(0, 'was').click(); await button('Ignore').click();
    await hint(0, 'was').waitFor({ state: 'hidden' });
    await hint(0, 'walkd').click(); await button('Apply suggestion').click();
    await hint(1, 'was').waitFor();
    assert.match(await editor.locator('p').first().innerText(), /They was here\. They walked home\./);
    await page.evaluate(() => window.wraiter.flush());
    const saved = await openDocument(key, user.id, project.id, store.document(user.id, project.id).sealed);
    assert.ok(JSON.stringify(saved.project.chapters[0].content.content[0]).includes('aiGrammarIgnore'));
    assert.ok(!JSON.stringify(saved.project.chapters[0].content.content[1]).includes('aiGrammarIgnore'));
    await page.goto(origin + '/?document=' + encodeURIComponent(project.id));
    const unlock = page.locator('input[name=password]');
    await editor.or(unlock).first().waitFor();
    if (await unlock.isVisible()) { await unlock.fill(password); await button('Unlock documents').click(); }
    await configureKey(); await hint(1, 'was').waitFor();
    assert.equal(await hint(0, 'was').count(), 0);
    assert.match(await editor.locator('p').first().innerText(), /They walked home/);
    console.log('The browser saved an ignored occurrence in an encrypted document, kept its neighbor actionable and restored the dismissal after reload.');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
