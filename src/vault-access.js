import { createUnencryptedStorage, openStoredDocument, sealDocument, deviceTransfer, newApprovalCode, prepareDeviceVault, preparePrivateVault, unlockVault, verifyVaultKey } from './cloud-vault.js';

// Keep an equality check for this sign-in in memory. It lets us reject password
// reuse locally without retaining the login password or sending a passphrase.
export async function loginPasswordCheck(password) {
  if (!password) return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(password));
  return candidate => crypto.subtle.verify('HMAC', key, signature, encoder.encode(candidate));
}

export class VaultAccess {
  constructor({ userId, state, request, isCurrent, getKey, install, matchesPassword, beforeConversion }) {
    Object.assign(this, { userId, state, request, isCurrent, getKey, install, matchesPassword, beforeConversion });
  }

  checkSession() {
    if (!this.isCurrent()) throw new Error('Your sign-in changed. Open document access again.');
  }

  async currentVault() {
    this.checkSession();
    const latest = await this.request('/api/vault');
    this.checkSession();
    if (latest.revision !== this.state.revision || JSON.stringify(latest.vault) !== JSON.stringify(this.state.vault)) {
      const key = this.getKey();
      if (!key || this.state.vault?.version !== 3 || latest.vault?.version !== 3 ||
          latest.revision <= this.state.revision || JSON.stringify(latest.vault.keyCheck) !== JSON.stringify(this.state.vault.keyCheck)) {
        throw new Error('Your vault changed on another device. Reopen your library before continuing.');
      }
      await verifyVaultKey(this.userId, latest.vault, key);
      this.checkSession();
      if (this.getKey() !== key) throw new Error('Unlock your documents again.');
      this.state = latest;
    }
    return latest;
  }

  async unlock({ secret, recovery = false, remember = false }) {
    const { vault } = await this.currentVault();
    if (!vault) throw new Error('Set up document access first.');
    const key = await unlockVault(this.userId, vault, secret, { recovery });
    if (vault.version === 3) await verifyVaultKey(this.userId, vault, key);
    await this.currentVault();
    await this.install(key, this.state, remember);
  }

  async startPairing() {
    const attempt = Symbol();
    this.pairingAttempt = attempt;
    const state = await this.currentVault();
    if (this.getKey()) throw new Error('This device already has document access.');
    const code = newApprovalCode();
    const transfer = await deviceTransfer(this.userId, state, code);
    const receiver = await transfer.receiver();
    this.checkSession();
    if (this.pairingAttempt !== attempt) throw new Error('A newer approval request was started.');
    const deadline = Date.now() + 5 * 60_000;
    await this.request('/api/device-approvals', {
      method: 'POST', body: { id: transfer.id, revision: state.revision, recipient: receiver.recipient }
    });
    this.checkSession();
    if (this.pairingAttempt !== attempt) throw new Error('A newer approval request was started.');
    this.pending = { id: transfer.id, open: receiver.open, deadline };
    return { id: transfer.id, code, expiresAt: deadline };
  }

  async approveDevice(code) {
    const state = await this.currentVault(), key = this.getKey();
    if (!key) throw new Error('Unlock your documents on this device before approving another one.');
    const transfer = await deviceTransfer(this.userId, state, code);
    this.checkSession();
    const { recipient } = await this.request('/api/device-approvals/' + transfer.id + '/recipient');
    this.checkSession();
    const envelope = await transfer.seal(key, recipient);
    this.checkSession();
    if (key !== this.getKey()) throw new Error('Unlock your documents again.');
    await this.request('/api/device-approvals/' + transfer.id, { method: 'PUT', body: { envelope, revision: state.revision } });
  }

  checkPending(pending) {
    this.checkSession();
    if (pending !== this.pending) throw new Error('This approval was cancelled.');
    if (Date.now() >= pending.deadline) {
      this.pending = null;
      throw new Error('This approval expired. Request a new code.');
    }
  }

  async checkPairing({ id, remember = false }) {
    this.checkSession();
    const pending = this.pending;
    if (!pending || pending.id !== id) throw new Error('Start a new device approval.');
    this.checkPending(pending);
    const response = await this.request('/api/device-approvals/' + id);
    this.checkPending(pending);
    if (!response.envelope) return { approved: false };
    const key = await pending.open(response.envelope);
    await this.currentVault();
    this.checkPending(pending);
    await this.install(key, this.state, remember);
    await this.cancelPairing(id).catch(() => {});
    return { approved: true };
  }

  async cancelPairing(id) {
    this.checkSession();
    if (this.pending?.id !== id) return;
    this.pending = null;
    await this.request('/api/device-approvals/' + id, { method: 'DELETE' });
  }

