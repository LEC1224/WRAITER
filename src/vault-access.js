import { deviceTransfer, newApprovalCode, preparePrivateVault, unlockVault, verifyVaultKey } from './cloud-vault.js';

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
  constructor({ userId, state, request, isCurrent, getKey, install, matchesPassword }) {
    Object.assign(this, { userId, state, request, isCurrent, getKey, install, matchesPassword });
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

  async prepare(passphrase) {
    const { vault, revision } = await this.currentVault();
    if (await this.matchesPassword?.(passphrase)) throw new Error('Choose a different passphrase from your account password.');
    const prepared = await preparePrivateVault(this.userId, passphrase, vault, this.getKey());
    this.checkSession();
    const id = crypto.randomUUID();
    this.prepared = { id, key: prepared.key, vault: prepared.vault, baseRevision: revision };
    return { id, recoveryKey: prepared.recoveryKey };
  }

  async commit({ id, remember = false }) {
    this.checkSession();
    const prepared = this.prepared;
    if (!prepared || prepared.id !== id) throw new Error('Set up the document passphrase again on this device.');
    const { vault, baseRevision } = prepared;
    let saved = await this.request('/api/vault');
    this.checkSession();
    // A previous write may have succeeded before its response was lost.
    if (saved.revision !== baseRevision + 1 || JSON.stringify(saved.vault) !== JSON.stringify(vault)) {
      if (saved.revision !== baseRevision) throw new Error('Another device updated the vault. Refresh document access and try again.');
      saved = await this.request('/api/vault', { method: 'PUT', body: { vault, baseRevision } });
    }
    this.checkSession();
    this.state = saved;
    await this.install(prepared.key, saved, remember);
    this.prepared = null;
  }
}
