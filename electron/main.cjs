const { app, BrowserWindow, ipcMain, dialog: electronDialog, Menu, safeStorage, shell, clipboard, ClipboardItem, crashReporter, session, screen } = require('electron');
const { Diagnostics, installDiagnostics, startNativeCrashReporter } = require('./diagnostics.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Install diagnostics before loading application modules: a missing/broken
// module should leave the same evidence as a failure after the window opens.
if (process.env.WRAITER_USER_DATA) app.setPath('userData', path.resolve(process.env.WRAITER_USER_DATA));
app.setName('WRAITER');
const primaryInstance = app.requestSingleInstanceLock({ argv: process.argv, cwd: process.cwd() });
if (!primaryInstance) app.quit();
const diagnostics = new Diagnostics(app.getPath('userData'));
const { handle, dialog } = primaryInstance
  ? installDiagnostics({ app, ipcMain, dialog: electronDialog, shell, log: diagnostics })
  : { handle: ipcMain.handle.bind(ipcMain), dialog: electronDialog };
if (primaryInstance) {
  let buildId;
  try {
    const syncFS = require('node:fs'), digest = require('node:crypto').createHash('sha256');
    for (const target of [__filename, path.join(__dirname, 'diagnostics.cjs'), path.join(__dirname, '../dist/index.html')]) digest.update(syncFS.readFileSync(target));
    buildId = digest.digest('hex').slice(0, 16);
  } catch { /* A failed application import/load is recorded by the hooks. */ }
  diagnostics.start({ version: app.getVersion(), buildId, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, platform: process.platform, arch: process.arch, osRelease: require('node:os').release(), pid: process.pid, packaged: app.isPackaged });
  startNativeCrashReporter({ app, crashReporter, log: diagnostics });
}
try {
const { hash, atomicWrite, readLimited, validatedProjectJSON, validateProject, validateRequest, DocumentStore, samePath, safeFilename } = require('./core.cjs');
const providers = require('./providers.cjs');
const { defaults, TASKS, PROVIDERS, validateSettings, resolveTask, keySlot, mergeSettings } = require('./preferences.cjs');
const { GitHistory, contentFingerprint } = require('./git-history.cjs');
const { summarizeCheckpoint, checkpointChanges } = require('./checkpoint-summary.cjs');
const { StoryHistory } = require('./story-history.cjs');
const { listFonts, spellLanguage, menuTemplate } = require('./desktop.cjs');
const { installContextMenu } = require('./context-menu.cjs');
const { OfflineGrammar, developmentGrammarDirectory } = require('./offline-grammar.cjs');
const { NeuralGrammar } = require('./neural-grammar.cjs');
const { seedOfflineDictionaries } = require('./offline-dictionaries.cjs');
const { ReferenceLibrary } = require('./references.cjs');
const { droppedPath, externalLink } = require('./document-ux.cjs');
const { DocumentFiles, FORMATS, formatOf } = require('./document-files.cjs');
const { EditJournal } = require('./edit-journal.cjs');
const { JournalAppendQueue } = require('./journal-append-queue.cjs');
const { runWritingAgent } = require('./writing-agent.cjs');
const { LocalModels } = require('./local-models.cjs');
const { WorkspaceSession } = require('./workspace-session.cjs');
const { WorkspaceLayout, windowOptions } = require('./workspace-layout.cjs');
const { documentArguments } = require('./file-open.cjs');
const { runProofread, validateProofreadRequest } = require('./proofreading.cjs');
const { validateInlineRequest, runInlineProofread, canReserveInline, cancelInline } = require('./inline-grammar.cjs');
const { isStore } = require('./distribution.cjs');
const { CloudClient } = require('./cloud-client.cjs');
const { requireSecureStorage } = require('./secure-storage.cjs');
const { credentialChanges } = require('../src/connection-settings.js');

const pendingExternalFiles = documentArguments(process.argv, process.cwd(), process.defaultApp);
const offlineGrammar = new OfflineGrammar(app.isPackaged ? path.join(process.resourcesPath, 'offline-grammar') : developmentGrammarDirectory());
// Intel macOS compiles the bundled WebAssembly engine on first use in each worker.
const neuralOptions = process.platform === 'darwin' && process.arch === 'x64' ? { startupTimeout: 120000 } : {};
const neuralGrammar = new NeuralGrammar(app.isPackaged ? path.join(process.resourcesPath, 'neural-grammar') : path.join(__dirname, '../build/neural-grammar'), neuralOptions);
let lastNeuralError = 0;
// Seed the Chromium dictionary cache before the default session is created.
// Bundled files supplement, but never replace, an existing user cache.
if (process.platform !== 'darwin') seedOfflineDictionaries(offlineGrammar.directory, app.getPath('userData'));
let win, closing = false, closePending = false, closeFinishing = false, closeTimer, store, bootResult, gitHistory, fontList, referenceLibrary, documentFiles, editJournal, localModels, workspace, lastReferenceWarnings = '';
let externalFilesReady = false;
function notifyExternalFiles() {
  if (externalFilesReady && pendingExternalFiles.length && win && !closing && !closePending) win.webContents.send('command', 'external-files-pending');
}
function queueExternalFiles(files) {
  for (const target of files) if (!pendingExternalFiles.some(pending => samePath(pending, target))) pendingExternalFiles.push(target);
  notifyExternalFiles();
}
function focusMainWindow() {
  if (!win || win.isDestroyed() || closing) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
app.on('activate', focusMainWindow);
app.on('second-instance', (_event, commandLine, workingDirectory, additionalData) => {
  const files = Array.isArray(additionalData?.files)
    ? documentArguments([process.execPath, ...additionalData.files], workingDirectory)
    : documentArguments(Array.isArray(additionalData?.argv) ? additionalData.argv : commandLine, typeof additionalData?.cwd === 'string' ? additionalData.cwd : workingDirectory, process.defaultApp);
  queueExternalFiles(files);
  focusMainWindow();
});
app.on('open-file', (event, target) => {
  event.preventDefault();
  queueExternalFiles(documentArguments([process.execPath, target], process.cwd()));
  focusMainWindow();
});
let writeQueue = Promise.resolve();
let checkpointLabelQueue = Promise.resolve();
let checkpointFallbackQueue = Promise.resolve();
let prefs = {};
let reviewMenuState = { tracking: false, blocked: false };
const activeRequests = new Map();
const pendingForegroundRequests = new Set();
const abortRequests = (predicate = () => true) => {
  const controllers = [...activeRequests.values(), ...pendingForegroundRequests].filter(predicate);
  for (const controller of controllers) controller.abort();
  return controllers;
};
const cancelRequests = async predicate => {
  await Promise.all(abortRequests(predicate).map(controller => controller.finished));
};
const cancelAll = () => cancelRequests();
async function reserveForegroundRequest(id, controller, busyMessage) {
  pendingForegroundRequests.add(controller);
  try {
    // Author-initiated writing assistance takes priority over a background label.
    await cancelRequests(active => active.kind === 'checkpoint' || active.kind === 'inline-grammar');
    controller.signal.throwIfAborted();
    if (activeRequests.size) throw new Error(busyMessage);
    activeRequests.set(id, controller);
  } finally { pendingForegroundRequests.delete(controller); }
}
async function describeCheckpoint(payload, waitForIdle = false) {
  return withCheckpointModel((settings, key, provider, signal) => summarizeCheckpoint(payload, settings, key, provider, signal), waitForIdle);
}
async function withCheckpointModel(describe, waitForIdle = false) {
  if (waitForIdle && activeRequests.size) {
    let timeout;
    try { await Promise.race([Promise.all([...activeRequests.values()].map(controller => controller.finished)), new Promise(resolve => { timeout = setTimeout(resolve, 30000); })]); }
    finally { clearTimeout(timeout); }
  }
  const available = prefs.enabled && !activeRequests.size && !pendingForegroundRequests.size;
  const settings = available ? resolveTask(prefs, 'checkpoint') : null;
  let key = '';
  if (settings) {
    try { key = await getKey(settings); } catch { return describe(null); }
  }
  if (!settings || activeRequests.size || pendingForegroundRequests.size) return describe(null);
  const id = `checkpoint-${require('node:crypto').randomUUID()}`;
  const controller = new AbortController(); controller.kind = 'checkpoint';
  let finished; controller.finished = new Promise(resolve => { finished = resolve; });
  const timeout = setTimeout(() => controller.abort(), 180000);
  activeRequests.set(id, controller);
  try { return await describe(settings, key, providers, controller.signal); }
  finally { clearTimeout(timeout); activeRequests.delete(id); finished(); }
}
function queueCheckpointLabel({ id, before, after, revision, label, automatic = false }) {
  const suppliedTitle = typeof label === 'string' ? label.trim() : '';
  const authoritativeTitle = !automatic && suppliedTitle && !['Version checkpoint', 'Manual checkpoint'].includes(suppliedTitle) ? suppliedTitle : '';
  const fallback = checkpointChanges(before, after).fallback;
  // Persist the factual label at once, even if a previous model request is slow.
  const saved = gitHistory.updateLabel(id, revision, { title: authoritativeTitle || fallback.title, summary: fallback.summary, location: fallback.location, chapterId: fallback.chapterId }).then(() => win?.webContents.send('command', 'git-history-updated'));
  checkpointFallbackQueue = Promise.allSettled([checkpointFallbackQueue, saved]).then(() => {});
  const work = checkpointLabelQueue.catch(() => {}).then(async () => {
    await saved;
    const result = await describeCheckpoint({ before, after }, true);
    if (result.ai) {
      await gitHistory.updateLabel(id, revision, { title: authoritativeTitle || result.title, summary: result.summary, location: result.location, chapterId: result.chapterId });
      win?.webContents.send('command', 'git-history-updated');
    }
  });
  checkpointLabelQueue = work.catch(error => diagnostics.error('checkpoint.label-failed', error));
}
const file = name => path.join(app.getPath('userData'), name);
const profileLayout = new WorkspaceLayout(app.getPath('userData'), error => diagnostics.error('workspace.layout', error));
const serial = fn => {
  journalAppends.barrier();
  const result = writeQueue.then(async () => { try { return await fn(); } finally { await workspace?.checkpoint(); } });
  writeQueue = result.catch(() => {});
  return result;
};
const journalAppends = new JournalAppendQueue(serial, (...args) => editJournal.append(...args));
function syncWorkspace() { store = workspace.active.store; documentFiles = workspace.active.files; }
const tryRead = async (name, fallback) => { try { return JSON.parse(await fs.readFile(file(name), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') diagnostics.error('preferences.read-failed', e); return fallback; } };
function publicPrefs() {
  const { keys, ...rest } = prefs;
  const taskHasKey = Object.fromEntries(TASKS.map(task => [task, Boolean(keys?.[keySlot(resolveTask(prefs, task))])]));
  return { ...defaults, ...rest, hasKey: taskHasKey.continue, taskHasKey, distribution: isStore ? 'microsoft-store' : 'direct' };
}
async function getKey(settings) {
  const encrypted = prefs.keys?.[keySlot(settings)];
  if (!encrypted) return '';
  try { return safeStorage.decryptString(Buffer.from(encrypted, 'base64')); } catch { throw new Error('The saved API key cannot be decrypted. Enter it again in Connections.'); }
}
async function rememberPath(target) {
  prefs.recent = [target, ...(prefs.recent || []).filter(x => !samePath(x, target))].slice(0, 12);
  // Opening has already committed its recovery. A preferences error must not leave the renderer on the preceding document.
  await atomicWrite(file('settings.json'), JSON.stringify(prefs)).catch(error => diagnostics.error('preferences.recents-save-failed', error));
  updateMenu();
}
async function openPath(target) {
  const result = await workspace.open(target); syncWorkspace();
  if (result.project) {
    recordOpenedCheckpoint(result.project, 'Opened manuscript');
    if (result.recoveredPath) await rememberPath(result.recoveredPath);
    await rememberPath(target);
  }
  return result;
}
function recordOpenedCheckpoint(project, label) {
  // A crash tail must be replayed before a stale recovery snapshot can become
  // a new Git tip, including a merge recorded just before the app stopped.
  editJournal.read(project.id, 0).then(({ totalEvents }) => {
    if (totalEvents <= (project.historySequence || 0)) return gitHistory.record(project, label);
  }).catch(error => diagnostics.error('history.checkpoint-failed', error));
}
async function persistDocument(project, payload, events, { files = documentFiles, saveOptions, automaticCheckpoint = false } = {}) {
  // Each IPC call owns a fresh snapshot. Validate it before touching the
  // journal, then use those exact bytes throughout this save and checkpoint.
  const serialized = validatedProjectJSON(project);
  if (events?.length) await editJournal.append(project.id, events);
  if (project.historySequence != null) {
    const history = await editJournal.read(project.id, 0);
    if (!Number.isSafeInteger(project.historySequence) || project.historySequence < 0 || project.historySequence > history.totalEvents) throw new Error('The editing history must be saved before its document snapshot.');
  }
  const result = await files.persist(project, payload, saveOptions, serialized);
  if (automaticCheckpoint) gitHistory.schedule(project, serialized);
  return result;
}
function updateMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(command => win?.webContents.send('command', command), () => win?.close(), prefs.hotkeys, prefs.recent, prefs, reviewMenuState)));
}
function setDocumentLanguage(language) {
  const session = win.webContents.session;
  const resolved = spellLanguage(language, session.availableSpellCheckerLanguages || []);
  // The English manuscript editor uses WRAITER's checker, while native text
  // fields and other languages can use the seeded Chromium dictionaries.
  // Automatic dictionary downloads remain disabled for the whole session.
  if (resolved) session.setSpellCheckerLanguages([resolved]);
  else session.setSpellCheckerLanguages([]);
  return { language, dictionary: resolved, supported: Boolean(resolved) };
}
function draftConnection(draft = {}) {
  if (typeof draft === 'string') return resolveTask(prefs, draft);
  const settings = resolveTask(prefs, draft.task || 'continue');
  return { ...settings, ...validateSettings(draft) };
}
async function providerProbe(draft = {}) {
  const settings = draftConnection(draft);
  const key = typeof draft === 'object' && draft.apiKey?.trim() || (draft.clearKey ? '' : await getKey(settings));
  return providers.probe(settings, key);
}
function rememberWindowLayout() {
  if (!win?.isVisible() || win.isMinimized()) return;
  profileLayout.rememberWindow({ bounds: win.getNormalBounds(), maximized: win.isMaximized() });
}
async function closeWindow() {
  rememberWindowLayout();
  await profileLayout.flush();
  closing = true; win?.close();
}
function createWindow() {
  const saved = profileLayout.window;
  const area = (saved ? screen.getDisplayMatching(saved.bounds) : screen.getPrimaryDisplay()).workArea;
  win = new BrowserWindow({ ...windowOptions(saved, area), title: 'WRAITER', icon: path.join(__dirname, '../assets/icon.png'), backgroundColor: '#ececed', frame: true, autoHideMenuBar: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true } });
  setDocumentLanguage(store.project?.language || prefs.language);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1));
  win.webContents.on('zoom-changed', (_event, direction) => { win.webContents.setZoomFactor(1); win.webContents.send('command', direction === 'in' ? 'zoom-in' : 'zoom-out'); });
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  installContextMenu(win, { Menu, ipcMain, getPreferences: () => prefs });
  for (const event of ['resize', 'move', 'maximize', 'unmaximize', 'restore']) win.on(event, rememberWindowLayout);
  win.once('ready-to-show', () => {
    if (saved?.maximized) win.maximize();
    win.show();
    rememberWindowLayout();
  });
  win.on('close', event => {
    if (closing) return;
    event.preventDefault();
    if (closePending) return;
    closePending = true; win.webContents.send('command', 'close-request');
    closeTimer = setTimeout(async () => {
      if (closing || closeFinishing || !win) return;
      const result = await dialog.showMessageBox(win, { type: 'warning', message: 'The editor is not responding', detail: 'The last successful recovery is preserved. Closing now may lose typing that had not reached autosave.', buttons: ['Keep open', 'Close using last recovery'], defaultId: 0, cancelId: 0 });
      if (closing || closeFinishing || !win) return;
      if (result.response === 1) { await writeQueue; await cancelAll(); await gitHistory.flush(); await checkpointFallbackQueue; await providers.shutdown?.(); await closeWindow(); }
      else closePending = false;
    }, 10000);
  });
  win.on('closed', () => { clearTimeout(closeTimer); win = null; });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  await profileLayout.load();
  // Set this before creating a window so Chromium cannot fetch dictionaries
  // from a remote CDN while initializing the first editor.
  if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerDictionaryDownloadURL(pathToFileURL(path.join(__dirname, '../assets/spellcheck-cache') + path.sep).href);
  const savedPrefs = await tryRead('settings.json', {});
  if (!Object.hasOwn(savedPrefs, 'setupMode')) {
    const mode = await fs.readFile(path.join(path.dirname(app.getPath('exe')), 'setup-mode.txt'), 'utf8').catch(() => 'simple');
    savedPrefs.setupMode = mode.trim() === 'advanced' ? 'advanced' : 'simple';
  }
  // Existing installations receive the tour without rerunning account setup.
  if (!Object.hasOwn(savedPrefs, 'setupComplete') && Object.keys(savedPrefs).some(key => key !== 'setupMode')) savedPrefs.setupComplete = true;
  try { prefs = { ...mergeSettings(defaults, savedPrefs), keys: savedPrefs.keys || {}, recent: savedPrefs.recent || [] }; }
  catch (error) {
    diagnostics.error('preferences.invalid', error);
    // A malformed unrelated preference must not re-enable log deletion.
    prefs = { ...defaults, logCleanupEnabled: savedPrefs.logCleanupEnabled !== false, logRetentionMonths: Number.isInteger(savedPrefs.logRetentionMonths) && savedPrefs.logRetentionMonths >= 1 && savedPrefs.logRetentionMonths <= 24 ? savedPrefs.logRetentionMonths : 1, keys: savedPrefs.keys || {}, recent: savedPrefs.recent || [] };
  }
  await diagnostics.configure(prefs);
  // Keys in the original preview had no endpoint scope. Preserve the active connection only; never guess another key's destination.
  if (typeof prefs.keys?.[prefs.provider] === 'string') prefs.keys[keySlot(prefs)] = prefs.keys[prefs.provider];
  for (const provider of PROVIDERS) {
    if (prefs.keys?.[provider]) { prefs.keys[`legacy:${provider}`] = prefs.keys[provider]; delete prefs.keys[provider]; }
  }
  prefs.recent = Array.isArray(prefs.recent) ? prefs.recent.filter(x => typeof x === 'string' && path.isAbsolute(x)).slice(0, 12) : [];
  referenceLibrary = new ReferenceLibrary(file('linked-references.json'));
  workspace = new WorkspaceSession(app.getPath('userData'));
  bootResult = await workspace.boot(prefs.startup); syncWorkspace();
  for (const target of bootResult.archivedPaths || []) await rememberPath(target);
  editJournal = new EditJournal(app.getPath('userData'));
  localModels = new LocalModels(app.getPath('userData'), { notify: value => win?.webContents.send('local-progress', value) });
  providers.configureLocalModels(localModels);
  gitHistory = new GitHistory(app.getPath('userData'), { onCheckpoint: queueCheckpointLabel, hasMergeEvent: async (id, event) => {
    const { totalEvents } = await editJournal.read(id, 0);
    if (totalEvents < event.sequence) return false;
    const page = await editJournal.readPage(id, event.sequence - 1);
    return JSON.parse(page.text.split('\n')[0]).entry?.id === event.id;
  } });
  const storyHistory = new StoryHistory(gitHistory);
  if (store.project) recordOpenedCheckpoint(store.project, 'Recovered manuscript');
  updateMenu();
  createWindow();
  require('./setup.cjs').registerSetup({ ipcMain: { handle }, app, dialog, shell, win: () => win, draftConnection });
  handle('boot', () => ({ ...bootResult, ...workspace.snapshot(), layout: profileLayout.view, prefs: publicPrefs(), availableSpellLanguages: win.webContents.session.availableSpellCheckerLanguages }));
  const cloud = new CloudClient(app.getPath('userData'), { safeStorage, openExternal: url => shell.openExternal(url) });
  app.once('before-quit', () => cloud.cancelSocial());
  handle('cloud:suggest', async (_event, input) => {
    const state = await cloud.load();
    if (!state?.token) return { signInRequired: true };
    const { id, description, includeDiagnostics } = input || {};
    const attachments = includeDiagnostics === true ? await require('./suggestion-diagnostics.cjs').collectDiagnostics(diagnostics) : [];
    try {
      return await cloud.request('/api/suggestions', { method: 'POST', expectedUserId: state.userId, expectedToken: state.token, body: { id, description, includeDiagnostics, attachments } });
    } catch (error) { if (error.code === 401) return { signInRequired: true }; throw error; }
  });
  handle('cloud:status', () => cloud.status());
  handle('cloud:social-providers', () => cloud.request('/api/social/providers', { anonymous: true }));
  handle('cloud:social-methods', () => cloud.request('/api/social/methods'));
  handle('cloud:social-start', (_e, input) => cloud.socialStart(input, serial));
  handle('cloud:social-cancel', () => cloud.cancelSocial());
  handle('cloud:social-unlink', (_e, provider) => serial(() => cloud.request('/api/social/unlink', { method: 'POST', body: { provider } })));
  handle('cloud:social-proof', (_e, password) => serial(() => cloud.request('/api/social/password-proof', { method: 'POST', body: { password } })));
  handle('cloud:login', (_e, credentials) => serial(() => cloud.login(credentials)));
  handle('cloud:logout', () => serial(() => cloud.logout()));
  handle('cloud:storage', (_e,input)=>serial(()=>cloud.manageStorage(input)));
  handle('cloud:move', (_e,input)=>serial(()=>cloud.moveDocument(input)));
  handle('cloud:list', () => cloud.list());
  handle('cloud:vault-status', () => cloud.vaultStatus());
  for (const action of ['prepare', 'commit', 'unlock', 'startPairing', 'checkPairing', 'cancelPairing', 'approveDevice', 'disableEncryption']) {
    handle('cloud:vault-' + action, (_event, input) => serial(() => cloud.vaultAction(action, input)));
  }
  handle('cloud:vault-lock', () => serial(() => cloud.lockVault()));
  handle('cloud:vault-migrate', () => cloud.migrateLegacy());
  handle('cloud:upload', (_e, project, asNew = false) => serial(async () => {
    validateProject(project);
    if (store.project?.id !== project.id) throw new Error('Switch back to this manuscript before uploading it.');
    const journal = await editJournal.read(project.id);
    return cloud.upload(project, journal.events, asNew === true);
  }));
  handle('cloud:open', (_e, id) => serial(async () => {
    const saved = await cloud.get(id); validateProject(saved.project);
    const project = { ...saved.project, id: require('node:crypto').randomUUID() }; delete project.historySequence;
    validateProject(project);
    const result = await workspace.create(project); syncWorkspace();
    await cloud.link(project.id, id, saved.revision, saved.project.id);
    gitHistory.record(project, 'Opened cloud copy').catch(error => diagnostics.error('history.checkpoint-failed', error));
    return result;
  }));

  const { nativeSpellingDictionary } = await import('./personal-spelling.mjs');
  const spellingDictionary = nativeSpellingDictionary(session.defaultSession);
  handle('offline-dictionary:words', () => spellingDictionary.list());
  const { grammarExceptionStore, maximumExceptionBytes } = await import('./grammar-exceptions.mjs');
  const exceptionFile = file('grammar-exceptions.json');
  const grammarExceptions = grammarExceptionStore({
    async read() {
      try { return (await readLimited(exceptionFile, maximumExceptionBytes)).toString('utf8'); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    write: json => atomicWrite(exceptionFile, json)
  });
  handle('grammar-exceptions:list', () => grammarExceptions.list());
  handle('grammar-exceptions:add', (_event, entry) => grammarExceptions.add(entry));
  handle('grammar-exceptions:remove', (_event, entry) => grammarExceptions.remove(entry));
  handle('grammar-exceptions:edit', (_event, previous, entry) => grammarExceptions.edit(previous, entry));
  handle('offline-grammar:check', async (_event, request) => {
    const [rules, neural] = await Promise.all([
      offlineGrammar.check(request),
      neuralGrammar.check(request).catch(() => {
        if (Date.now() - lastNeuralError > 60000) {
          diagnostics.error('grammar.neural-unavailable', new Error('The local neural grammar model is unavailable.'));
          lastNeuralError = Date.now();
        }
        return request.texts.map(() => []);
      })
    ]);
    return rules.map((hints, index) => [...hints, ...neural[index]]);
  });
  handle('offline-dictionary:add', (_event, word) => spellingDictionary.add(word));
  handle('offline-dictionary:remove', (_event, word) => spellingDictionary.remove(word));
  handle('offline-dictionary:edit', (_event, previous, word) => spellingDictionary.edit(previous, word));
  handle('thesaurus:lookup', (_event, word, language) => require('./thesaurus.cjs').lookup(word, language));
  handle('workspace:layout', (_e, layout) => { profileLayout.rememberView(layout); return true; });
  handle('workspace:layout-projects', () => workspace.paneProjects(profileLayout.view.panes));
  handle('workspace:view', (_e, view, panes, id) => serial(async () => { workspace.rememberView(view, panes, id); return true; }));
  let focusCheckpoint;
  handle('workspace:focus', (_e, id) => {
    workspace.focus(id); syncWorkspace();
    clearTimeout(focusCheckpoint);
    focusCheckpoint = setTimeout(() => serial(() => true).catch(error => diagnostics.error('workspace.focus-checkpoint', error)), 200);
    focusCheckpoint.unref();
    return true;
  });
  handle('workspace:file-status', (_e, id, projectId, force = false) => serial(async () => {
    const entry = workspace.documentEntry(id, projectId);
    return entry.files.sourceStatus(force === true);
  }));
  handle('workspace:reload', (_e, project, events = [], options = {}) => serial(async () => {
    await cancelAll();
    validateProject(project);
    if (store.project?.id !== project.id) throw new Error('This reload belongs to another document.');
    if (events.length) await editJournal.append(project.id, events);
    if (!store.currentPath) throw new Error('Save this document to a file before refreshing it.');
    await store.writeRecovery(project, store.currentPath, store.expectedHash);
    let target = store.currentPath;
    const locate = async () => {
      let directory = path.dirname(target);
      while (directory !== path.dirname(directory)) {
        if (await fs.stat(directory).then(stat => stat.isDirectory()).catch(() => false)) break;
        directory = path.dirname(directory);
      }
      const chosen = await dialog.showOpenDialog(win, { title: `Locate ${path.basename(target)}`, buttonLabel: 'Load selected file', defaultPath: path.join(directory, path.basename(target)), properties: ['openFile'], filters: [{ name: 'Writing documents', extensions: ['odt', 'docx', 'wraiter', 'txt', 'md', 'markdown', 'html', 'htm'] }] });
      return chosen.canceled ? null : chosen.filePaths[0];
    };
    if (options.locate === true) { target = await locate(); if (!target) return null; }
    let result;
    try { result = await workspace.reload(project, target); }
    catch (error) {
      if (options.locate === true || !['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      target = await locate(); if (!target) return null;
      result = await workspace.reload(project, target);
    }
    syncWorkspace();
    if (result.preservedPath) await rememberPath(result.preservedPath);
    if (result.project) await rememberPath(result.path);
    return result;
  }));
  handle('workspace:activate', (_e, id, cached = {}) => serial(async () => {
    // Provider cleanup can wait on a subprocess or remote acknowledgement.
    // Signal it now, keeping document writes independent of that teardown.
    abortRequests(controller => controller.kind !== 'agent');
    const result = await workspace.activate(id); syncWorkspace();
    // A renderer may retain a bounded warm copy. If its manuscript identity and
    // durable journal position match, avoid cloning the complete novel through
    // Electron IPC merely to confirm that it is unchanged.
    const warmMatch = cached && typeof cached === 'object' && typeof cached.projectId === 'string' && cached.projectId === result.project?.id && cached.historySequence === result.project?.historySequence;
    return warmMatch ? { ...result, project: null, cachedProject: true } : result;
  }));
  handle('workspace:close', (_e, id) => serial(async () => { await cancelAll(); const result = await workspace.close(id); syncWorkspace(); if (result.archivedPath) await rememberPath(result.archivedPath); return result; }));
  handle('workspace:reorder', (_e, ids) => serial(() => workspace.reorder(ids)));
  handle('workspace:file-action', (_e, id, action) => serial(() => {
    if (!['reveal', 'copy-path', 'copy-name'].includes(action)) throw new Error('Unknown tab file action.');
    const entry = workspace.entries.find(item => item.id === id);
    if (!entry) throw new Error('This project tab is no longer open.');
    const target = entry.store.currentPath;
    if (!target) throw new Error('Save this document to a file first.');
    if (action === 'reveal') shell.showItemInFolder(target);
    else clipboard.writeText(action === 'copy-name' ? path.basename(target) : target);
    return true;
  }));
  handle('drop:open', (_e, target) => serial(() => openPath(droppedPath(target))));
  handle('drop:reference', (_e, target) => referenceLibrary.addFiles([droppedPath(target, true)]));
  handle('link:open', (_e, href) => shell.openExternal(externalLink(href)));
  handle('recent:list', () => [...(prefs.recent || [])]);
  handle('recent:clear', () => serial(async () => { const next = { ...prefs, recent: [] }; await atomicWrite(file('settings.json'), JSON.stringify(next)); prefs = next; updateMenu(); return []; }));
  handle('autosave', (_e, project, payload, events, tabId) => serial(async () => {
    const files = tabId ? workspace.documentEntry(tabId, project?.id).files : documentFiles;
    return persistDocument(project, payload, events, { files, automaticCheckpoint: true });
  }));
  handle('chat:persist', (_e, projectId, chat) => serial(() => workspace.persistChat(projectId, chat)));
  handle('history:load', (_e, projectId) => serial(() => editJournal.read(projectId)));
  handle('history:page', (_e, projectId, from, snapshot) => serial(async () => {
    try { return await editJournal.readPage(projectId, from, snapshot); }
    catch (error) {
      if (error.code === 'CORRUPT_JOURNAL') return { corrupt: error.message };
      throw error;
    }
  }));
  handle('history:append', (_e, projectId, events) => journalAppends.append(projectId, events));
  handle('history:restart', (_e, project, initial, reason) => serial(async () => {
    validateProject(project);
    if (store.project && store.project.id !== project.id) throw new Error('This history belongs to another document.');
    const result = await editJournal.restart(project, initial, String(reason || '').slice(0, 2000));
    await store.writeRecovery({ ...project, historySequence: 1 }, store.currentPath, store.expectedHash);
    await documentFiles.saveSidecar(store.project);
    return result;
  }));
  handle('native:bind', (_e, project, source) => serial(async () => { const result = await workspace.bind(project, source); syncWorkspace(); if (result.preservedPath) await rememberPath(result.preservedPath); await rememberPath(result.path); return result; }));
  handle('save:choose', async (_e, { title, format = documentFiles.binding?.format || 'wraiter', copy = true } = {}) => {
    if (typeof title !== 'string' || title.length > 2000 || !FORMATS.includes(format)) throw new Error('Invalid save format.');
    const filters = [format, ...FORMATS.filter(item => item !== format)].map(item => ({ name: ({ wraiter: 'WRAITER manuscript', odt: 'OpenDocument Text', docx: 'Word document', txt: 'Plain text', md: 'Markdown', html: 'HTML document' })[item], extensions: [item] }));
    const chosen = await dialog.showSaveDialog(win, { title: copy ? 'Save as' : 'Save document', defaultPath: `${safeFilename(title)}.${format}`, filters });
    if (chosen.canceled) return null;
    const target = path.extname(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.${format}`;
    workspace.assertSaveTarget(target);
    return documentFiles.authorizeTarget(target);
  });
  handle('save:encoded', (_e, project, payload, options = {}, events = []) => serial(async () => {
    const warnings = documentFiles.reviewWarnings(project, payload, options);
    if (warnings.length) {
      const details = warnings.join('\n');
      const choice = await dialog.showMessageBox(win, { type: 'warning', message: 'Review format compatibility before saving', detail: `${details}\n\nSaving writes the supported document content. The complete original will be preserved in WRAITER’s Format originals folder, with a preceding-save .bak beside the document.`, buttons: ['Save with original backup', 'Save a copy', 'Cancel'], defaultId: 1, cancelId: 2 });
      if (choice.response === 2) return null;
      if (choice.response === 1) return { chooseCopy: true };
      options = { ...options, reviewed: true };
    }
    const result = await persistDocument(project, payload, events, { saveOptions: options });
    if (result.path) await rememberPath(result.path);
    try { await gitHistory.record(project, 'Saved document'); } catch (error) { result.gitWarning = error.message; }
    return result;
  }));
  handle('new-project', (_e, project) => serial(async () => {
    validateProject(project);
    const result = await workspace.create(project); syncWorkspace();
    gitHistory.record(project, 'New manuscript').catch(error => diagnostics.error('history.checkpoint-failed', error));
    if (result.recoveredPath) await rememberPath(result.recoveredPath);
    return result;
  }));
  handle('save', (_e, project, copy = false) => serial(async () => {
    validateProject(project);
    let target = store.currentPath;
    if (!target || copy) {
      const result = await dialog.showSaveDialog(win, { title: copy ? 'Save a copy' : 'Save manuscript', defaultPath: `${safeFilename(project.title)}.wraiter`, filters: [{ name: 'WRAITER manuscript', extensions: ['wraiter'] }] });
      if (result.canceled) return null;
      target = result.filePath;
      if (!target.toLowerCase().endsWith('.wraiter')) target += '.wraiter';
    }
    if (documentFiles.binding && !copy) throw new Error('This document needs its native format encoder to save.');
    workspace.assertSaveTarget(target);
    const result = await store.persist(project, target, !samePath(target, store.currentPath));
    documentFiles.binding = null;
    await rememberPath(target);
    try { await gitHistory.record(project, copy ? 'Saved a copy' : 'Saved manuscript'); } catch (error) { result.gitWarning = error.message; }
    return result;
  }));
  handle('open', () => serial(async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Open document', properties: ['openFile'], filters: [{ name: 'Writing documents', extensions: ['odt', 'docx', 'wraiter', 'txt', 'md', 'markdown', 'html', 'htm'] }] });
    if (result.canceled) return null;
    return openPath(result.filePaths[0]);
  }));
  handle('open-recent', (_e, target) => { if (!(prefs.recent || []).includes(target)) throw new Error('This document is not in the recent list.'); return serial(() => openPath(target)); });
  // Keep shell requests queued until the renderer can save its current edits.
  // Only OS-supplied paths in this queue are authorized by this IPC endpoint.
  handle('external-files:ready', () => { externalFilesReady = true; notifyExternalFiles(); return true; });
  handle('external-files:next', () => pendingExternalFiles[0] || null);
  handle('external-files:open', (_e, target) => serial(async () => {
    if (typeof target !== 'string' || target !== pendingExternalFiles[0]) throw new Error('This file is no longer waiting to be opened.');
    return openPath(target);
  }));
  handle('external-files:complete', (_e, target) => {
    if (target !== pendingExternalFiles[0]) throw new Error('This file is no longer pending.');
    pendingExternalFiles.shift(); return true;
  });
  handle('reference', async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Add reference material', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Text references', extensions: ['txt', 'md'] }] });
    if (result.canceled) return [];
    return referenceLibrary.addFiles(result.filePaths);
  });
  handle('image', async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Insert an image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    if (result.canceled) return null;
    const target = result.filePaths[0];
    const mime = path.extname(target).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg');
    return `data:image/${mime};base64,${(await readLimited(target, 10 * 1024 * 1024)).toString('base64')}`;
  });
  handle('settings', async (_e, update) => serial(async () => {
    const next = { ...mergeSettings(prefs, update), keys: { ...prefs.keys } };
    const changes = credentialChanges(update, task => {
      const explicitProfile = !task && ('provider' in update || 'baseUrl' in update);
      return keySlot(explicitProfile ? next : resolveTask(next, task || 'continue'));
    });
    for (const [slot, key] of changes) {
      if (key) {
        requireSecureStorage(safeStorage);
        next.keys[slot] = safeStorage.encryptString(key).toString('base64');
      } else delete next.keys[slot];
    }
    await atomicWrite(file('settings.json'), JSON.stringify(next));
    diagnostics.settingsChanged(prefs, next);
    const cleanupChanged = prefs.logCleanupEnabled !== next.logCleanupEnabled || prefs.logRetentionMonths !== next.logRetentionMonths;
    prefs = next;
    if (cleanupChanged) await diagnostics.configure(prefs);
    if (!prefs.enabled || !prefs.aiGrammar) await cancelRequests(active => active.kind === 'inline-grammar');
    if (['hotkeys', 'spellcheck', 'enabled', 'continuous', 'showRowNumbers', 'showPageNumbers', 'showParagraphNumbers'].some(key => key in update)) updateMenu();
    if ('language' in update) setDocumentLanguage(store.project?.language || prefs.language);
    return publicPrefs();
  }));
  handle('generate', async (_e, request) => {
    if (!prefs.enabled) throw new Error('Enable writing assistance in Connections first.');
    request = validateRequest(request);
    const settings = resolveTask(prefs, request.mode);
    request = { ...request, language: request.language || store.project?.language || prefs.language, nativeLanguage: request.nativeLanguage ?? prefs.nativeLanguage };
    if (request.alternatives) request.suggestionCounts = { translation: settings.translationSuggestions, correction: settings.correctionSuggestions, rephrase: settings.rephraseSuggestions };
    const controller = new AbortController();
    controller.kind = 'generate';
    let finished; controller.finished = new Promise(resolve => { finished = resolve; });
    const timeout = setTimeout(() => controller.abort(), 180000);
    try {
      await reserveForegroundRequest(request.id, controller, 'A request is already running. Cancel it before starting another.');
      const refreshed = await referenceLibrary.refresh(request.references || [], { verifyContents: settings.provider === 'codex', signal: controller.signal });
      const warnings = refreshed.warnings.join(' ');
      if (warnings && warnings !== lastReferenceWarnings) win?.webContents.send('command', `reference-warning:${warnings}`);
      lastReferenceWarnings = warnings;
      const result = await providers.generate(settings, await getKey(settings), { ...request, references: refreshed.references }, controller.signal, undefined, message => {
        if (!controller.signal.aborted && activeRequests.get(request.id) === controller) win?.webContents.send('command', `continuation-notice:${JSON.stringify({ requestId: request.id, message })}`);
      });
      controller.signal.throwIfAborted();
      return result;
    }
    catch (error) { throw new Error(controller.signal.aborted ? 'Request cancelled or timed out.' : error.message, { cause: error }); }
    finally { clearTimeout(timeout); if (activeRequests.get(request.id) === controller) activeRequests.delete(request.id); finished(); }
  });
  handle('proofread:run', async (_event, request) => {
    if (!prefs.enabled) throw new Error('Enable an AI connection before proofreading.');
    request = validateProofreadRequest(request);
    if (store.project && store.project.id !== request.projectId) throw new Error('The requested document is no longer open.');
    const settings = resolveTask(prefs, 'proofread'), controller = new AbortController();
    controller.kind = 'proofread';
    let finished; controller.finished = new Promise(resolve => { finished = resolve; });
    const timeout = setTimeout(() => controller.abort(), 240000);
    try { await reserveForegroundRequest(request.id, controller, 'Finish or cancel the current AI request first.'); return await runProofread(providers, settings, await getKey(settings), request, controller.signal); }
    catch (error) { throw new Error(controller.signal.aborted ? 'Proofreading stopped or timed out.' : error.message, { cause: error }); }
    finally { clearTimeout(timeout); if (activeRequests.get(request.id) === controller) activeRequests.delete(request.id); finished(); }
  });
  handle('proofread:inline', async (_event, incoming) => {
    if (!prefs.enabled || !prefs.aiGrammar) return { skipped: true };
    const request = validateInlineRequest(incoming);
    if (store.project && store.project.id !== request.projectId) return { skipped: true };
    // No await between the idle check and reservation: foreground requests set
    // their pending flag before they yield, closing the check/reserve race.
    if (!canReserveInline(activeRequests, pendingForegroundRequests.size)) return { skipped: true };
    const settings = resolveTask(prefs, 'proofread'), controller = new AbortController();
    controller.kind = 'inline-grammar';
    let finished; controller.finished = new Promise(resolve => { finished = resolve; });
    activeRequests.set(request.id, controller);
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 60000);
    try {
      return await runInlineProofread(providers, settings, await getKey(settings), request, controller.signal);
    } catch (error) {
      if (controller.signal.aborted && !timedOut) return { skipped: true };
      if (timedOut) throw new Error('AI grammar check timed out. Try a faster proofreading model.', { cause: error });
      throw new Error(error.message, { cause: error });
    } finally { clearTimeout(timeout); if (activeRequests.get(request.id) === controller) activeRequests.delete(request.id); finished(); }
  });
  handle('proofread:cancel-inline', (_event, id) => cancelInline(activeRequests, id));
  handle('cancel', cancelAll);
  handle('agent:run', async (_event, request) => {
    if (!prefs.enabled) throw new Error('Enable AI writing assistance first.');
    if (!request || typeof request.instruction !== 'string' || !request.instruction.trim() || request.instruction.length > 16000) throw new Error('Enter a writing request.');
    validateProject(request.project);
    if (store.project && store.project.id !== request.project.id) throw new Error('The requested document is no longer open.');
    const settings = resolveTask(prefs, 'chat'), id = request.id || `agent-${Date.now()}`, controller = new AbortController();
    controller.kind = 'agent';
    let finished; controller.finished = new Promise(resolve => { finished = resolve; });
    const timeout = setTimeout(() => controller.abort(), 240000);
    try {
      await reserveForegroundRequest(id, controller, 'Finish or cancel the current AI request first.');
      const refs = await referenceLibrary.refresh((request.project.references || []).filter(reference => reference.enabled !== false), { verifyContents: settings.provider === 'codex', signal: controller.signal, maxCharacters: 40 * 1024 * 1024 });
      if (refs.warnings.length) win?.webContents.send('command', `reference-warning:${refs.warnings.join(' ')}`);
      return await runWritingAgent({ ...request, references: refs.references, settings, key: await getKey(settings), signal: controller.signal, onProgress: activity => win?.webContents.send('command', `agent-progress:${JSON.stringify({ requestId: id, ...activity })}`) });
    } catch (error) { throw new Error(controller.signal.aborted ? 'Assistant stopped. No pending edits were applied.' : error.message, { cause: error }); }
    finally { clearTimeout(timeout); if (activeRequests.get(id) === controller) activeRequests.delete(id); finished(); }
  });
  handle('probe', (_e, draft) => providerProbe(draft));
  handle('provider:models', (_e, draft) => providerProbe(draft));
  handle('provider:connect', async (_e, task = 'continue') => {
    const settings = draftConnection(task);
    const key = typeof task === 'object' && task.apiKey?.trim() || (task.clearKey ? '' : await getKey(settings));
    return providers.connect(settings, key);
  });
  handle('provider:status', async (_e, task = 'continue') => {
    const settings = draftConnection(task);
    return settings.provider === 'codex' ? providers.connectionStatus(settings) : providerProbe(task);
  });
  handle('provider:reconnect', async (_e, task = 'continue') => {
    if (activeRequests.size) throw new Error('Finish or cancel the current AI request before reconnecting.');
    const settings = draftConnection(task);
    if (settings.provider === 'codex') await providers.disconnect?.();
    return providers.connect(settings, typeof task === 'object' && task.apiKey?.trim() || (task.clearKey ? '' : await getKey(settings)));
  });
  handle('provider:login', async (_e, task = 'continue') => {
    const settings = draftConnection(task);
    if (settings.provider !== 'codex') throw new Error('This connection uses an API key or a local server.');
    const result = await providers.login(settings);
    if (result.authUrl) {
      const url = new URL(result.authUrl);
      if (url.protocol !== 'https:' || !(['openai.com', 'chatgpt.com'].some(host => url.hostname === host || url.hostname.endsWith('.' + host)))) throw new Error('Codex returned an unexpected sign-in address.');
      await shell.openExternal(url.toString());
    }
    return result;
  });
  handle('fonts:list', () => fontList ||= listFonts());
  const localIdle = () => { if (activeRequests.size) throw new Error('Finish or cancel the current AI request before changing local models.'); };
  const ggufFiles = new Map();
  handle('local:status', () => localModels.status());
  handle('local:configure', (_event, update) => { localIdle(); if (update?.modelDirectory !== undefined) throw new Error('Use the model folder chooser.'); return localModels.configure(update); });
  handle('local:folder', async (_event, location) => {
    localIdle(); await localModels.init(); let directory;
    if (location === 'detected') directory = '';
    else if (location === 'wraiter') directory = path.join(localModels.root, 'models');
    else if (location === 'browse') { const result = await dialog.showOpenDialog(win, { title: 'Choose an Ollama model folder (contains manifests and blobs)', defaultPath: localModels.directory, properties: ['openDirectory'] }); if (result.canceled) return null; directory = result.filePaths[0]; }
    else throw new Error('Choose a model folder source.');
    return localModels.configure({ modelDirectory: directory });
  });
  handle('local:start', async () => { localIdle(); await localModels.start(); return localModels.status(); });
  handle('local:stop', async () => { localIdle(); if (localModels.job) throw new Error('Cancel the local-model operation first.'); await localModels.stop(); return localModels.status(); });
  handle('local:unload', (_event, name) => { localIdle(); return localModels.unload(name); });
  handle('local:release', (_event, flavor) => localModels.runtimeRelease(flavor));
  handle('local:install', (_event, flavor) => { localIdle(); return localModels.install(flavor); });
  handle('local:cancel', () => localModels.cancel());
  handle('local:catalog-info', (_event, name) => localModels.catalogInfo(name));
  handle('local:pull', (_event, name) => { localIdle(); return localModels.pull(name); });
  handle('local:choose-gguf', async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Add a GGUF model', properties: ['openFile'], filters: [{ name: 'GGUF model', extensions: ['gguf'] }] });
    if (result.canceled) return null;
    const source = await localModels.inspectGGUF(result.filePaths[0]), token = require('node:crypto').randomUUID();
    ggufFiles.clear(); ggufFiles.set(token, source.path); return { token, name: source.name, bytes: source.bytes };
  });
  handle('local:import', (_event, token, name) => { localIdle(); const file = ggufFiles.get(token); if (!file) throw new Error('Choose the GGUF file again.'); return localModels.importGGUF(file, name); });
  handle('shortcuts:capture', (_event, capturing) => { win?.webContents.setIgnoreMenuShortcuts(capturing === true); return true; });
  handle('document:language', (_e, language) => setDocumentLanguage(language));
  handle('git:list', (_e, projectId) => {
    const project = projectId ? workspace.entries.find(entry => entry.store.project?.id === projectId)?.store.project : store.project;
    return project ? storyHistory.list(project.id) : { available: true, entries: [] };
  });
  handle('git:revision', (_e, revision) => { if (!store.project) throw new Error('Open a manuscript first.'); return gitHistory.revision(store.project.id, revision); });
  handle('git:activate-revision', (_e, revision) => { if (!store.project) throw new Error('Open a manuscript first.'); return gitHistory.activateRevision(store.project.id, revision); });
  handle('git:label', (_e, revision, metadata) => { if (!store.project) throw new Error('Open a manuscript first.'); return gitHistory.updateLabel(store.project.id, revision, metadata); });
  handle('checkpoint:summarize', (_e, payload) => {
    if (!store.project || payload?.after?.id !== store.project.id) throw new Error('The requested manuscript is no longer open.');
    return describeCheckpoint(payload);
  });
  handle('git:prepare-merge', (_e, tabId, projectId, sourceRevision) => serial(async () => {
    const target = workspace.documentEntry(tabId, projectId).store.project;
    const context = await gitHistory.prepareMerge(projectId, sourceRevision);
    return { ...context, targetFingerprint: contentFingerprint(target), targetSequence: target.historySequence };
  }));
  handle('git:advise-merge', async (_e, tabId, projectId, expected, requestId) => {
    if (!prefs.enabled) throw new Error('Enable AI writing assistance in Settings → Connections to suggest a merge.');
    if (typeof requestId !== 'string' || !/^story-merge-[a-f0-9-]{36}$/.test(requestId)) throw new Error('Invalid merge request.');
    const target = workspace.documentEntry(tabId, projectId).store.project;
    if (target.historySequence !== expected.targetSequence || contentFingerprint(target) !== expected.targetFingerprint) throw new Error('The draft changed. Reopen the merge.');
    const controller = new AbortController(); controller.kind = 'story-merge'; controller.requestId = requestId;
    let finished; controller.finished = new Promise(resolve => { finished = resolve; });
    const timeout = setTimeout(() => controller.abort(), 240000);
    try {
      await reserveForegroundRequest(requestId, controller, 'Finish the current AI request before suggesting a merge.');
      const context = await gitHistory.prepareMerge(projectId, expected.sourceRevision);
      if (context.headRevision !== expected.headRevision || context.branch !== expected.branch) throw new Error('The path changed. Reopen the merge.');
      const { incomingWriting, suggestStoryPlacements } = await import('./story-merge.mjs');
      const candidates = incomingWriting(context.base, target, context.source);
      if (!candidates.length) throw new Error('This version has no new or revised passages to place. Use Normal merge for its other changes.');
      const settings = resolveTask(prefs, 'chat'), key = await getKey(settings);
      return await suggestStoryPlacements(target, candidates, prompt => providers.generateStructured(settings, key, prompt, controller.signal), controller.signal);
    } finally { clearTimeout(timeout); if (activeRequests.get(requestId) === controller) activeRequests.delete(requestId); finished(); }
  });
  handle('git:cancel-advice', (_e, requestId) => cancelRequests(controller => controller.kind === 'story-merge' && controller.requestId === requestId));
  handle('git:apply-merge', (_e, tabId, context, project, event, title) => serial(async () => {
    validateProject(project);
    const targetStore = workspace.documentEntry(tabId, project.id).store, target = targetStore.project;
    const { totalEvents } = await editJournal.read(project.id, 0);
    if (target.historySequence !== context.targetSequence || contentFingerprint(target) !== context.targetFingerprint || totalEvents !== target.historySequence) throw new Error('The draft changed. Reopen the merge to review it again.');
    if (project.historySequence !== totalEvents + (event ? 1 : 0) || (event && (event.kind !== 'edit' || event.entry?.kind !== 'project' || event.sequence !== project.historySequence))) throw new Error('The merge does not match the editing journal.');
    const label = 'Merge · ' + String(title || 'Writing branch').replace(/[\x00-\x1f]+/g, ' ').slice(0, 180);
    const result = await gitHistory.commitMerge(target, project, context, label, event, saved => editJournal.append(project.id, [saved]));
    queueCheckpointLabel({ id: project.id, before: target, after: project, revision: result.revision, label });
    return result;
  }));
  handle('checkpoint:story-passage', (_e, projectId, groupId) => {
    const project = store.project;
    if (project?.id !== projectId) throw new Error('The requested manuscript is no longer open.');
    if (!prefs.enabled) return { status: 'disabled' };
    return storyHistory.describe(project, groupId, describe => withCheckpointModel((settings, key, provider, signal) =>
      !settings && !activeRequests.size && !pendingForegroundRequests.size ? { status: 'unavailable' } : describe(settings, key, provider, signal)));
  });
  handle('git:snapshot', async (_e, project, label) => {
    const result = await serial(async () => {
      await persistDocument(project);
      return gitHistory.record(project, label || 'Manual checkpoint', true);
    });
    if (result.committed) queueCheckpointLabel({ id: project.id, before: result.before, after: project, revision: result.revision, label: label || 'Manual checkpoint' });
    return result;
  });
  handle('export:clipboard', async (_e, payload) => {
    if (!payload || !['txt', 'md', 'html', 'bbcode', 'discord', 'telegram-md', 'telegram-html', 'rich-text', 'deviantart'].includes(payload.format)) throw new Error('This format cannot be exported to clipboard.');
    const validText = value => typeof value === 'string' && Buffer.byteLength(value) <= 100 * 1024 * 1024;
    if (!validText(payload.data)) throw new Error('Invalid or oversized clipboard content.');
    if (['rich-text', 'deviantart'].includes(payload.format)) {
      if (!validText(payload.clipboardHTML) || !validText(payload.clipboardText)) throw new Error('Invalid formatted clipboard content.');
      await clipboard.write([new ClipboardItem({ 'text/plain': payload.clipboardText, 'text/html': payload.clipboardHTML })]);
    } else await clipboard.writeText(payload.data);
    return true;
  });
  handle('export:preview-pdf', async (_e, payload) => {
    if (!payload || payload.format !== 'pdf' || typeof payload.html !== 'string' || Buffer.byteLength(payload.html) > 100 * 1024 * 1024) throw new Error('Invalid or oversized preview content.');
    const directory = await fs.mkdtemp(path.join(app.getPath('temp'), 'wraiter-preview-'));
    const source = path.join(directory, 'document.html'), pdfPath = path.join(directory, 'preview.pdf');
    const sourceURL = pathToFileURL(source).href;
    let renderer, viewer, retained = false;
    try {
      await fs.writeFile(source, payload.html, 'utf8');
      renderer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, javascript: false, partition: path.basename(directory) } });
      renderer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      renderer.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith('data:') || (details.resourceType === 'mainFrame' && details.url === sourceURL)) }));
      await renderer.loadFile(source);
      const pdf = await renderer.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 }, displayHeaderFooter: false, preferCSSPageSize: true });
      await fs.writeFile(pdfPath, pdf);
      await fs.rm(source, { force: true });
      renderer.destroy(); renderer = null;
      viewer = new BrowserWindow({ show: false, width: 1000, height: 800, title: 'Print preview', webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, plugins: true } });
      viewer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await viewer.loadFile(pdfPath);
      viewer.on('closed', () => { fs.rm(directory, { recursive: true, force: true }).catch(() => {}); });
      retained = true;
      viewer.show();
      return true;
    } finally {
      if (renderer && !renderer.isDestroyed()) renderer.destroy();
      if (!retained) {
        if (viewer && !viewer.isDestroyed()) viewer.destroy();
        await fs.rm(directory, { recursive: true, force: true });
      }
    }
  });
  handle('export', async (_e, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid export.');
    const { format, title, data, html } = payload;
    if (!['txt', 'md', 'html', 'pdf', 'docx', 'odt', 'epub', 'bbcode', 'discord', 'telegram-md', 'telegram-html', 'rich-text'].includes(format)) throw new Error('Unsupported export.');
    if (typeof title !== 'string' || title.length > 2000) throw new Error('Invalid export title.');
    const binary = ['docx', 'odt', 'epub'].includes(format);
    if (format === 'pdf' ? typeof html !== 'string' || Buffer.byteLength(html) > 100 * 1024 * 1024 : binary ? !(data instanceof Uint8Array || data instanceof ArrayBuffer) || data.byteLength > 100 * 1024 * 1024 : typeof data !== 'string' || Buffer.byteLength(data) > 100 * 1024 * 1024) throw new Error('Invalid or oversized export content.');
    const extension = ['bbcode', 'discord', 'telegram-md', 'telegram-html'].includes(format) ? 'txt' : format === 'rich-text' ? 'html' : format;
    const result = await dialog.showSaveDialog(win, { title: `Export ${format.toUpperCase()}`, defaultPath: `${safeFilename(title)}.${extension}`, filters: [{ name: format.toUpperCase(), extensions: [extension] }] });
    if (result.canceled) return null;
    const target = result.filePath.toLowerCase().endsWith(`.${extension}`) ? result.filePath : `${result.filePath}.${extension}`;
    if (workspace.findPath(target) || path.extname(target).toLowerCase() === '.wraiter') throw new Error('Choose an export filename separate from all open manuscripts.');
    if (format === 'pdf') {
      // Long manuscripts and embedded images can exceed Chromium's data URL limit.
      const directory = await fs.mkdtemp(path.join(app.getPath('temp'), 'wraiter-print-'));
      const source = path.join(directory, 'document.html');
      const sourceURL = pathToFileURL(source).href;
      let print;
      try {
        await fs.writeFile(source, html, 'utf8');
        print = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, javascript: false, partition: path.basename(directory) } });
        print.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        print.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith('data:') || (details.resourceType === 'mainFrame' && details.url === sourceURL)) }));
        await print.loadFile(source);
        const pdf = await print.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 }, displayHeaderFooter: false, preferCSSPageSize: true });
        await atomicWrite(target, pdf);
      } finally {
        try { if (print && !print.isDestroyed()) print.destroy(); }
        finally { await fs.rm(directory, { recursive: true, force: true }); }
      }
    } else await atomicWrite(target, binary ? Buffer.from(data) : String(data));
    return target;
  });
  handle('reveal', () => { if (store.currentPath) shell.showItemInFolder(store.currentPath); });
  handle('finish-close', async (_e, project, payload, events) => {
    if (closing) return true;
    if (closeFinishing) return false;
    closeFinishing = true; clearTimeout(closeTimer);
    try { if (project) await serial(() => persistDocument(project, payload, events, { automaticCheckpoint: true })); else await writeQueue; }
    catch (error) {
      const result = await dialog.showMessageBox(win, { type: 'warning', message: 'The latest save needs attention', detail: error.message, buttons: ['Keep writing', 'Close anyway'], defaultId: 0, cancelId: 0 });
      if (result.response === 0) { closePending = false; closeFinishing = false; return false; }
    }
    await cancelAll();
    await gitHistory.flush();
    await checkpointFallbackQueue;
    await providers.shutdown?.();
    await closeWindow(); return true;
  });
  ipcMain.on('review:state', (_event, state) => { if (typeof state?.tracking === 'boolean' && typeof state?.blocked === 'boolean' && (state.tracking !== reviewMenuState.tracking || state.blocked !== reviewMenuState.blocked)) { reviewMenuState = { tracking: state.tracking, blocked: state.blocked }; updateMenu(); } });
  ipcMain.on('window', (_e, action) => { if (action === 'minimize') win.minimize(); else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize(); else if (action === 'close') win.close(); });
});
app.on('window-all-closed', () => app.quit());
let grammarQuitPending = false, grammarQuitComplete = false;
app.on('before-quit', event => {
  if (grammarQuitComplete) return;
  event.preventDefault();
  // Finish the existing save/close flow before permanently stopping engines.
  // A cancelled close must leave the open editor fully functional.
  if (win && !closing) { win.close(); return; }
  if (grammarQuitPending) return;
  grammarQuitPending = true;
  offlineGrammar.stop();
  for (const controller of activeRequests.values()) controller.abort();
  neuralGrammar.stop({ permanent: true }).then(stopped => {
    grammarQuitComplete = true;
    if (stopped) app.quit();
    else {
      // Documents have finished saving. If native teardown exceeds its bound,
      // exit the process instead of force-terminating a live native worker.
      diagnostics.error('grammar.neural-shutdown-timeout', new Error('The local neural grammar model did not stop in time.'));
      app.exit(0);
    }
  });
});
} catch (error) {
  // Electron's entry-module loader can emit uncaughtException directly rather
  // than passing through Node's monitor. Record synchronous boot failures here.
  if (primaryInstance) {
    diagnostics.error('app.startup-failed', error);
    diagnostics.incident('app.startup-failed', error);
  }
  throw error;
}
