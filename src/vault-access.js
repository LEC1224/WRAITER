import { preparePrivateVault, unlockVault, verifyVaultKey } from './cloud-vault.js';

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
      throw new Error('Your vault changed on another device. Refresh your library before continuing.');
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

  async prepare(passphrase) {
    const { vault } = await this.currentVault();
    if (await this.matchesPassword?.(passphrase)) throw new Error('Choose a different passphrase from your account password.');
    const prepared = await preparePrivateVault(this.userId, passphrase, vault, this.getKey());
    this.checkSession();
    const id = crypto.randomUUID();
    this.prepared = { id, key: prepared.key, vault: prepared.vault, baseRevision: this.state.revision };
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
