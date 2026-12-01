// Repeated real edits, disconnects, tab closes and deep-link recovery on loopback.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowserProfile } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');
const { setTimeout: delay } = require('node:timers/promises');

const minutes = Number(process.argv.find(arg => arg.startsWith('--minutes='))?.slice(10) || 1);
const slowSaves = process.argv.includes('--slow-save');
assert.ok(Number.isFinite(minutes) && minutes > 0 && minutes <= 480, 'Choose a duration between 0 and 480 minutes.');
const textOf = node => node?.text || (node?.content || []).map(textOf).join('');
const manuscriptText = project => textOf(project.chapters[0].content);
async function until(read, description) {
  const end = Date.now() + 30000;
  while (Date.now() < end) { const result = await read(); if (result) return result; await delay(120); }
  throw new Error('Timed out waiting for ' + description);
}
async function recoveryRecord(page, key) {
  return page.evaluate(key => new Promise((resolve, reject) => {
    const opening = indexedDB.open('wraiter-cloud-recovery', 1);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result, tx = db.transaction('documents');
      const read = tx.objectStore('documents').get(key);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
      tx.oncomplete = () => db.close();
    };
  }), key);
}

(async () => {
  const { openDocument, unlockAccountVault } = await import('../src/cloud-vault.js');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-web-endurance-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3046), origin = 'http://127.0.0.1:' + port;
  const password = 'synthetic-recovery-2026';
  const app = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw new Error('Unexpected email'); } });
  let context, page, key, cycle = 0, closedTabs = 0, offlineEdits = 0, stalledRequests = 0;
  const errors = [], documents = [];
  try {
    await new Promise((resolve, reject) => app.server.once('error', reject).listen(port, '127.0.0.1', resolve));
    const user = app.store.createUser('recovery-soak@example.test', await hashPassword(password));
    app.store.verify(user.id);
    context = await launchBrowserProfile(path.join(data, 'browser'));
    const newPage = async () => {
      page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(30000);
    };
    const editor = () => page.getByRole('textbox', { name: 'Manuscript editor', exact: true }).first();
    const signIn = async () => {
      await page.locator('input[name=email]').fill(user.email);
      await page.locator('input[name=password]').fill(password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    };
    const reopen = async id => {
      await page.goto(origin + '/?document=' + encodeURIComponent(id));
      const passwordBox = page.locator('input[name=password]');
      await editor().or(passwordBox).first().waitFor();
      if (await passwordBox.isVisible()) {
        const unlock = page.getByRole('button', { name: 'Unlock documents', exact: true });
        if (await unlock.isVisible()) { await passwordBox.fill(password); await unlock.click(); }
        else await signIn();
      }
      await editor().waitFor();
    };
    const confirmed = async (id, text) => {
      const row = app.store.document(user.id, id);
      const cloud = await openDocument(key, user.id, id, row.sealed);
      if (manuscriptText(cloud.project) !== text) return false;
      const local = await recoveryRecord(page, user.id + ':' + id);
      if (!local?.sealed || local.pending || local.revision !== row.revision) return false;
      assert.equal(local.project, undefined);
      assert.equal(local.journal, undefined);
      const recovery = await openDocument(key, user.id, id, local.sealed);
      assert.deepEqual(recovery, cloud);
      return true;
    };
    const replaceText = async text => { await editor().click(); await editor().press('ControlOrMeta+a'); await page.keyboard.insertText(text); };
    async function closeDuringUpload(document) {
      const first = 'An upload is still pending. ' + cycle, latest = 'Written while the upload was waiting. ' + cycle;
      const row = () => app.store.document(user.id, document.id);
      let held = false, accepted = false, release, chooseOutcome;
      const path = '**/api/documents/' + document.id;
      const waitForClose = new Promise(resolve => { release = resolve; });
      const decision = new Promise(resolve => { chooseOutcome = resolve; });
      await page.route(path, async route => {
        if (route.request().method() === 'PUT') {
          const writing = await openDocument(key, user.id, document.id, route.request().postDataJSON().sealed);
          if (manuscriptText(writing.project) === first) {
            held = true;
            if (await decision) { await route.fetch(); accepted = true; }
            await waitForClose;
            await route.abort().catch(() => {});
            return;
          }
        }
        await route.continue().catch(() => {});
      });
      try {
        await replaceText(first);
        await until(() => held, 'the first cloud request to be held');
        await replaceText(latest);
        if (stalledRequests % 2) await page.evaluate(() => window.wraiter.emitCommand('save'));
        await until(async () => {
          const record = await recoveryRecord(page, user.id + ':' + document.id);
          if (!record?.pending) return false;
          return manuscriptText((await openDocument(key, user.id, document.id, record.sealed)).project) === latest;
        }, 'the second edit to reach local storage while the first upload is stalled');
        assert.equal(manuscriptText((await openDocument(key, user.id, document.id, row().sealed)).project), document.text);
        const commit = stalledRequests % 2 === 1;
        chooseOutcome(commit);
        if (commit) {
          await until(() => accepted, 'the server to accept the first edit without replying');
          assert.equal(manuscriptText((await openDocument(key, user.id, document.id, row().sealed)).project), first);
        }
        await page.close();
      } finally { chooseOutcome(false); release(); if (!page.isClosed()) await page.unroute(path); }
      await newPage(); await reopen(document.id);
      assert.equal((await editor().innerText()).trim(), latest);
      await page.evaluate(() => window.wraiter.emitCommand('save'));
      await until(() => confirmed(document.id, latest), 'the recovered edits and journal after a stalled upload');
      document.text = latest;
      closedTabs++; stalledRequests++;
    }
    await newPage();
    await page.goto(origin);
    await signIn();
    await page.getByRole('heading', { name: 'Document library' }).waitFor();
    const vault = await (await context.request.get(origin + '/api/vault')).json();
    key = await unlockAccountVault(user.id, vault.vault, password);
    const start = Date.now(), deadline = start + minutes * 60000;
    do {
      if (documents.length < 3 && cycle % 12 === 0) {
        if (cycle) await page.getByRole('button', { name: 'Library', exact: true }).first().click();
        await page.getByRole('button', { name: 'New document', exact: true }).first().click();
        await editor().waitFor();
        documents.push({ id: await page.evaluate(() => window.wraiter.currentProject().id), text: '' });
      }
      const document = documents[Math.floor(cycle / 4) % documents.length];
      if (await page.evaluate(() => window.wraiter.currentProject()?.id) !== document.id) {
        await reopen(document.id);
        assert.equal((await editor().innerText()).trim(), document.text);
      }
      if (slowSaves && cycle % 47 === 0) await closeDuringUpload(document);
      const expected = 'Synthetic draft ' + (cycle + 1) + '. Åsa wrote “the café by the sea”. 🦊';
      const offline = cycle % 3 !== 0;
      if (offline) await context.setOffline(true);
      await replaceText(expected);
      if (offline) {
        offlineEdits++;
        await until(async () => {
          const record = await recoveryRecord(page, user.id + ':' + document.id);
          if (!record?.pending) return false;
          return manuscriptText((await openDocument(key, user.id, document.id, record.sealed)).project) === expected;
        }, 'encrypted offline recovery');
        const row = app.store.document(user.id, document.id);
        assert.equal(manuscriptText((await openDocument(key, user.id, document.id, row.sealed)).project), document.text);
        if (cycle % 3 === 2) { await page.close(); closedTabs++; }
        await context.setOffline(false);
        if (cycle % 3 === 2) { await newPage(); await reopen(document.id); assert.equal((await editor().innerText()).trim(), expected); }
        await page.evaluate(() => window.wraiter.emitCommand('save'));
      }
      await until(() => confirmed(document.id, expected), 'matching cloud and recovery contents, journal and revision');
      assert.deepEqual(errors, []);
      document.text = expected; cycle++;
      if (cycle % 15 === 0) console.log(JSON.stringify({ cycles: cycle, offlineEdits, closedTabs, stalledRequests, elapsedMinutes: Math.round((Date.now() - start) / 6000) / 10 }));
    } while (Date.now() < deadline);
    console.log(JSON.stringify({ passed: true, cycles: cycle, manuscripts: documents.length, offlineEdits, closedTabs, stalledRequests, elapsedMs: Date.now() - start }));
  } finally {
    await context?.close();
    await new Promise(resolve => app.server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
