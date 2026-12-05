const { contextBridge, ipcRenderer, webUtils } = require('electron');
const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('wraiter', {
  submitSuggestion: invoke('cloud:suggest'),
  platform: 'desktop',
  os: process.platform,
  cloudSocialProviders: invoke('cloud:social-providers'), cloudSocialMethods: invoke('cloud:social-methods'), cloudSocialStart: invoke('cloud:social-start'), cloudSocialCancel: invoke('cloud:social-cancel'), cloudSocialUnlink: invoke('cloud:social-unlink'), cloudSocialProof: invoke('cloud:social-proof'),
  cloudStatus: invoke('cloud:status'), cloudLogin: invoke('cloud:login'), cloudLogout: invoke('cloud:logout'), cloudList: invoke('cloud:list'), cloudUpload: invoke('cloud:upload'), cloudOpen: invoke('cloud:open'),
  cloudVaultDisableEncryption: invoke('cloud:vault-disableEncryption'),
  cloudVaultStartPairing: invoke('cloud:vault-startPairing'), cloudVaultCheckPairing: invoke('cloud:vault-checkPairing'),
  cloudVaultCancelPairing: invoke('cloud:vault-cancelPairing'), cloudVaultApproveDevice: invoke('cloud:vault-approveDevice'),
  cloudStorage: invoke('cloud:storage'), cloudMove: invoke('cloud:move'),
  cloudVaultStatus: invoke('cloud:vault-status'), cloudVaultPrepare: invoke('cloud:vault-prepare'), cloudVaultCommit: invoke('cloud:vault-commit'), cloudVaultUnlock: invoke('cloud:vault-unlock'), cloudVaultLock: invoke('cloud:vault-lock'), cloudVaultMigrate: invoke('cloud:vault-migrate'),
  reviewMenuState: state => ipcRenderer.send('review:state', state),
  diagnosticsStatus: invoke('diagnostics:status'), openLogFolder: invoke('diagnostics:open-folder'), openCrashDumpFolder: invoke('diagnostics:open-crash-folder'),
  logSurface: (kind, name, opened) => ipcRenderer.send('diagnostics:surface', kind, name, opened),
  logSlowTab: (outgoingMs, openingMs, paintMs) => ipcRenderer.send('diagnostics:slow-tab', outgoingMs, openingMs, paintMs),
  reportError: (source, error) => ipcRenderer.send('diagnostics:error', source, error),
  externalFilesReady: invoke('external-files:ready'), nextExternalFile: invoke('external-files:next'), openExternalFile: invoke('external-files:open'), completeExternalFile: invoke('external-files:complete'),
  setupInstall: invoke('setup:install'), setupCancel: invoke('setup:cancel'), setupHelp: invoke('setup:help'), setupChoose: invoke('setup:choose'), setupClaudeLogin: invoke('setup:claude-login'), setupTest: invoke('setup:test'),
  boot: invoke('boot'), getRecents: invoke('recent:list'), clearRecents: invoke('recent:clear'), open: invoke('open'), openRecent: invoke('open-recent'), save: invoke('save'),
  rememberWorkspaceLayout: invoke('workspace:layout'), layoutPaneProjects: invoke('workspace:layout-projects'),
  activateProject: invoke('workspace:activate'), focusProject: invoke('workspace:focus'), closeProject: invoke('workspace:close'), rememberProjectView: invoke('workspace:view'), reloadProject: invoke('workspace:reload'),
  documentFileStatus: invoke('workspace:file-status'),
  autosave: invoke('autosave'), persistChat: invoke('chat:persist'), newProject: invoke('new-project'), exportFile: invoke('export'), exportClipboard: invoke('export:clipboard'), previewPDF: invoke('export:preview-pdf'),
  bindNative: invoke('native:bind'), chooseSaveTarget: invoke('save:choose'), saveEncoded: invoke('save:encoded'), loadEditHistory: invoke('history:load'), loadEditHistoryPage: invoke('history:page'), appendEditHistory: invoke('history:append'), restartEditHistory: invoke('history:restart'), runAgent: invoke('agent:run'),
  reference: invoke('reference'), image: invoke('image'), settings: invoke('settings'),
  reorderProjects: invoke('workspace:reorder'), tabFileAction: invoke('workspace:file-action'), openLink: invoke('link:open'),
  openDroppedDocument: file => ipcRenderer.invoke('drop:open', webUtils.getPathForFile(file)),
  addDroppedReference: file => ipcRenderer.invoke('drop:reference', webUtils.getPathForFile(file)),
  generate: invoke('generate'), proofread: invoke('proofread:run'), inlineGrammar: invoke('proofread:inline'), cancelInlineGrammar: invoke('proofread:cancel-inline'), thesaurus: invoke('thesaurus:lookup'), cancel: invoke('cancel'), probe: invoke('probe'),
  connectionStatus: invoke('provider:status'), connectProvider: invoke('provider:connect'), reconnectProvider: invoke('provider:reconnect'), loginProvider: invoke('provider:login'), listModels: invoke('provider:models'),
  listFonts: invoke('fonts:list'), setDocumentLanguage: invoke('document:language'), setShortcutCapture: invoke('shortcuts:capture'),
  offlineDictionaryWords: invoke('offline-dictionary:words'), addOfflineDictionaryWord: invoke('offline-dictionary:add'), offlineGrammar: invoke('offline-grammar:check'),
  personalGrammarExceptions: invoke('grammar-exceptions:list'), addPersonalGrammarException: invoke('grammar-exceptions:add'),
  removePersonalGrammarException: invoke('grammar-exceptions:remove'),
  updatePersonalGrammarException: invoke('grammar-exceptions:edit'),
  removeOfflineDictionaryWord: invoke('offline-dictionary:remove'), updateOfflineDictionaryWord: invoke('offline-dictionary:edit'),
  onOfflineDictionaryChanged(callback) {
    const listener = () => callback();
    ipcRenderer.on('offline-dictionary:changed', listener);
    return () => ipcRenderer.removeListener('offline-dictionary:changed', listener);
  },
  localStatus: invoke('local:status'), configureLocal: invoke('local:configure'), localFolder: invoke('local:folder'), startLocal: invoke('local:start'), stopLocal: invoke('local:stop'), unloadLocal: invoke('local:unload'), localRelease: invoke('local:release'), installLocal: invoke('local:install'), cancelLocal: invoke('local:cancel'), localCatalogInfo: invoke('local:catalog-info'), pullLocal: invoke('local:pull'), chooseGGUF: invoke('local:choose-gguf'), importGGUF: invoke('local:import'),
  onLocalProgress: callback => { const listener = (_event, value) => callback(value); ipcRenderer.on('local-progress', listener); return () => ipcRenderer.removeListener('local-progress', listener); },
  listGitHistory: invoke('git:list'), getGitRevision: invoke('git:revision'), commitGitSnapshot: invoke('git:snapshot'), activateGitRevision: invoke('git:activate-revision'), updateGitCheckpointLabel: invoke('git:label'), summarizeCheckpoint: invoke('checkpoint:summarize'),
  describeStoryPassage: invoke('checkpoint:story-passage'),
  prepareGitMerge: invoke('git:prepare-merge'), applyGitMerge: invoke('git:apply-merge'),
  adviseGitMerge: invoke('git:advise-merge'), cancelGitMergeAdvice: invoke('git:cancel-advice'),
  chooseCodex: () => ipcRenderer.invoke('setup:choose', 'codex'), reveal: invoke('reveal'), finishClose: invoke('finish-close'),
  window: action => ipcRenderer.send('window', action),
  onEditorMenu: callback => {
    const listener = async (_event, request) => {
      let context = null;
      try { context = await callback(request); } catch {}
      ipcRenderer.send('editor-menu:reply', { id: request.id, context });
    };
    ipcRenderer.on('editor-menu:request', listener);
    return () => ipcRenderer.removeListener('editor-menu:request', listener);
  },
  onEditorMenuAction: callback => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('editor-menu:action', listener);
    return () => ipcRenderer.removeListener('editor-menu:action', listener);
  },
  onCommand: callback => { const listener = (_event, command) => callback(command); ipcRenderer.on('command', listener); return () => ipcRenderer.removeListener('command', listener); }
});
