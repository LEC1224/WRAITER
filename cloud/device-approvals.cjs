const { canonicalBase64Length } = require('./base64.mjs');
const { CloudError } = require('./store.cjs');

const lifetime = 5 * 60_000;
const maxPending = 4096;
const unavailable = () => new CloudError(404, 'No active request matches this code. Check both devices are signed in to the same account, or start a new approval.', 'APPROVAL_UNAVAILABLE');

// The service relays an opaque encrypted key between two authenticated sessions.
// Codes and plaintext document keys stay on the devices. Restarting the process
// expires outstanding requests; none enter SQLite or its backups.
function deviceApprovals(store, { now = Date.now } = {}) {
  const pending = new Map();

  function remove(id) {
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
  }

  function currentRevision(userId, revision) {
    const current = store.vault(userId);
    if (current.vault?.version !== 3 || current.revision !== revision) {
      throw new CloudError(409, 'Document access changed. Refresh both devices and start a new approval.', 'VAULT_CONFLICT');
    }
  }

  function entry(userId, id) {
    const record = pending.get(id);
    if (!record || record.userId !== userId) throw unavailable();
    if (record.expiresAt <= now() || store.session(record.session)?.id !== userId) {
      remove(id);
      throw unavailable();
    }
    currentRevision(userId, record.revision);
    return record;
  }

  return {
    start(userId, session, { id, revision, recipient }) {
      if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) throw new CloudError(400, 'Invalid device approval request.');
      if (canonicalBase64Length(recipient?.iv, 12, 12) < 0 || canonicalBase64Length(recipient?.ciphertext, 400, 560) < 0) throw new CloudError(400, 'Invalid requesting device key.');
      currentRevision(userId, revision);
      const existing = pending.get(id);
      if (existing) {
        if (existing.session !== session || existing.userId !== userId || existing.revision !== revision) throw unavailable();
        return { expiresAt: entry(userId, id).expiresAt };
      }
      for (const [otherId, request] of pending) {
        if (request.expiresAt <= now() || request.session === session) remove(otherId);
      }
      if (pending.size >= maxPending) throw new CloudError(429, 'Too many active device requests. Try again shortly.');
      const expiresAt = now() + lifetime;
      const timer = setTimeout(() => remove(id), lifetime);
      timer.unref();
      pending.set(id, { userId, session, revision, expiresAt, timer, recipient: { iv: recipient.iv, ciphertext: recipient.ciphertext }, envelope: null });
      return { expiresAt };
    },
    recipient(userId, session, id) {
      const record = entry(userId, id);
      if (record.session === session || record.envelope) throw unavailable();
      return { recipient: record.recipient };
    },
    approve(userId, session, id, { envelope, revision }) {
      const record = entry(userId, id);
      if (record.session === session) throw new CloudError(403, 'Use another signed-in device that can open your documents.');
      if (record.revision !== revision || record.envelope) throw new CloudError(409, 'This request has already changed. Check the new device.');
      if (canonicalBase64Length(envelope?.iv, 12, 12) < 0 || canonicalBase64Length(envelope?.ciphertext, 400, 400) < 0) throw new CloudError(400, 'Invalid encrypted device approval.');
      record.envelope = { iv: envelope.iv, ciphertext: envelope.ciphertext };
      return { approved: true };
    },
    read(userId, session, id) {
      const record = entry(userId, id);
      if (record.session !== session) throw unavailable();
      return { envelope: record.envelope, expiresAt: record.expiresAt };
    },
    cancel(userId, session, id) {
      const record = pending.get(id);
      if (record && (record.userId !== userId || record.session !== session)) throw unavailable();
      remove(id);
      return { cancelled: true };
    },
    close() { for (const id of pending.keys()) remove(id); }
  };
}
module.exports = { deviceApprovals };