  async convert(prepared) {
    this.checkSession();
    const current = await this.request('/api/vault');
    this.checkSession();
    if (prepared.changeId && current.storageId === prepared.changeId && JSON.stringify(current.vault) === JSON.stringify(prepared.vault)) return current;
    if (current.revision !== prepared.baseRevision) throw new Error('Your library changed. Reopen it before changing storage.');
    await this.beforeConversion?.();
    this.checkSession();
    const sourceKey = this.getKey(), target = prepared.vault.version === 4 ? 'unencrypted' : 'encrypted';
    if (current.vault && !sourceKey) throw new Error('Unlock this library before changing storage.');
    const { id, documents } = await this.request('/api/storage-changes', { method: 'POST', body: { target, baseRevision: current.revision, confirmed: true } });
    prepared.changeId = id;
    const path = '/api/storage-changes/' + id;
    try {
      // A large library can cross the service's per-minute request budget.
      // Stage the same revision again after the window, without dropping prior parts.
      const transferRequest = async (route, options) => {
        try { return await this.request(route, options); }
        catch (error) {
          if (error.status !== 429 && error.code !== 429) throw error;
          await new Promise(resolve => setTimeout(resolve, 61_000));
          this.checkSession();
          return this.request(route, options);
        }
      };
      for (const row of documents) {
        this.checkSession();
        const doc = encodeURIComponent(row.id);
        const saved = await transferRequest('/api/documents/' + doc);
        if (saved.revision !== row.revision) throw new Error('A manuscript changed. Reopen the library and try again.');
        const contents = saved.legacy ? { project:saved.project, journal:Array.isArray(saved.journal) ? saved.journal : saved.journal?.events } : await openStoredDocument(sourceKey, this.userId, row.id, saved);
        if (!contents.project || !Array.isArray(contents.journal)) throw new Error('A manuscript or its editing history could not be opened.');
        const sealed = await sealDocument(prepared.key, this.userId, row.id, contents);
        this.checkSession();
        await transferRequest(path + (row.provider ? '/external/' : '/documents/') + doc, { method: 'PUT', externalKey:prepared.key, body: { baseRevision: row.revision, sealed } });
      }
      this.checkSession();
      return await this.request(path, { method: 'POST', body: { vault: prepared.vault } });
    } catch (error) {
      this.checkSession();
      const saved = await this.request('/api/vault').catch(() => null);
      if (saved?.storageId === id && JSON.stringify(saved.vault) === JSON.stringify(prepared.vault)) return saved;
      await this.request(path, { method: 'DELETE' }).catch(() => {});
      throw error;
    }
  }

  async disableEncryption({ confirmed } = {}) {
    if (confirmed !== true) throw new Error('Confirm that the server may store your documents unencrypted.');
    const current = await this.currentVault();
    if (current.vault?.version === 4) throw new Error('This library already uses unencrypted storage.');
    if (current.vault && !this.getKey()) throw new Error('Unlock your encrypted documents first.');
    const prepared = await createUnencryptedStorage();
    const saved = await this.convert({ ...prepared, baseRevision: current.revision });
    this.checkSession();
    this.state = saved;
    await this.install(prepared.key, saved, false);
  }

  async prepare(passphrase) {
    const { vault, revision } = await this.currentVault();
    const device = passphrase?.method === 'trusted-device';
    if (device && vault && vault.version !== 4) throw new Error('Unlock your existing library and remember this device.');
    if (!device && await this.matchesPassword?.(passphrase)) throw new Error('Choose a different passphrase from your account password.');
    const changingStorage = vault?.version === 4;
    const prepared = device ? await prepareDeviceVault(this.userId) : await preparePrivateVault(this.userId, passphrase, changingStorage ? null : vault, changingStorage ? null : this.getKey());
    this.checkSession();
    const id = crypto.randomUUID();
    this.prepared = { id, key: prepared.key, vault: prepared.vault, baseRevision: revision, changingStorage };
    return { id, recoveryKey: prepared.recoveryKey };
  }

  async commit({ id, remember = false }) {
    this.checkSession();
    const prepared = this.prepared;
    if (!prepared || prepared.id !== id) throw new Error('Set up the document passphrase again on this device.');
    const { vault, baseRevision } = prepared;
    let saved = prepared.changingStorage ? await this.convert(prepared) : await this.request('/api/vault');
    this.checkSession();
    // A previous write may have succeeded before its response was lost.
    if (saved.revision !== baseRevision + 1 || JSON.stringify(saved.vault) !== JSON.stringify(vault)) {
      if (saved.revision !== baseRevision) throw new Error('Another device updated the vault. Refresh document access and try again.');
      saved = await this.request('/api/vault', { method: 'PUT', body: { vault, baseRevision } });
    }
    this.checkSession();
    this.state = saved;
    await this.install(prepared.key, saved, vault.unlockMethod === 'trusted-device' || remember);
    this.prepared = null;
  }
}
