// Real WebCrypto and IndexedDB with controlled document responses on loopback.
const assert = require('node:assert/strict');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');

(async () => {
  const { build } = await import('vite');
  const root = path.resolve(process.env.WRAITER_TEST_SOURCE_ROOT || path.join(__dirname, '..'));
  const input = Object.fromEntries(Object.entries({ adapter: 'web/adapter', recovery: 'web/recovery', vault: 'cloud-vault', document: 'document' })
    .map(([name, source]) => [name, path.join(root, 'src', source + '.js')]));
  const bundle = await build({ root, configFile: false, publicDir: false, logLevel: 'error', build: {
    write: false, minify: false, commonjsOptions: { include: [/node_modules/, /electron/], transformMixedEsModules: true },
    rollupOptions: { input, preserveEntrySignatures: 'strict', output: { entryFileNames: '[name].js' } }
  } });
  const assets = new Map(bundle.output.map(item => ['/' + item.fileName, item.code || item.source]));
  const server = require('node:http').createServer((req, res) => {
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Document saves</title>'); }
    else if (assets.has(req.url)) { res.setHeader('content-type', 'text/javascript'); res.end(assets.get(req.url)); }
    else { res.writeHead(404); res.end(); }
  });
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const results = await page.evaluate(async () => {
      const { createBrowserAdapter } = await import('/adapter.js');
      const { readRecovery, listRecovery, discardRecovery } = await import('/recovery.js');
      const { sealDocument, openDocument } = await import('/vault.js');
      const { newProject } = await import('/document.js');
      const user = { id: 'synthetic-save-order' };
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const remote = new Map(), delayed = [], adapters = [];
      let pause = false, offline = false, loseResponse = false, encryptions = 0;
      const originalFetch = window.fetch, originalEncrypt = SubtleCrypto.prototype.encrypt;
      SubtleCrypto.prototype.encrypt = function (algorithm, key, data) {
        if (new TextDecoder().decode(algorithm.additionalData).includes('document-payload')) encryptions++;
        return originalEncrypt.call(this, algorithm, key, data);
      };
      window.fetch = async (url, options) => {
        if (typeof url !== 'string' || !url.startsWith('/api/documents')) return originalFetch(url, options);
        const body = options.body ? JSON.parse(options.body) : null;
        const id = url.split('/')[3] || body?.id;
        if (offline) throw new Error('Simulated disconnection');
        if (options.method === 'GET') return remote.has(id) ? Response.json(remote.get(id)) : Response.json({ error: 'Document unavailable' }, { status: 404 });
        if (pause) await new Promise(resolve => delayed.push(resolve));
        const previous = remote.get(id);
        if (previous && body.baseRevision !== previous.revision) return Response.json({ error: 'Conflict' }, { status: 409 });
        const next = { id, revision: (previous?.revision || 0) + 1, sealed: body.sealed };
        remote.set(id, next);
        if (loseResponse) { loseResponse = false; throw new Error('Connection closed after commit'); }
        return Response.json({ id, revision: next.revision });
      };
      const adapter = () => { const api = createBrowserAdapter({ user, vaultKey: key }); adapters.push(api); return api; };
      const make = async (api, id) => { const p = { ...newProject(), id }; await api.newProject(p); return p; };
      const local = id => readRecovery(user.id, id, key);
      const confirmed = async id => (await openDocument(key, user.id, id, remote.get(id).sealed)).project;
      async function wait(until) {
        const end = Date.now() + 8000;
        while (Date.now() < end) { const result = await until(); if (result) return result; await new Promise(resolve => setTimeout(resolve, 15)); }
        throw new Error('Timed out waiting for an ordered save.');
      }
      const result = {};
      try {
        const api = adapter(), first = await make(api, 'first'), second = await make(api, 'second');
        encryptions = 0;
        await api.save({ ...first, title: 'Confirmed' });
        result.encryptionsPerSave = encryptions;
        result.sameEnvelope = (await local(first.id)).sealed.payload.iv === remote.get(first.id).sealed.payload.iv;
        pause = true;
        const older = api.autosave({ ...first, title: 'Older' }, null, [{ sequence: 1, text: 'one' }]);
        await wait(() => delayed.length === 1);
        const newer = api.autosave({ ...first, title: 'Newer' }, null, [{ sequence: 2, text: 'two' }]);
        await wait(async () => (await local(first.id))?.project.title === 'Newer');
        delayed.shift()(); await older; await wait(() => delayed.length === 1);
        const intermediate = await local(first.id);
        result.olderAcknowledgement = [intermediate.pending, intermediate.project.title, intermediate.revision === remote.get(first.id).revision, intermediate.journal.length];
        pause = false; delayed.shift()(); await newer;
        const final = await local(first.id);
        result.completed = [final.pending, final.project.title, final.journal.length, (await confirmed(first.id)).title];
        await api.autosave({ ...first, title: 'Invalid journal' }, null, [{ sequence: 3 }, { sequence: 9 }]).catch(() => {});
        result.rejectedBatch = [(await api.loadEditHistory(first.id)).totalEvents, (await confirmed(first.id)).title];
        offline = true;
        await Promise.allSettled([api.save({ ...first, title: 'Offline first' }), api.save({ ...second, title: 'Offline second' })]);
        offline = false;
        try { await api.flush(); } catch {}
        result.retry = [(await confirmed(first.id)).title, (await confirmed(second.id)).title];

        const a = adapter(), b = adapter(), shared = await make(a, 'shared');
        await b.selectDocument(shared.id);
        pause = true;
        const aWrite = a.save({ ...shared, title: 'Writer A' });
        await wait(() => delayed.length === 1);
        const aListing = (await listRecovery(user.id, key)).find(r => r.project.title === 'Writer A');
        offline = true;
        await b.save({ ...shared, title: 'Writer B' }).catch(() => {});
        const both = await listRecovery(user.id, key);
        result.overlappingDrafts = both.filter(r => r.project.id === shared.id).map(r => r.project.title).sort();
        offline = false; pause = false; delayed.shift()(); await aWrite;
        await b.flush().catch(() => {});
        const remaining = await listRecovery(user.id, key);
        result.foreignAcknowledgement = [(await confirmed(shared.id)).title, ...remaining.filter(r => r.project.id === shared.id).map(r => r.project.title).sort()];
        result.staleDiscard = await discardRecovery(user.id, aListing);
        const other = remaining.find(r => r.project.title === 'Writer B');
        if (other) { await discardRecovery(user.id, other); result.discard = (await listRecovery(user.id, key)).filter(r => r.project.id === shared.id).length; }

        // Legacy imports may use a different cloud row ID and manuscript ID.
        const legacy = { ...newProject(), id: 'original-project' }, id = 'legacy-cloud-row';
        remote.set(id, { id, revision: 1, sealed: await sealDocument(key, user.id, id, { project: legacy, journal: [] }) });
        const imported = adapter(); await imported.selectDocument(id); encryptions = 0;
        await imported.save({ ...legacy, title: 'Legacy keys' });
        result.legacyIds = [(await confirmed(id)).title, (await local(legacy.id)).project.title, encryptions];

        const third = await make(api, 'third');
        loseResponse = true;
        await api.save({ ...third, title: 'The server already has this edit' }).catch(() => {});
        await api.flush();
        result.missingReceipt = [remote.get(third.id).revision, (await local(third.id)).pending];

        const fourth = await make(api, 'fourth');
        loseResponse = true;
        await api.save({ ...fourth, title: 'Sent before the tab closed' }).catch(() => {});
        offline = true;
        await api.save({ ...fourth, title: 'Typed while offline' }).catch(() => {});
        offline = false;
        const reopened = adapter(); await reopened.selectDocument(fourth.id);
        const title = reopened.currentProject().title;
        await reopened.flush();
        result.newerAfterLostResponse = [title, (await confirmed(fourth.id)).title, remote.get(fourth.id).revision, (await local(fourth.id)).pending];

        const checkpointApi = adapter(), fifth = await make(checkpointApi, 'checkpoint-edits');
        pause = true;
        const checkpoint = checkpointApi.commitGitSnapshot(fifth, 'Before the next edit');
        await wait(() => delayed.length === 1);
        const written = { ...fifth, title: 'Edited during the checkpoint', historySequence: 1 };
        const edit = checkpointApi.autosave(written, null, [{ sequence: 1, text: written.title }]);
        await wait(async () => (await local(fifth.id))?.project.title === written.title);
        pause = false; delayed.shift()();
        await checkpoint; await edit;
        const checkpointCloud = await confirmed(fifth.id), checkpointLocal = await local(fifth.id);
        result.checkpointWithEdit = [checkpointCloud.title, checkpointCloud.snapshots?.map(item => item.name) || [],
          checkpointLocal.project.snapshots?.map(item => item.name) || [], checkpointLocal.journal.length];
        offline = true;
        await checkpointApi.commitGitSnapshot(written, 'Offline checkpoint').catch(() => {});
        offline = false;
        await checkpointApi.flush();
        result.offlineCheckpoint = (await confirmed(fifth.id)).snapshots.map(item => item.name);

        async function divergentDraft(id) {
          const api = adapter(), first = await make(api, id);
          const base = (await api.commitGitSnapshot(first, 'Common ancestor')).headRevision;
          const side = { ...first, notes: 'Notes from the other branch' };
          await api.save(side);
          const incoming = (await api.commitGitSnapshot(side, 'Branch notes')).headRevision;
          await api.activateGitRevision(base);
          const target = { ...first, title: 'Current branch' };
          await api.save(target);
          const head = (await api.commitGitSnapshot(target, 'Current branch')).headRevision;
          const expected = await api.prepareGitMerge(id, id, incoming);
          const project = { ...api.currentProject(), notes: expected.source.notes, historySequence: 1 };
          const event = { sequence: 1, text: 'Merge branch notes' };
          return { api, id, head, incoming, project, commit: () => api.applyGitMerge(id, expected, project, event, 'Branch notes') };
        }
        const merge = await divergentDraft('offline-branch-merge');
        offline = true;
        const offlineResult = await merge.commit().catch(error => ({ error: error.code }));
        const recoveredMerge = await local(merge.id);
        offline = false;
        await merge.api.flush();
        const savedMerge = await confirmed(merge.id);
        result.offlineMerge = [Boolean(offlineResult.pending), merge.api.currentProject().notes, recoveredMerge.journal.length,
          savedMerge.notes, savedMerge.snapshots.at(-1).webParents.join() === [merge.head, merge.incoming].join(), (await local(merge.id)).pending];

        const missing = await divergentDraft('lost-merge-response');
        loseResponse = true;
        const missingResult = await missing.commit().catch(error => ({ error: error.code }));
        const acknowledgedRevision = remote.get(missing.id).revision;
        await missing.api.flush();
        result.lostMerge = [Boolean(missingResult.pending), missing.api.currentProject().notes,
          remote.get(missing.id).revision === acknowledgedRevision, (await local(missing.id)).pending];

        const live = await divergentDraft('editing-after-merge');
        pause = true;
        const merging = live.commit();
        await wait(() => delayed.length === 1);
        const typing = { ...live.api.currentProject(), title: 'Writing after merging', historySequence: 2 };
        const saving = live.api.autosave(typing, null, [{ sequence: 2, text: typing.title }]);
        await wait(async () => (await local(live.id)).journal.length === 2);
        pause = false; delayed.shift()();
        await merging; await saving;
        result.editAfterMerge = [live.api.currentProject().title, (await confirmed(live.id)).notes,
          (await local(live.id)).journal.map(event => event.sequence), (await confirmed(live.id)).title];

        const failed = await divergentDraft('failed-local-merge');
        const encryptMerge = SubtleCrypto.prototype.encrypt;
        SubtleCrypto.prototype.encrypt = async () => { throw new Error('simulated local encryption failure'); };
        try { await failed.commit(); }
        catch (error) { result.failedLocalMerge = [error.message, failed.api.currentProject().notes]; }
        finally { SubtleCrypto.prototype.encrypt = encryptMerge; }
        await failed.commit();
        result.failedLocalMerge.push((await confirmed(failed.id)).notes);

        const copying = adapter(), original = await make(copying, 'copy-while-editing');
        pause = true;
        const snapshot = { ...original, title: 'Copy the draft at this point' };
        const copyWork = copying.saveEncoded(snapshot, null, { token: 'cloud-copy' });
        await wait(() => delayed.length === 1);
        const later = { ...original, title: 'Writing after Save a copy', historySequence: 1 };
        const continued = copying.autosave(later, null, [{ sequence: 1, text: later.title }]);
        await wait(async () => (await local(original.id))?.project.title === later.title);
        delayed.shift()();
        const copied = await copyWork;
        const copyId = copied.workspace.tabs.find(tab => tab.id !== original.id).id;
        const whilePending = await local(original.id);
        await wait(() => delayed.length === 1);
        pause = false; delayed.shift()(); await continued;
        const after = await copying.activateProject(original.id), recovery = await local(original.id);
        result.copyDuringWriting = [copied.workspace.activeId, whilePending.pending, whilePending.project.title,
          after.project.title, recovery.project.title, recovery.journal.length, (await confirmed(original.id)).title, (await confirmed(copyId)).title];

        const remoteWriter = adapter();
        await remoteWriter.selectDocument(original.id);
        await remoteWriter.save({ ...after.project, title: 'The other window saved first' });
        const conflicted = { ...after.project, title: 'Keep my conflicting draft' };
        await copying.save(conflicted).catch(() => {});
        const preserved = await copying.saveEncoded(conflicted, null, { token: 'cloud-copy' });
        const restored = await copying.activateProject(original.id);
        await copying.save({ ...restored.project, title: 'Continue from the remote version' });
        result.copyAfterConflict = [(await confirmed(preserved.copyId)).title, restored.project.title, (await confirmed(original.id)).title];

        const legacyKey = user.id + ':older-browser';
        const legacyDraft = { key: legacyKey, userId: user.id, pending: true, savedAt: '2024-01-01', journal: [],
          project: { ...newProject(), id: 'older-browser', title: 'Before migration' } };
        async function putLegacy(record) {
          const db = await new Promise((resolve, reject) => {
            const opening = indexedDB.open('wraiter-cloud-recovery', 1);
            opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error);
          });
          try {
            await new Promise((resolve, reject) => {
              const tx = db.transaction('documents', 'readwrite');
              tx.objectStore('documents').put(record);
              tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
            });
          } finally { db.close(); }
        }
        await putLegacy(legacyDraft);
        const encrypt = SubtleCrypto.prototype.encrypt;
        let resumeMigration;
        SubtleCrypto.prototype.encrypt = async function (...args) {
          if (!resumeMigration) await new Promise(resolve => { resumeMigration = resolve; });
          return encrypt.apply(this, args);
        };
        const migrating = local(legacyDraft.project.id);
        await wait(() => resumeMigration);
        await putLegacy({ ...legacyDraft, project: { ...legacyDraft.project, title: 'A newer legacy edit' } });
        resumeMigration(); SubtleCrypto.prototype.encrypt = encrypt;
        result.migrationDuringEdit = [(await migrating).project.title, (await local(legacyDraft.project.id)).project.title];
      } finally {
        pause = false; for (const release of delayed) release();
        window.fetch = originalFetch; SubtleCrypto.prototype.encrypt = originalEncrypt;
        for (const api of adapters) api.dispose();
      }
      return result;
    });
    console.log(JSON.stringify(results, null, 2));
    assert.deepEqual(results, {
      encryptionsPerSave: 1, sameEnvelope: true,
      olderAcknowledgement: [true, 'Newer', true, 2], completed: [false, 'Newer', 2, 'Newer'], rejectedBatch: [2, 'Newer'],
      retry: ['Offline first', 'Offline second'], overlappingDrafts: ['Writer A', 'Writer B'],
      foreignAcknowledgement: ['Writer A', 'Writer B'], staleDiscard: false, discard: 0, legacyIds: ['Legacy keys', 'Legacy keys', 2],
      missingReceipt: [2, false], newerAfterLostResponse: ['Typed while offline', 'Typed while offline', 3, false],
      checkpointWithEdit: ['Edited during the checkpoint', ['Before the next edit'], ['Before the next edit'], 1],
      offlineCheckpoint: ['Before the next edit', 'Offline checkpoint'],
      offlineMerge: [true, 'Notes from the other branch', 1, 'Notes from the other branch', true, false],
      lostMerge: [true, 'Notes from the other branch', true, false],
      editAfterMerge: ['Writing after merging', 'Notes from the other branch', [1, 2], 'Writing after merging'],
      failedLocalMerge: ['simulated local encryption failure', '', 'Notes from the other branch'],
      copyDuringWriting: ['copy-while-editing', true, 'Writing after Save a copy', 'Writing after Save a copy',
        'Writing after Save a copy', 1, 'Writing after Save a copy', 'Copy the draft at this point'],
      copyAfterConflict: ['Keep my conflicting draft', 'The other window saved first', 'Continue from the remote version'],
      migrationDuringEdit: ['A newer legacy edit', 'A newer legacy edit']
    });
  } finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
