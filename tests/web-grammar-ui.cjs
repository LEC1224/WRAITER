// Isolated synthetic account. All traffic and model files use the local cloud server.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowserProfile } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

(async () => {
  const { grammarPackPath, grammarPackCache, grammarPackFiles } = await import('../src/web/grammar-pack-assets.js');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-browser-grammar-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3043), origin = 'http://127.0.0.1:' + port;
  const server = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw new Error('Unexpected mail'); } });
  let context, releaseDownload;
  try {
    const user = server.store.createUser('grammar@example.test', await hashPassword('syntheticpassword2026'));
    server.store.verify(user.id);
    await require('./vault-fixture.cjs').seedAccountVault(server.store, user.id, 'syntheticpassword2026');
    await new Promise(resolve => server.server.listen(port, '127.0.0.1', resolve));
    context = await launchBrowserProfile(path.join(data, 'browser'), { viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const downloads = [], pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    let mode = 'hold', started;
    const startedDownload = new Promise(resolve => { started = resolve; });
    const held = new Promise(resolve => { releaseDownload = resolve; });
    await context.route(origin + grammarPackPath + '**', async route => {
      const request = route.request(), name = new URL(request.url()).pathname.split('/').at(-1);
      downloads.push({ name, method: request.method(), body: request.postData() });
      if (mode === 'blocked') return route.abort();
      if (name !== 'model.onnx') return route.continue();
      if (mode === 'hold') { started(); await held; return route.abort().catch(() => {}); }
      if (mode === 'corrupt') return route.fulfill({ contentType: 'application/octet-stream', body: 'truncated' });
      return route.continue();
    });
    const text = '🙂 The soldiers lost there way.';
    const check = () => page.evaluate(text => window.wraiter.offlineGrammar({ language: 'en-US', texts: [text] }), text);
    const verify = results => {
      const hint = results[0].find(item => item.rule.startsWith('neural:') && item.original === 'there' && item.replacement === 'their');
      assert.ok(hint, JSON.stringify(results));
      assert.equal(text.slice(hint.from, hint.to), 'there');
    };
    const settings = () => page.evaluate(() => window.wraiter.emitCommand('settings-grammar'));
    const pack = page.getByRole('region', { name: 'Enhanced English grammar' });
    await page.goto(origin);
    await page.locator('input[name=email]').fill(user.email);
    await page.locator('input[name=password]').fill('syntheticpassword2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'New document', exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Manuscript editor' }).waitFor();
    const projectId = await page.evaluate(() => window.wraiter.currentProject().id);
    await settings();
    const slider = page.getByRole('slider', { name: 'AI grammar sensitivity' });
    assert.equal(await slider.getAttribute('aria-valuetext'), 'Normal');
    for (const [index, label] of ['Freedom writing', 'Leasured', 'Normal', 'Strict', 'Locked'].entries()) {
      await slider.press(index === 0 ? 'Home' : 'ArrowRight');
      assert.equal(await slider.getAttribute('aria-valuetext'), label);
    }
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await slider.waitFor({ state: 'hidden' });
    assert.equal(JSON.parse(server.store.userById(user.id).settings).aiGrammarLevel, 'locked');
    await settings(); await pack.getByRole('button', { name: /Download English grammar/ }).waitFor();
    assert.deepEqual(await check(), [[]]);
    assert.equal(downloads.length, 0, 'Opening a manuscript and Settings must not download the optional pack');
    await pack.getByRole('button', { name: /Download English grammar/ }).click();
    await Promise.race([startedDownload, page.waitForTimeout(30000).then(() => { throw new Error('Model download did not start'); })]);
    await pack.getByRole('button', { name: 'Cancel download' }).click();
    releaseDownload();
    await pack.getByRole('button', { name: 'Resume download' }).waitFor();
    assert.deepEqual(await check(), [[]]);
    mode = 'corrupt';
    await pack.getByRole('button', { name: 'Resume download' }).click();
    await pack.getByText(/integrity check/).waitFor();
    assert.deepEqual(await check(), [[]]);
    mode = 'normal';
    await pack.getByRole('button', { name: 'Resume download' }).click();
    await pack.getByText(/Installed on this browser/).waitFor({ timeout: 180000 });
    await pack.getByRole('button', { name: 'Remove English grammar' }).scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const output = path.join(__dirname, '../test-output/web-cloud');
    await fs.mkdir(output, { recursive: true });
    await page.screenshot({ path: path.join(output, 'mobile-english-grammar.png') });
    verify(await check());
    for (const { name } of grammarPackFiles.filter(file => file.name !== 'model.onnx')) {
      assert.equal(downloads.filter(item => item.name === name).length, 1, 'Reused verified ' + name);
    }
    const count = downloads.length;
    mode = 'blocked';
    await page.goto(origin + '/?document=' + encodeURIComponent(projectId));
    const manuscript = page.getByRole('textbox', { name: 'Manuscript editor' });
    const password = page.locator('input[name=password]');
    await manuscript.or(password).first().waitFor();
    // WebKit can decline IndexedDB storage for a non-extractable CryptoKey.
    // A validated session must retain both the document link and pack.
    if (await password.isVisible()) {
      assert.ok((await page.locator('.web-vault-card').innerText()).includes(user.email));
      await password.fill('syntheticpassword2026');
      await page.getByRole('button', { name: 'Unlock documents', exact: true }).click();
    }
    await manuscript.waitFor();
    assert.equal(await page.evaluate(() => window.wraiter.currentProject().id), projectId);
    verify(await check());
    await context.setOffline(true);
    verify(await check());
    await context.setOffline(false);
    assert.equal(downloads.length, count, 'The installed model works after reload and without network');
    await settings();
    assert.equal(await slider.getAttribute('aria-valuetext'), 'Locked');
    await pack.getByRole('button', { name: 'Remove English grammar' }).click();
    await pack.getByRole('button', { name: /Download English grammar/ }).waitFor();
    assert.equal(await page.evaluate(name => caches.has(name), grammarPackCache), false);
    assert.deepEqual(await check(), [[]]);
    assert.ok(downloads.every(item => item.method === 'GET' && item.body === null));
    assert.deepEqual(pageErrors, []);
    console.log('PASS optional English grammar download, cancellation, integrity failure, verified resume, offline inference, account reload and cache removal');
  } finally {
    releaseDownload?.();
    await context?.close();
    if (server.server.listening) await new Promise(resolve => server.server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
