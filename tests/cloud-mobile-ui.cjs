// Synthetic account, cloud documents and provider responses only. No paid AI.
const assert = require('node:assert/strict');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const http = require('node:http');
const fs = require('node:fs/promises');
const { defaults } = require('../electron/preferences.cjs');
const { typingReplacements } = require('../src/settings-catalog.js');

(async () => {
  const { newProject } = await import('../src/document.js');
  const { createAccountVault, sealDocument, openDocument } = await import('../src/cloud-vault.js');
  const userId = 'synthetic-user', password = 'syntheticpassword2026', { key, vault } = await createAccountVault(userId, password);
  const project = newProject(); project.title = 'Mobile cloud test'; project.chapters[0].content.content[0].content = [{ type: 'text', text: 'A quiet morning.' }];
  let saved = { id: 'cloud1', sealed: await sealDocument(key, userId, 'cloud1', { project, journal: [] }), revision: 1 }, aiRequests = [], hostAIRequests = [];
  const directory = path.resolve(__dirname, '..', process.env.WRAITER_WEB_TEST_DIST || 'dist-web');
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const target = path.resolve(directory, pathname === '/' ? 'index.html' : '.' + pathname);
      if (!target.startsWith(directory + path.sep)) { res.writeHead(404); return res.end(); }
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' }[path.extname(target)] || 'application/octet-stream';
      res.setHeader('Content-Type', mime); res.end(await fs.readFile(target));
    } catch { res.writeHead(404); res.end(); }
  });
  let browser, rejectSettings = false;
  const settingsWrites = [];
  const legacySettings = { ...defaults, smartPunctuation: true };
  for (const { id } of typingReplacements) delete legacySettings[id];
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = await launchBrowser({ timeout: 20000 });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(15000); const failures = []; page.on('pageerror', error => { failures.push(error.message); console.log('page error:', error.message); });
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url()), method = route.request().method(); let result;
      if (url.pathname === '/api/auth/me' || url.pathname === '/api/auth/login') result = { sessionCacheTag: 'synthetic-session-tag', user: { id: userId, email: 'mobile@example.test', verified: true }, usedBytes: 500, quotaBytes: 1000000000, settings: { ...legacySettings, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'synthetic', enabled: true, taskProfiles: {}, setupComplete: true, tutorialComplete: true } };
      else if (url.pathname === '/api/vault') result = { vault, revision: 1, legacyDocuments: 0 };
      else if (url.pathname === '/api/documents' && method === 'GET') result = { documents: [{ id: 'cloud1', encrypted: true, metadata: saved.sealed.metadata, updatedAt: project.updatedAt, revision: saved.revision, bytes: 500 }], usedBytes: 500, quotaBytes: 1000000000 };
      else if (url.pathname === '/api/documents/cloud1' && method === 'GET') result = saved;
      else if (url.pathname.startsWith('/api/documents') && ['POST', 'PUT'].includes(method)) { const incoming = route.request().postDataJSON(); assert.ok(incoming.sealed && !incoming.project && !incoming.journal); assert.doesNotMatch(JSON.stringify(incoming), /quiet morning|bird began|Mobile cloud/); saved = { ...incoming, revision: saved.revision + 1 }; result = { id: 'cloud1', revision: saved.revision, bytes: 600, updatedAt: new Date().toISOString() }; }
      else if (url.pathname === '/api/settings') {
        const proposed = route.request().postDataJSON();
        settingsWrites.push(proposed);
        if (rejectSettings) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic settings failure' }) });
        result = { settings: proposed };
      }
      else if (url.pathname.startsWith('/api/ai')) { hostAIRequests.push(url.pathname); return route.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ error: 'Use direct browser inference.' }) }); }
      else result = {};
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
    });
    await page.route('https://api.openai.com/v1/models', route => route.fulfill({ json: { data: [{ id: 'synthetic-cloud' }] } }));
    await page.route('https://api.openai.com/v1/responses', async route => { aiRequests.push({ body: route.request().postDataJSON(), headers: route.request().headers() }); await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ output: [{ content: [{ type: 'output_text', text: 'A bird began to sing.' }] }] }) }); });
    await page.goto(`http://127.0.0.1:${server.address().port}/web.html`, { timeout: 20000, waitUntil: 'domcontentloaded' });
    await page.getByLabel('Remember document access on this device').check();
    await page.locator('input[name=password]').fill(password); await page.getByRole('button', { name: 'Unlock documents', exact: true }).click();
    console.log('page loaded'); await page.locator('.web-doc-open').filter({ hasText: 'Mobile cloud test' }).click(); console.log('document opened');
    const editor = page.locator('.manuscript[contenteditable="true"]'); await editor.waitFor();
    const toolbar = page.getByRole('toolbar', { name: 'Quick writing tools' }); await toolbar.waitFor(); console.log('mobile bar ready');
    assert.equal(await page.locator('.writer-toolbar').isVisible(), false, 'formatting starts collapsed');
    assert.equal(await page.locator('.sidebar').count(), 0, 'chapters start closed');
    // A breakpoint may temporarily close mobile drawers; it must preserve the
    // desktop layout, including panels deliberately hidden by the writer.
    const navigation = page.getByRole('navigation', { name: 'Writing controls' });
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.locator('.sidebar').waitFor();
    assert.equal(await page.locator('.writer-toolbar').isVisible(), true, 'desktop formatting returns');
    await page.locator('[data-chapter-id]').first().click({ button: 'right' });
    const chapterMenu = page.getByRole('menu', { name: 'Manuscript commands' });
    await chapterMenu.getByRole('menuitem', { name: 'Rename', exact: true }).waitFor();
    assert.equal(await chapterMenu.getByRole('menuitem', { name: 'Duplicate', exact: true }).isEnabled(), true);
    await page.keyboard.press('Escape');
    await editor.locator('p').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Select all', exact: true }).click();
    assert.match(await editor.evaluate(element => element.editor.state.doc.textBetween(element.editor.state.selection.from, element.editor.state.selection.to)), /A quiet morning/);
    await editor.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Copy', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await editor.press('ArrowRight');
    const originalContent = await editor.evaluate(element => element.editor.getJSON());
    await editor.evaluate(element => element.editor.commands.focus('end'));
    await editor.press('Enter');
    await page.keyboard.insertText('They is ready. We is here. I is tired.');
    const agreement = editor.locator('.local-grammar-hint').filter({ hasText: /^is$/ });
    await agreement.nth(2).waitFor({ timeout: 60000 });
    await agreement.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to dictionary', exact: true }).click();
    await page.waitForFunction(() => {
      const element = document.querySelector('.manuscript[contenteditable=true]');
      const state = element.editor.state;
      const grammar = state.plugins.find(plugin => plugin.key.startsWith('localGrammar$'))?.getState(state);
      const hints = [...element.querySelectorAll('.local-grammar-hint')].map(mark => grammar?.hints.find(hint => hint.id === mark.dataset.localGrammarId));
      const remaining = hints.filter(hint => hint?.replacement === 'are');
      return hints.some(hint => hint?.replacement === 'am') && remaining.length === 1 &&
        state.doc.textBetween(Math.max(0, remaining[0].from - 3), remaining[0].from) === 'We ';
    });
    const dictionary = await page.evaluate(id => localStorage.getItem('wraiter-grammar-exceptions:' + id), userId);
    assert.ok(dictionary && !dictionary.includes('They is ready'));
    await editor.evaluate((element, content) => element.editor.commands.setContent(content), originalContent);

    await page.locator('.sidebar').getByRole('button', { name: 'Notes & voice', exact: true }).click();
    await page.locator('.inspector .notes-panel').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.sidebar').waitFor({ state: 'detached' });
    await page.locator('.inspector').waitFor({ state: 'detached' });
    await navigation.getByRole('button', { name: 'Chapters', exact: true }).click();
    await page.locator('.sidebar').waitFor();
    await navigation.getByRole('button', { name: 'Assistant', exact: true }).click();
    await page.locator('.sidebar').waitFor({ state: 'detached' });
    await page.locator('.inspector .chat-session-bar').waitFor();
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.locator('.sidebar').waitFor();
    await page.locator('.inspector .notes-panel').waitFor();
    assert.equal(await page.locator('.inspector .chat-session-bar').count(), 0, 'desktop inspector selection returns after mobile drawer use');
    await fs.mkdir(path.join(__dirname, '../test-output/web-cloud'), { recursive: true });
    await page.screenshot({ path: path.join(__dirname, '../test-output/web-cloud/editor-desktop-restored.png'), fullPage: true });
    await page.getByRole('button', { name: 'Toggle manuscript sidebar', exact: true }).click();
    await page.getByRole('button', { name: 'Close side panel', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await navigation.getByRole('button', { name: 'Format', exact: true }).click();
    assert.equal(await page.locator('.writer-toolbar').isVisible(), true, 'mobile formatting can be expanded');
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.locator('.mobile-tools-open').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.sidebar').count(), 0, 'intentionally closed desktop sidebar stays closed');
    assert.equal(await page.locator('.inspector').count(), 0, 'intentionally closed desktop inspector stays closed');
    assert.equal(await page.locator('.writer-toolbar').isVisible(), true, 'desktop toolbar returns independently of mobile formatting');
    await page.getByRole('button', { name: 'Toggle manuscript sidebar', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.sidebar').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.writer-toolbar').isVisible(), false, 'mobile formatting starts collapsed on the next visit');
    await editor.click(); await page.keyboard.press('Control+End');
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click(); await page.keyboard.insertText(' Bold words.');
    assert.match(await editor.innerHTML(), /<strong[^>]*> Bold words\.<\/strong>/);
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
    await toolbar.getByRole('button', { name: 'Italic', exact: true }).click(); await page.keyboard.insertText(' Italic words.');
    assert.match(await editor.innerHTML(), /<em[^>]*> Italic words\.<\/em>/);
    await toolbar.getByRole('button', { name: 'Italic', exact: true }).click();
    await page.evaluate(() => window.wraiter.settings({ apiKey: 'synthetic-test-key', apiKeyTask: 'continue' }));
    const writesBefore = settingsWrites.length;
    rejectSettings = true;
    await assert.rejects(page.evaluate(() => window.wraiter.settings({ goal: 3181, credentialEdits: [{ task: 'continue', apiKey: 'discarded-fixture-key' }] })), /Synthetic settings failure/);
    rejectSettings = false;
    assert.equal(settingsWrites.length, writesBefore + 1);
    assert.doesNotMatch(JSON.stringify(settingsWrites), /discarded-fixture-key|synthetic-test-key|credentialEdits/);
    assert.notEqual((await page.evaluate(() => window.wraiter.boot())).prefs.goal, 3181);

    console.log('formatted'); await toolbar.getByRole('button', { name: 'AI suggestion (Tab)' }).click();
    await toolbar.getByRole('button', { name: 'Accept AI suggestion (Tab)' }).waitFor();
    assert.equal(aiRequests.length, 1); assert.match(aiRequests[0].body.input, /A quiet morning/); assert.equal(aiRequests[0].body.store, false);
    assert.equal(aiRequests[0].headers.authorization, 'Bearer synthetic-test-key'); assert.deepEqual(hostAIRequests, []);
    await toolbar.getByRole('button', { name: 'Accept AI suggestion (Tab)' }).click();
    assert.match(await editor.textContent(), /A bird began to sing\./);
    await page.evaluate(() => { Object.defineProperty(window.visualViewport, 'height', { value: 420, configurable: true }); window.visualViewport.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(75); const bounds = await toolbar.boundingBox(); assert.ok(bounds.y + bounds.height <= 421 && bounds.y >= 360, 'quick bar follows keyboard viewport');
    console.log('AI accepted and viewport checked'); await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const commandSearch = page.getByRole('searchbox', { name: 'Find a command' });
    await commandSearch.fill('not a command 0912');
    await page.getByText('No matching commands', { exact: true }).waitFor();
    await commandSearch.press('Escape');
    await page.getByRole('combobox', { name: 'Menu category' }).selectOption('Settings');
    const connections = page.getByRole('button', { name: 'Connections', exact: true });
    await connections.focus();
    await page.evaluate(() => {
      const request = window.requestAnimationFrame, queued = [];
      window.requestAnimationFrame = callback => queued.push(callback);
      window.resumeTestFrames = () => { window.requestAnimationFrame = request; queued.forEach(callback => request(callback)); delete window.resumeTestFrames; };
    });
    try {
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[role="dialog"][aria-label="Settings"]'), null, { polling: 50, timeout: 5000 });
    } finally { await page.evaluate(() => window.resumeTestFrames()); }
    await page.getByRole('combobox', { name: 'Autocomplete provider' }).waitFor();
    assert.deepEqual(await page.getByRole('combobox', { name: 'Autocomplete provider' }).locator('option').evaluateAll(options => options.map(option => option.value)), ['openai', 'anthropic', 'compatible']);
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    const category = settings.getByRole('combobox', { name: 'Settings category' });
    assert.equal(await category.isVisible(), true);
    assert.equal(await category.locator('option[value="local"],option[value="logging"]').count(), 0);
    const search = settings.getByRole('searchbox', { name: 'Search settings' });
    await category.focus();
    const findModifier = await page.evaluate(() => /^(Mac|iPhone|iPad)/i.test(navigator.platform) ? 'Meta' : 'Control');
    await page.keyboard.press(findModifier + '+f');
    assert.ok(await search.evaluate(element => element === document.activeElement));
    await search.fill('em dashes');
    await settings.getByRole('button', { name: 'Em dashes Typing' }).click();
    assert.equal(await category.inputValue(), 'typing');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'setting-smartEmDashes');
    const emDashes = settings.getByRole('checkbox', { name: 'Em dashes', exact: true });
    assert.ok(await emDashes.isChecked());
    assert.equal(await settings.getByRole('checkbox', { name: 'En dashes', exact: true }).isChecked(), false);
    await emDashes.uncheck();
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    const keep = settings.getByRole('button', { name: 'Keep editing' });
    await keep.waitFor();
    assert.ok(await settings.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    await keep.click();
    assert.ok(await settings.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    await settings.screenshot({ path: path.resolve(__dirname, '../test-output/mobile-settings-typing.png') });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal((await page.evaluate(() => window.wraiter.boot())).prefs.smartEmDashes, true);
    await page.evaluate(() => window.wraiter.emitCommand('settings-typing'));
    await emDashes.uncheck();
    await settings.getByRole('button', { name: 'Save settings', exact: true }).click();
    await settings.waitFor({ state: 'hidden' });
    const savedTyping = settingsWrites.at(-1);
    assert.deepEqual([savedTyping.smartQuotes, savedTyping.smartEllipses, savedTyping.smartEmDashes], [true, true, false]);
    assert.ok(!Object.hasOwn(savedTyping, 'smartPunctuation'));
    await page.getByRole('navigation', { name: 'Writing controls' }).getByRole('button', { name: 'Library', exact: true }).click();
    await page.getByRole('heading', { name: 'Document library', exact: true }).waitFor();
    assert.match(JSON.stringify((await openDocument(key, userId, 'cloud1', saved.sealed)).project), /A bird began to sing/);
    await page.goto(`http://127.0.0.1:${server.address().port}/?document=cloud1`);
    await editor.waitFor();
    assert.match(await editor.textContent(), /A bird began to sing/);
    assert.deepEqual(failures, []); console.log('PASS mobile editor: desktop/mobile panel restoration, compact layout, selection-safe formatting, AI Tab preview/accept, keyboard toolbar positioning, cloud-only providers, save before library.');
  } finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
