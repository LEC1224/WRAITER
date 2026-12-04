// Synthetic account and isolated desktop profile; no production requests or AI.
const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const service = process.env.WRAITER_CLOUD_TEST_ROOT || path.resolve(__dirname, '../cloud');
const { Store } = require(path.join(service, 'store.cjs'));
const { createApplication } = require(path.join(service, 'server.cjs'));
const auth = require(path.join(service, 'auth.cjs'));
const root = path.resolve(__dirname, '..'), output = path.join(root, 'test-output');

(async () => {
  await fs.mkdir(output, { recursive: true });
  const directory = await fs.mkdtemp(path.join(output, 'cloud-vault-desktop-')), profile = path.join(directory, 'profile');
  await fs.mkdir(profile); await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, tutorialComplete: true, enabled: false, continuous: false, localGrammar: false, aiGrammar: false, spellcheck: false, startup: 'restore' }));
  const store = new Store(path.join(directory, 'server')), user = store.createUser('vault-ui@example.test', await auth.hashPassword('synthetic123')); store.verify(user.id);
  const crypto = await import('../src/cloud-vault.js'), earlierUser = store.createUser('earlier-ui@example.test', await auth.hashPassword('synthetic123')); store.verify(earlierUser.id);
  const earlierSecret = 'earlier independent document passphrase', earlier = await crypto.createVault(earlierUser.id, earlierSecret);
  store.saveVault(earlierUser.id, { vault: earlier.vault, baseRevision: 0 });
  const earlierMarker = 'An existing encrypted beta manuscript survives automatic account access.', earlierId = 'earlier-encrypted-document';
  const earlierProject = { format: 'wraiter', version: 1, id: earlierId, title: 'Earlier encrypted manuscript', language: 'en-US', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), chapters: [{ id: 'earlier-chapter', title: 'Earlier chapter', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: earlierMarker }] }] } }], references: [], notes: '', style: '', snapshots: [], chats: [] };
  const earlierSealed = await crypto.sealDocument(earlier.key, earlierUser.id, earlierId, { project: earlierProject, journal: [] });
  store.save(earlierUser.id, earlierId, { sealed: earlierSealed }, true);
  const port = Number(process.env.WRAITER_DEVICE_TEST_PORT || 3053);
  const { server } = createApplication({ store, env: { WRAITER_ORIGIN: 'http://127.0.0.1:' + port, WRAITER_SECURE_COOKIES: '0', WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST } });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${server.address().port}`, env = { ...process.env, WRAITER_USER_DATA: profile }; delete env.ELECTRON_RUN_AS_NODE;
  const build = process.env.WRAITER_EDITOR_DIST && path.resolve(root, process.env.WRAITER_EDITOR_DIST);
  const executable = process.env.WRAITER_EXECUTABLE && path.resolve(process.env.WRAITER_EXECUTABLE);
  let app, page; const errors = [];
  async function stop() { await app?.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {}); app = null; }
  async function launch() {
    app = await _electron.launch({ ...(executable ? { executablePath: executable, args: [] } : { args: [root] }), env, timeout: 60000 });
    const page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
    if (!executable) await page.waitForURL(/\/dist\/index\.html$/, { waitUntil: 'load' });
    await app.evaluate(async ({ BrowserWindow, app }, input) => {
      const clientPath = process.getBuiltinModule('node:path').join(app.getAppPath(), 'electron/cloud-client.cjs');
      const require = process.getBuiltinModule('node:module').createRequire(clientPath);
      const { CloudClient, CLOUD_ORIGIN } = require(clientPath), originalRequest = CloudClient.prototype.request, network = globalThis.fetch;
      globalThis.__vaultTestWire = [];
      CloudClient.prototype.request = function (...args) {
        this.fetch = async (url, init) => {
          if (!url.endsWith('/auth/login')) globalThis.__vaultTestWire.push(url, init.body || '');
          return network(input.baseURL + url.slice(CLOUD_ORIGIN.length), init);
        };
        return originalRequest.apply(this, args);
      };
      // A packaged check must exercise its actual bundled UI. Source checks can
      // use the isolated Vite test build without touching dist or app sources.
      if (!app.isPackaged && input.index) await BrowserWindow.getAllWindows()[0].loadFile(input.index);
      const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus();
    }, { baseURL, index: build && path.join(build, 'index.html') });
    assert.equal(await app.evaluate(({ app }) => app.isPackaged), Boolean(executable));
    return page;
  }
  try {
    if (executable) await fs.access(executable);
    page = await launch();
    let editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true }); await editor.waitFor();
    await page.getByRole('button', { name: 'Cloud library', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'WRAITER cloud library', exact: true }); await dialog.waitFor();
    await dialog.getByLabel('Email', { exact: true }).fill(user.email); await dialog.getByLabel('Password', { exact: true }).fill('synthetic123');
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
    const recoveryKey = await require('./vault-fixture.cjs').setupPrivateVault(dialog, 'desktop private test passphrase');
    await dialog.getByRole('button', { name: 'Upload / update current manuscript', exact: true }).waitFor();
    assert.equal(store.vault(user.id).vault.version, 3); assert.ok(store.vault(user.id).vault.recovery);
    assert.equal((await page.evaluate(() => window.wraiter.cloudStatus())).vault.unlocked, true);
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
    const marker = 'A private desktop vault manuscript for the beta integration test.';
    await editor.fill(marker);
    await page.getByRole('button', { name: 'Cloud library', exact: true }).click();
    await dialog.getByRole('button', { name: 'Upload / update current manuscript', exact: true }).click();
    await dialog.getByText('Encrypted cloud copy saved. Local file saving remains separate.', { exact: true }).waitFor();
    const rows = store.list(user.id).documents; assert.equal(rows.length, 1); assert.equal(rows[0].encrypted, true);
    assert.equal(JSON.stringify(store.document(user.id, rows[0].id)).includes(marker), false);
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).click();
    await dialog.waitFor({ state: 'detached' }); assert.ok((await editor.innerText()).includes(marker));
    const wire = await app.evaluate(() => globalThis.__vaultTestWire);
    const savedAccount = await fs.readFile(path.join(profile, 'cloud-account.json'), 'utf8');
    assert.equal(savedAccount.includes('synthetic123'), false); assert.equal(savedAccount.includes(marker), false);
    await stop(); page = await launch(); editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true }); await editor.waitFor();
    await page.getByRole('button', { name: 'Cloud library', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'WRAITER cloud library', exact: true }); await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).waitFor();
    assert.equal(await dialog.getByLabel('Password', { exact: true }).count(), 0);
    assert.equal(await dialog.getByLabel('Document passphrase', { exact: true }).count(), 0);
    const status = await page.evaluate(() => window.wraiter.cloudStatus());
    assert.equal(status.vault.unlocked, true); assert.equal(Object.keys(status).some(key => /token|key|passphrase/i.test(key)), false);
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).click();
    await dialog.waitFor({ state: 'detached' }); assert.ok((await editor.innerText()).includes(marker));
    await page.getByRole('button', { name: 'Cloud library', exact: true }).click();
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).waitFor();
    const privateValues = await require('./device-approval-ui.cjs').pairDesktopAndWeb({
      dialog, user, origin: baseURL, password: 'synthetic123', marker, store, id: rows[0].id, recoveryKey
    });
    await page.screenshot({ path: path.join(directory, 'encrypted-cloud-library.png') });
    await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    await assert.rejects(fs.access(path.join(profile, 'cloud-account.json'))); assert.equal((await page.evaluate(() => window.wraiter.cloudStatus())).connected, false);

    // Only earlier beta accounts see the one-time conversion form.
    await dialog.getByLabel('Email', { exact: true }).fill(earlierUser.email); await dialog.getByLabel('Password', { exact: true }).fill('synthetic123');
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
    await dialog.getByRole('heading', { name: 'Unlock documents', exact: true }).waitFor();
    await dialog.getByLabel('Document passphrase', { exact: true }).fill(earlierSecret);
    await dialog.getByRole('button', { name: 'Unlock documents', exact: true }).click();
    await dialog.getByRole('button', { name: 'Upload / update current manuscript', exact: true }).waitFor();
    await dialog.getByText('Document access', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Upgrade document protection' }).click();
    await dialog.getByLabel('New document passphrase', { exact: true }).fill('a new separate test phrase');
    await dialog.getByLabel('Confirm document passphrase').fill('a new separate test phrase');
    await dialog.getByRole('button', { name: 'Save document passphrase' }).click();
    await dialog.getByRole('button', { name: 'Set a new document passphrase' }).waitFor();
    assert.equal(store.vault(earlierUser.id).vault.version, 3); assert.deepEqual(store.vault(earlierUser.id).vault.recovery, earlier.vault.recovery);
    assert.deepEqual(store.document(earlierUser.id, earlierId).sealed, earlierSealed);
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).click();
    await dialog.waitFor({ state: 'detached' }); assert.ok((await editor.innerText()).includes(earlierMarker));
    await page.getByRole('button', { name: 'Cloud library', exact: true }).click();
    await dialog.getByRole('button', { name: 'Open local copy', exact: true }).waitFor();
    wire.push(...await app.evaluate(() => globalThis.__vaultTestWire));
    assert.ok(privateValues.every(secret => wire.every(item => !item.includes(secret))));
    assert.equal(wire.some(text => text.includes(recoveryKey) || text.includes('a new separate test phrase') || text.includes('desktop private test passphrase') || text.includes(earlierSecret) || text.includes(earlier.recoveryKey) || text.includes(marker) || text.includes(earlierMarker)), false);
    await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).waitFor(); await assert.rejects(fs.access(path.join(profile, 'cloud-account.json')));
    await require('./cloud-storage-ui.cjs').checkStorageChoice({ dialog, store, origin:baseURL, passwordHash:user.password_hash, marker:earlierMarker });
    assert.deepEqual(errors, []);
    const report = { directory, executable: executable || null, packaged: await app.evaluate(({ app }) => app.isPackaged), version: await app.evaluate(({ app }) => app.getVersion()), checks: ['Private vault creation shows the recovery key before committing the new passphrase.', 'Upload sends encrypted content; opening decrypts into a separate local draft.', 'Restart restores the OS-protected device key and opens encrypted documents without another prompt.', 'Explicit legacy upgrade preserves recovery, history and document ciphertext.', 'Desktop approves a browser by QR image; the recovered browser resets the passphrase and approves desktop by code.', 'Device codes, recovery key, document key and manuscript are absent from API URLs and request bodies.', 'Sign-out removes saved device credentials and locks the vault.', 'Desktop opts out, uploads only on request, and opens an edited web document after both storage conversions. Web sign-in, save, ZIP export and recovery work in the selected mode.'], errors };
    await fs.writeFile(path.join(output, 'cloud-vault-desktop-ui-report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
  } catch (error) { await page?.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {}); throw error; }
  finally { await stop(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); store.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
