const test = require('node:test');
const assert = require('node:assert/strict');
const { deviceApprovals } = require('./device-approvals.cjs');

const vaultCrypto = import('../src/cloud-vault.js');

test('only the two devices holding the full code can transfer a matching document key', async () => {
  const { newApprovalCode, deviceTransfer, preparePrivateVault, verifyVaultKey } = await vaultCrypto;
  const user = 'device-owner', created = await preparePrivateVault(user, 'a private document passphrase');
  const state = { vault: created.vault, revision: 1 }, code = newApprovalCode();
  assert.match(code, /^(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/);
  const target = await deviceTransfer(user, state, code);
  const source = await deviceTransfer(user, state, code.toLowerCase().replaceAll('-', ' '));
  assert.equal(target.id, source.id);
  const receiver = await target.receiver();
  const envelope = await source.seal(created.key, receiver.recipient);
  await verifyVaultKey(user, created.vault, await receiver.open(envelope));
  const impostor = await target.receiver();
  await assert.rejects(impostor.open(envelope), 'Even someone with the same code needs the original private key');
  for (const other of [
    await deviceTransfer(user, state, newApprovalCode()),
    await deviceTransfer('another-account', state, code),
    await deviceTransfer(user, { ...state, revision: 2 }, code)
  ]) {
    assert.notEqual(other.id, target.id);
    await assert.rejects(other.seal(created.key, receiver.recipient));
  }
  await assert.rejects(deviceTransfer(user, state, code.slice(0, -1)), /complete approval code/);
  const damaged = { ...envelope, ciphertext: (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1) };
  await assert.rejects(receiver.open(damaged));
  const otherLibrary = await preparePrivateVault(user, 'an unrelated library passphrase');
  await assert.rejects(source.seal(otherLibrary.key, receiver.recipient), /does not open/);
  const raw = Buffer.from(await crypto.subtle.exportKey('raw', created.key)).toString('base64');
  const wire = JSON.stringify({ id: target.id, revision: 1, recipient: receiver.recipient, envelope });
  assert.ok([code, code.replaceAll('-', ''), raw, created.recoveryKey].every(value => !wire.includes(value)));
});

test('approval relay binds both sessions to the owner, expires requests and rejects stale or repeated approval', t => {
  let now = 100, revision = 2;
  const sessions = new Map([['new', 'writer'], ['trusted', 'writer'], ['another', 'stranger']]);
  const store = { vault: () => ({ vault: { version: 3 }, revision }), session: token => ({ id: sessions.get(token) }) };
  const relay = deviceApprovals(store, { now: () => now });
  t.after(() => relay.close());
  const id = 'a'.repeat(64), envelope = { iv: Buffer.alloc(12).toString('base64'), ciphertext: Buffer.alloc(400).toString('base64') };
  const start = () => relay.start('writer', 'new', { id, revision, recipient: envelope });
  const approve = () => relay.approve('writer', 'trusted', id, { envelope, revision });
  const read = () => relay.read('writer', 'new', id);
  const http = status => error => error.status === status;
  start(); assert.equal(read().envelope, null);
  assert.throws(() => relay.approve('stranger', 'another', id, { envelope, revision }), http(404));
  assert.throws(() => relay.read('writer', 'trusted', id), http(404));
  assert.throws(() => relay.approve('writer', 'new', id, { envelope, revision }), http(403));
  assert.throws(() => relay.approve('writer', 'trusted', id, { envelope: {}, revision }), http(400));
  approve(); assert.deepEqual(read().envelope, envelope);
  assert.throws(approve, http(409)); // A delivery can be retried but never replaced.
  assert.throws(() => relay.cancel('writer', 'trusted', id), http(404));
  relay.cancel('writer', 'new', id); assert.throws(read, http(404));
  start(); now += 5 * 60000; assert.throws(approve, http(404));
  start(); revision++; assert.throws(approve, http(409)); relay.cancel('writer', 'new', id);
  start(); sessions.delete('new'); assert.throws(approve, http(404));
});

test('a passphrase reset preserves existing device access and the original recovery key', async t => {
  const { VaultAccess } = await import('../src/vault-access.js');
  const { createVault, preparePrivateVault } = await vaultCrypto;
  const { Store } = require('./store.cjs');
  const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-device-reset-'));
  const store = new Store(directory);
  t.after(async () => { store.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const userId = store.createUser('reset@example.test', 'synthetic-hash').id;
  const legacy = await createVault(userId, 'earlier document passphrase');
  store.saveVault(userId, { baseRevision: 0, vault: legacy.vault });
  const privateVault = await preparePrivateVault(userId, 'new document passphrase', legacy.vault, legacy.key);
  const changedRecovery = { ...privateVault.vault, recovery: privateVault.vault.wrappedKey };
  const conflict = error => error.status === 409;
  assert.throws(() => store.saveVault(userId, { baseRevision: 1, vault: changedRecovery }), conflict);
  const state = store.saveVault(userId, { baseRevision: 1, vault: privateVault.vault });
  const device = new VaultAccess({
    userId, state, isCurrent: () => true, getKey: () => legacy.key,
    request: () => store.vault(userId)
  });
  const staged = await device.prepare('passphrase from the first device');
  const reset = await preparePrivateVault(userId, 'passphrase from the recovered device', state.vault, legacy.key);
  assert.throws(() => store.saveVault(userId, { baseRevision: 2, vault: legacy.vault }), conflict);
  assert.throws(() => store.saveVault(userId, { baseRevision: 2, vault: changedRecovery }), conflict);
  const saved = store.saveVault(userId, { baseRevision: 2, vault: reset.vault });
  assert.equal((await device.currentVault()).revision, saved.revision);
  await assert.rejects(device.commit(staged), /Another device updated/);
  assert.deepEqual(store.vault(userId).vault.recovery, legacy.vault.recovery);
});

test('a cancelled or changed requester cannot finish installing a delayed approval', async () => {
  const { VaultAccess } = await import('../src/vault-access.js');
  const { preparePrivateVault, deviceTransfer } = await vaultCrypto;
  const userId = 'cancellation-owner', created = await preparePrivateVault(userId, 'a private document passphrase');
  const state = { revision: 1, vault: created.vault };
  let release, recipient, installed = 0, active = true;
  const access = new VaultAccess({
    userId, state, isCurrent: () => active, getKey: () => null, install: () => { installed++; },
    request: async (route, options) => {
      if (route === '/api/vault') return state;
      if (options?.method === 'POST') { recipient = options.body.recipient; return { expiresAt: Date.now() + 300000 }; }
      if (options?.method === 'DELETE') return {};
      return new Promise(resolve => { release = resolve; });
    }
  });
  const first = await access.startPairing();
  const envelope = await (await deviceTransfer(userId, state, first.code)).seal(created.key, recipient);
  const checking = access.checkPairing({ id: first.id });
  await access.cancelPairing(first.id); release({ envelope });
  await assert.rejects(checking, /cancelled/);
  const next = await access.startPairing();
  const expired = access.checkPairing({ id: next.id });
  access.pending.deadline = 0; release({ envelope });
  await assert.rejects(expired, /expired/);
  const last = await access.startPairing();
  const stale = access.checkPairing({ id: last.id }); active = false; release({ envelope });
  await assert.rejects(stale, /sign-in changed/);
  assert.equal(installed, 0);
});
