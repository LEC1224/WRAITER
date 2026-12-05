const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { atomicWrite, validateProject } = require('./core.cjs');
const { requireSecureStorage } = require('./secure-storage.cjs');
const { browserLogin } = require('./social-login.cjs');
const vaultCrypto = import('../src/cloud-vault.js');
const vaultModule = import('../src/vault-access.js');
const providerModule = import('../src/provider-storage.js');

const CLOUD_ORIGIN = 'https://wraiter.lecani.se';
const digest = value => createHash('sha256').update(String(value)).digest('hex');
const vaultIdentity = vault => vault && digest(JSON.stringify(vault.version === 3 ? vault.keyCheck : vault));
const documentId = value => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(value)) throw new Error('Invalid cloud document.');
  return encodeURIComponent(value);
};

// The browser never receives the device token. Only an encrypted token is kept
// on disk, and requests can only go to the first-party HTTPS service.
class CloudClient {
  constructor(directory, { safeStorage, openExternal, fetch: request = globalThis.fetch } = {}) {
    this.filename = path.join(directory, 'cloud-account.json'); this.safeStorage = safeStorage;
    this.fetch = request; this.openExternal = openExternal; this.socialPending = null; this.state = null; this.matchesPassword = null; this.clearUnlocked();
  }
  clearUnlocked() { this.vaultKey = null; this.vaultUserId = null; this.vaultFingerprint = null; this.migration = null; this.access = null; }
  async lockVault(preserveRemembered = false) {
    this.clearUnlocked();
    const state = await this.load();
    if (state?.keyCache && !(preserveRemembered && state.keyCache.privateVault)) {
      const { keyCache, ...withoutCache } = state;
      try { await this.persist(withoutCache); }
      catch (error) { this.state = null; await fs.rm(this.filename, { force: true }); throw error; }
    }
    return { unlocked: false };
  }
  async load() {
    if (this.state) return this.state;
    try {
      const saved = JSON.parse(await fs.readFile(this.filename, 'utf8'));
      if (saved.version !== 1 || typeof saved.encrypted !== 'string') throw new Error('Invalid saved cloud account.');
      this.state = JSON.parse(this.safeStorage.decryptString(Buffer.from(saved.encrypted, 'base64')));
    } catch (error) { if (error.code !== 'ENOENT') throw new Error('Your saved cloud sign-in could not be unlocked. Sign out and sign in again.'); }
    return this.state;
  }
  async persist(state) {
    requireSecureStorage(this.safeStorage);
    await atomicWrite(this.filename, JSON.stringify({ version: 1, encrypted: this.safeStorage.encryptString(JSON.stringify(state)).toString('base64') }));
    this.state = state;
  }
  async request(route, options={}) {
    if (!route.startsWith('/api/documents') && !route.includes('/external/')) return this.rawRequest(route,options);
    const state=await this.load();
    const bound={...options,expectedUserId:options.expectedUserId || state?.userId,expectedToken:options.expectedToken || state?.token};
    return (await this.providerTransport()).dispatch(route,bound,bound.expectedUserId,this.providerSession===bound.expectedToken);
  }
  async providerTransport() {
    const {providerStorage}=await providerModule;
    this.transport ||= providerStorage((route,options)=>this.rawRequest(route,options),this.fetch);
    return this.transport;
  }
  async manageStorage({action,input={}}) {
    const state=await this.load();
    if (!state?.token) throw new Error('Sign in before choosing storage.');
    return (await this.providerTransport()).manage(action,input,state.userId,{expectedUserId:state.userId,expectedToken:state.token});
  }
  async moveDocument({id,destination}) {
    const {state,key,storageId}=await this.unlocked(), saved=await this.get(id);
    const journal=Array.isArray(saved.journal) ? saved.journal : saved.journal?.events;
    const sealed=await (await vaultCrypto).sealDocument(key,state.userId,id,{project:saved.project,journal});
    const result=await this.request('/api/documents/'+documentId(id),{method:'PUT',destination,expectedUserId:state.userId,expectedToken:state.token,storageId,body:{id,baseRevision:saved.revision,sealed}});
    await this.sameAccount(state);
    const latest=await this.load(), links={...latest.links};
    for (const [local,link] of Object.entries(links)) if (link.id===id && link.revision===saved.revision) links[local]={...link,revision:result.revision};
    await this.persist({...latest,links});
    return result;
  }
  async rawRequest(route, { method = 'GET', body, anonymous = false, expectedUserId, expectedToken, storageId } = {}) {
    const state = anonymous ? null : await this.load();
    if (!anonymous && !state?.token) throw new Error('Sign in to your WRAITER cloud account first.');
    if (expectedUserId && state?.userId !== expectedUserId) throw new Error('Your cloud account changed. Sign in and unlock its document vault again.');
    if (expectedToken && state?.token !== expectedToken) throw new Error('Your cloud sign-in changed. Try again from its current session.');
    const response = await this.fetch(CLOUD_ORIGIN + route, {
      method, redirect: 'error', signal: AbortSignal.timeout(120000),
      headers: { 'X-Wraiter-Request': '1', 'X-Wraiter-Vault-Version': '3', 'X-Wraiter-Storage-Version': '1', 'X-Wraiter-Provider-Storage':'1', ...(storageId && { 'X-Wraiter-Storage': storageId }), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(state?.token ? { Authorization: `Bearer ${state.token}` } : {}), ...(expectedUserId ? { 'X-Wraiter-User': expectedUserId } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !anonymous && this.state?.token === state.token) await this.lockVault(true);
      const error = new Error(response.status === 409 && result.code !== 'STORAGE_CONFLICT' && route.startsWith('/api/documents') ? 'This cloud document changed on another device. Open its current cloud copy, or upload this draft as a new document to preserve both.' : String(result.error || result.message || `Cloud request failed (${response.status}).`));
      error.code = response.status; throw error;
    }
    return result;
  }
  async status() {
    const state = await this.load();
    if (!state?.token) return { connected: false, origin: CLOUD_ORIGIN };
    try {
      const account=await this.request('/api/auth/me',{expectedUserId:state.userId,expectedToken:state.token});
      await this.sameAccount(state);
      this.providerSession=account.providerStorage ? state.token : null;
      return {...account,connected:true,origin:CLOUD_ORIGIN,vault:await this.vaultStatus()};
    }
    catch (error) { if (error.code === 401) return { connected: false, origin: CLOUD_ORIGIN, message: 'Your cloud sign-in expired. Sign in again.' }; throw error; }
  }
  cancelSocial() { this.socialPending?.abort(new Error('Desktop sign-in cancelled.')); }
  async socialStart({ provider, intent = 'signin' }, serialize = action => action()) {
    if (!['google', 'facebook', 'github'].includes(provider) || !['signin','link','reauth','storage'].includes(intent)) throw new Error('Choose an available sign-in method.');
    requireSecureStorage(this.safeStorage);
    this.cancelSocial();
    const controller = new AbortController(); this.socialPending = controller;
    try {
      const initial = await this.load();
      const options = intent === 'signin' ? { anonymous: true } : { expectedUserId: initial?.userId, expectedToken: initial?.token };
      const proof = await browserLogin({
        signal: controller.signal, open: this.openExternal, origin: CLOUD_ORIGIN,
        start: values => this.request('/api/social/native/start', { ...options, method: 'POST', body: { provider, intent, ...values } })
      });
      return await serialize(async () => {
        controller.signal.throwIfAborted();
        if ((await this.load())?.token !== initial?.token) throw new Error('Your WRAITER account changed. Start sign-in again.');
        const result = await this.request('/api/social/native/redeem', { ...options, method: 'POST', body: proof });
        controller.signal.throwIfAborted();
        return intent === 'signin' ? this.acceptLogin(result) : { ok: true };
      });
    } finally { if (this.socialPending === controller) this.socialPending = null; }
  }
  async login({ email, password } = {}) {
    this.cancelSocial();
    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 320 || password.length > 1024) throw new Error('Enter your email and password.');
    requireSecureStorage(this.safeStorage);
    const result = await this.request('/api/auth/login', { method: 'POST', anonymous: true, body: { email, password, device: true } });
    return this.acceptLogin(result, password);
  }
  async acceptLogin(result, password) {
    if (typeof result.token !== 'string' || !result.user?.id) throw new Error('The cloud server did not return a device sign-in.');
    const old = await this.load().catch(() => null);
    this.clearUnlocked();
    await this.persist({ token: result.token, userId: result.user.id, links: old?.userId === result.user.id ? old.links || {} : {}, ...(old?.userId === result.user.id && old.keyCache?.privateVault ? { keyCache: old.keyCache } : {}) });
    this.matchesPassword = password ? await (await vaultModule).loginPasswordCheck(password) : null;
    if (password) await this.prepareAccountVault(password);
    return this.status();
  }
  async logout() {
    this.cancelSocial();
    try { const state = await this.load().catch(() => null); if (state?.token) await this.request('/api/auth/logout', { method: 'POST', body: {}, expectedUserId: state.userId, expectedToken: state.token }); }
    finally { this.clearUnlocked(); this.matchesPassword = null; this.state = null; await fs.rm(this.filename, { force: true }); }
    return { connected: false, origin: CLOUD_ORIGIN };
  }
  async vaultStatus() {
    const state = await this.load(), result = await this.request('/api/vault', { expectedUserId: state?.userId, expectedToken: state?.token });
    await this.sameAccount(state);
    const fingerprint = result.vault && digest(JSON.stringify(result.vault));
    const identity = vaultIdentity(result.vault);
    if (this.vaultKey && (this.vaultUserId !== state.userId || this.vaultFingerprint !== identity)) this.clearUnlocked();
    if (!this.vaultKey && result.vault?.version === 4) {
      const key = await (await vaultCrypto).openUnencryptedStorage(result.vault);
      await this.sameAccount(state);
      this.vaultKey = key; this.vaultUserId = state.userId; this.vaultFingerprint = identity;
    }
    const cache = state.keyCache;
    const remembered = result.vault?.version === 3 && cache?.privateVault === identity;
    if (!this.vaultKey && cache?.userId === state.userId && (remembered || (cache.session === digest(state.token) && cache.vault === fingerprint))) {
      const raw = Buffer.from(state.keyCache.key, 'base64');
      try {
        if (raw.length !== 32) throw new Error('Invalid cached document key.');
        const key = await globalThis.crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
        if (result.vault.version === 3) await (await vaultCrypto).verifyVaultKey(state.userId, result.vault, key);
        await this.sameAccount(state); this.vaultKey = key;
        this.vaultUserId = state.userId; this.vaultFingerprint = identity;
      } catch (error) { await this.sameAccount(state); await this.lockVault(); }
      finally { raw.fill(0); }
    }
    if (!this.access || this.access.state.revision !== result.revision || JSON.stringify(this.access.state.vault) !== JSON.stringify(result.vault)) {
      const { VaultAccess } = await vaultModule;
      await this.sameAccount(state);
      const access = new VaultAccess({
        userId: state.userId, state: result, matchesPassword: this.matchesPassword,
        request: (route, options) => this.request(route, { storageId: access.state.storageId, ...options, expectedUserId: state.userId, expectedToken: state.token }),
        isCurrent: () => this.access === access && this.state?.token === state.token,
        getKey: () => this.vaultKey,
        install: (key, saved, remember) => this.installVaultKey(state, saved.vault, key, remember)
      });
      this.access = access;
    }
    return { remembered: Boolean(cache), exists: Boolean(result.vault), unlockMethod: result.vault?.unlockMethod, version: result.vault?.version, unlocked: Boolean(this.vaultKey && this.vaultUserId === state.userId), revision: result.revision, legacyDocuments: result.legacyDocuments || 0, migration: this.migration, needsLegacyMigration: result.vault?.version === 1, canUseRecoveryKey: Boolean(result.vault?.recovery) };
  }
  async unlocked() {
    const state = await this.load();
    if (state?.token && !this.vaultKey) await this.status();
    if (!state?.token || !this.vaultKey || this.vaultUserId !== state.userId) throw new Error('Open the cloud library and unlock your documents on this device.');
    return { state, key: this.vaultKey, storageId: this.access?.state.storageId };
  }
  async sameAccount(state) {
    const current = await this.load();
    if (current?.userId !== state.userId || current?.token !== state.token) throw new Error('Your cloud account changed. Unlock its document vault again.');
  }
  async cacheVaultKey(state, vault, key) {
    const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', key));
    try {
      await this.sameAccount(state); const latest = await this.load();
      await this.persist({ ...latest, keyCache: { userId: state.userId, ...(vault.version === 3 ? { privateVault: vaultIdentity(vault) } : {}), session: digest(state.token), vault: digest(JSON.stringify(vault)), key: Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('base64') } });
    } finally { raw.fill(0); }
  }
  async installVaultKey(state, vault, key, remember) {
    await this.sameAccount(state);
    if (remember) await this.cacheVaultKey(state, vault, key);
    else if (this.state.keyCache) { const { keyCache, ...rest } = this.state; await this.persist(rest); }
    await this.sameAccount(state);
    this.vaultKey = key; this.vaultUserId = state.userId; this.vaultFingerprint = vaultIdentity(vault);
    if (vault.version === 4) { this.migration = null; return; }
    try { await this.migrateLegacy(); }
    catch (error) { this.migration = { migrated: 0, failures: [{ message: error.message }] }; }
  }
  async prepareAccountVault(password) {
    const status = await this.vaultStatus();
    if (status.unlocked || !status.exists || status.version === 3) return;
    const access = this.access, { vault } = access.state;
    const key = await (await vaultCrypto).unlockVault(access.userId, vault, password).catch(() => null);
    access.checkSession();
    if (key) await access.install(key, access.state, true);
  }
  async vaultAction(action, input) {
    // All operations use the account and revision shown by the last status
    // check. A changed sign-in or another device's write requires a refresh.
    const access = this.access;
    if (!access || !access.isCurrent()) throw new Error('Refresh your cloud library to continue.');
    return access[action](input);
  }
  async migrateLegacy() {
    const { state, key, storageId } = await this.unlocked(), crypto = await vaultCrypto;
    const listing = await this.request('/api/documents', { expectedUserId: state.userId, expectedToken: state.token, storageId }), report = { migrated: 0, failures: [] };
    for (const row of listing.documents.filter(row => row.legacy)) {
      try {
        const saved = await this.request('/api/documents/' + documentId(row.id), { expectedUserId: state.userId, expectedToken: state.token, storageId });
        if (saved.encrypted || saved.sealed) continue;
        validateProject(saved.project);
        const journal = Array.isArray(saved.journal) ? saved.journal : saved.journal?.events;
        if (!Array.isArray(journal)) throw new Error('The existing editing history is invalid. Download this document before continuing.');
        const sealed = await crypto.sealDocument(key, state.userId, row.id, { project: saved.project, journal });
        const result = await this.request('/api/documents/' + documentId(row.id), { method: 'PUT', expectedUserId: state.userId, expectedToken: state.token, storageId, body: { id: row.id, sealed, baseRevision: saved.revision } });
        await this.sameAccount(state);
        const latest = await this.load(), links = Object.fromEntries(Object.entries(latest.links || {}).map(([id, link]) => [id, link.id === row.id && link.revision === saved.revision ? { ...link, revision: result.revision } : link]));
        await this.persist({ ...latest, links }); report.migrated++;
      } catch (error) { report.failures.push({ id: row.id, message: error.message }); }
    }
    await this.sameAccount(state); this.migration = report; return report;
  }
  async list() {
    const { state, key, storageId } = await this.unlocked(), result = await this.request('/api/documents', { expectedUserId: state.userId, expectedToken: state.token, storageId }), crypto = await vaultCrypto;
    const documents = await Promise.all(result.documents.map(async row => {
      if (row.unencrypted) return row;
      if (row.legacy) return { ...row, title: row.title || 'Earlier unencrypted document' };
      try { return { ...row, ...(await crypto.openMetadata(key, state.userId, row.id, row.metadata)) }; }
      catch { return { ...row, title: 'Unable to decrypt document', unreadable: true }; }
    }));
    await this.sameAccount(state); return { ...result, documents };
  }
  async get(id) {
    const { state, key, storageId } = await this.unlocked(), saved = await this.request('/api/documents/' + documentId(id), { expectedUserId: state.userId, expectedToken: state.token, storageId });
    if (saved.legacy) { validateProject(saved.project); await this.sameAccount(state); return saved; }
    const document = await (await vaultCrypto).openStoredDocument(key, state.userId, id, (saved.sealed || saved.unencrypted) ? saved : { sealed: saved });
    validateProject(document.project); await this.sameAccount(state); return { ...saved, ...document };
  }
  async upload(project, journal, asNew = false) {
    validateProject(project);
    const { state, key, storageId } = await this.unlocked(), link = !asNew && state.links && Object.hasOwn(state.links, project.id) ? state.links[project.id] : null;
    // A desktop transfer is a content snapshot with a fresh cloud undo baseline.
    // Its distinct cloud identity avoids overwriting another local/cloud draft;
    // the source manuscript and its complete local journal remain untouched.
    const cloudProject = { ...project, id: link?.projectId || randomUUID() };
    delete cloudProject.historySequence;
    const safeJournal = [];
    const cloudId = link?.id || cloudProject.id, sealed = await (await vaultCrypto).sealDocument(key, state.userId, cloudId, { project: cloudProject, journal: safeJournal });
    if ((await vaultCrypto).isUnencryptedKey(key)) {
      await this.request('/api/storage/check', { expectedUserId: state.userId, expectedToken: state.token, storageId });
    }
    const result = await this.request(link ? '/api/documents/' + documentId(cloudId) : '/api/documents', { method: link ? 'PUT' : 'POST', expectedUserId: state.userId, expectedToken: state.token, storageId, body: { id: cloudId, sealed, ...(link ? { baseRevision: link.revision } : {}) } });
    const id = result.id || result.document?.id;
    if (!id || !Number.isSafeInteger(result.revision)) throw new Error('The cloud save did not return a document revision.');
    await this.sameAccount(state); const current = await this.load();
    await this.persist({ ...current, links: { ...(current.links || {}), [project.id]: { id, revision: result.revision, projectId: cloudProject.id } } });
    return result;
  }
  async link(localId, cloudId, revision, projectId) {
    const state = await this.load();
    await this.persist({ ...state, links: { ...(state.links || {}), [localId]: { id: cloudId, revision, projectId } } });
  }
}
module.exports = { CloudClient, CLOUD_ORIGIN };
