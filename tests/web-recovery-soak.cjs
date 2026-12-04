// Repeated real edits, disconnects, tab closes and deep-link recovery on loopback.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowserProfile } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');
const { setTimeout: delay } = require('node:timers/promises');
const { ServerResponse } = require('node:http');
const { createHash } = require('node:crypto');

const minutes = Number(process.argv.find(arg => arg.startsWith('--minutes='))?.slice(10) || 1);
const slowSaves = process.argv.includes('--slow-save');
const largeDocuments = process.argv.includes('--large-documents');
const privateNotes = largeDocuments ? 'Long private notes. '.repeat(65536) : '';
assert.ok(Number.isFinite(minutes) && minutes > 0 && minutes <= 480, 'Choose a duration between 0 and 480 minutes.');
const textOf = node => node?.text || (node?.content || []).map(textOf).join('');
const manuscriptText = project => textOf(project.chapters[0].content);
async function until(read, description) {
  const end = Date.now() + 30000;
  while (Date.now() < end) { const result = await read(); if (result) return result; await delay(120); }
  throw new Error('Timed out waiting for ' + description);
}
async function recoveryProof(page, userId, id, rawKey) {
  return page.evaluate(async ({ userId, id, rawKey }) => {
    const record = await new Promise((resolve, reject) => {
      const opening = indexedDB.open('wraiter-cloud-recovery', 1);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result, tx = db.transaction('documents');
        const read = tx.objectStore('documents').get(userId + ':' + id);
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
        tx.oncomplete = () => db.close();
      };
    });
    if (!record?.sealed) return null;
    // Verify the exact bytes in IndexedDB. Only the digest and a short synthetic
    // paragraph cross the automation protocol, even for multi-megabyte drafts.
    const aes = await crypto.subtle.importKey('raw', new Uint8Array(rawKey), 'AES-GCM', false, ['decrypt']);
    const bytes = text => Uint8Array.fromBase64 ? Uint8Array.fromBase64(text) : Uint8Array.from(atob(text), c => c.charCodeAt(0));
    const decrypt = (box, purpose) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv),
      additionalData: new TextEncoder().encode(JSON.stringify(['WRAITER-CLOUD', record.sealed.version, purpose, userId, id])) }, aes, bytes(box.ciphertext));
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const meta = JSON.parse(decoder.decode(await decrypt(record.sealed.metadata, 'document-metadata')));
    const raw = await decrypt(record.sealed.payload, 'document-payload');
    const { project, journal } = JSON.parse(decoder.decode(raw));
    if (meta.title !== project.title || !Array.isArray(journal)) throw new Error('Invalid authenticated recovery content.');
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)), b => b.toString(16).padStart(2, '0')).join('');
    const textOf = node => node?.text || (node?.content || []).map(textOf).join('');
    return { text: textOf(project.chapters[0].content), digest, pending: record.pending, revision: record.revision,
      plaintextPresent: 'project' in record || 'journal' in record };
  }, { userId, id, rawKey });
}

(async () => {
  const { openDocument, sealDocument, unlockAccountVault } = await import('../src/cloud-vault.js');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-web-endurance-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3046), origin = 'http://127.0.0.1:' + port;
  const password = 'synthetic-recovery-2026';
  const app = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw new Error('Unexpected email'); } });
  let context, page, key, rawKey, cycle = 0, closedTabs = 0, offlineEdits = 0, stalledRequests = 0;
  // Hold a real request on loopback. Browser debugging protocols can truncate
  // large intercepted bodies before the test ever sees the encrypted envelope.
  const [handleRequest] = app.server.listeners('request');
  let holdUpload;
  app.server.removeListener('request', handleRequest);
  app.server.on('request', (request, response) => {
    if (holdUpload && request.method === 'PUT' && request.url === holdUpload.path) {
      holdUpload.capture(request, response);
      holdUpload = null;
    } else handleRequest(request, response);
  });
  const errors = [], documents = [];
  try {
    await new Promise((resolve, reject) => app.server.once('error', reject).listen(port, '127.0.0.1', resolve));
    const user = app.store.createUser('recovery-soak@example.test', await hashPassword(password));
    app.store.verify(user.id);
    await require('./vault-fixture.cjs').seedAccountVault(app.store, user.id, password);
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
      if (largeDocuments) assert.equal(cloud.project.notes, privateNotes, 'all private notes survived the save');
      const local = await recoveryProof(page, user.id, id, rawKey);
      if (!local || local.pending || local.revision !== row.revision) return false;
      assert.equal(local.plaintextPresent, false);
      assert.equal(local.digest, createHash('sha256').update(JSON.stringify(cloud)).digest('hex'), 'browser and server contain the same project and journal');
      return true;
    };
    const replaceText = async text => { await editor().click(); await editor().press('ControlOrMeta+a'); await page.keyboard.insertText(text); };
    async function closeDuringUpload(document) {
      const first = 'An upload is still pending. ' + cycle, latest = 'Written while the upload was waiting. ' + cycle;
      const row = () => app.store.document(user.id, document.id);
      let held;
      holdUpload = { path: '/api/documents/' + document.id, capture(request, response) { held = { request, response }; } };
      try {
        await replaceText(first);
        await until(() => held, 'the first cloud request to be held');
        await replaceText(latest);
        if (stalledRequests % 2) await page.evaluate(() => window.wraiter.emitCommand('save'));
        await until(async () => {
          const record = await recoveryProof(page, user.id, document.id, rawKey);
          return record?.pending && record.text === latest;
        }, 'the second edit to reach local storage while the first upload is stalled');
        assert.equal(manuscriptText((await openDocument(key, user.id, document.id, row().sealed)).project), document.text);
        const commit = stalledRequests % 2 === 1;
        if (commit) {
          // Run normal authentication, validation and storage. The response has
          // no browser socket, reproducing a lost reply after a successful save.
          const lost = new ServerResponse(held.request);
          try { await handleRequest(held.request, lost); } finally { lost.destroy(); }
          assert.equal(lost.statusCode, 200);
          assert.equal(manuscriptText((await openDocument(key, user.id, document.id, row().sealed)).project), first);
        }
        await page.close();
      } finally { holdUpload = null; held?.response.destroy(); }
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
    rawKey = Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
    if (largeDocuments) {
      const { newProject } = await import('../src/document.js');
      for (let i = 0; i < 3; i++) {
        const project = newProject();
        project.notes = privateNotes;
        const sealed = await sealDocument(key, user.id, project.id, { project, journal: [] });
        app.store.save(user.id, project.id, { sealed }, true);
        documents.push({ id: project.id, text: manuscriptText(project) });
      }
      await reopen(documents[0].id);
    }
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
          const record = await recoveryProof(page, user.id, document.id, rawKey);
          return record?.pending && record.text === expected;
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
    await fs.rm(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
