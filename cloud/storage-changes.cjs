const { randomUUID } = require('node:crypto');
const { CloudError, validateVault, validateSealed } = require('./store.cjs');
const { plainVault, storedRow } = require('./plain-storage.cjs');

const lifetime = 20 * 60_000;
const conflict = () => new CloudError(409, 'The library changed. Reopen it and try the storage change again. Your current documents are preserved.', 'STORAGE_CONFLICT');

// SQLite's temporary tables are per connection and excluded from backups.
// Parts stay encrypted, including when preparing to turn encryption off.
// The server receives the new, dedicated transport key only upon confirmation.
function storageChanges(store,storage) {
  const { db } = store;
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS storage_jobs(id TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, session TEXT NOT NULL, revision INTEGER, target TEXT, expires INTEGER);
    CREATE TEMP TABLE IF NOT EXISTS storage_parts(job TEXT, doc TEXT, revision INTEGER, updated TEXT, provider TEXT, pointer TEXT, sealed TEXT, bytes INTEGER DEFAULT 0, PRIMARY KEY(job,doc));`);
  function discard(id,committed=false) {
    if (!committed) {
      const job=db.prepare('SELECT owner FROM storage_jobs WHERE id=?').get(id);
      if (job) for (const part of db.prepare('SELECT pointer FROM storage_parts WHERE job=? AND pointer IS NOT NULL').all(id)) storage.retire(job.owner, JSON.parse(part.pointer).remote);
    }
    db.prepare('DELETE FROM storage_parts WHERE job=?').run(id);
    db.prepare('DELETE FROM storage_jobs WHERE id=?').run(id);
  }
  function cleanup() {
    for (const { id } of db.prepare('SELECT id FROM storage_jobs WHERE expires<=?').all(Date.now())) discard(id);
  }
  const timer = setInterval(cleanup, 60_000);
  timer.unref();
  function find(owner, session, id) {
    const job = db.prepare('SELECT * FROM storage_jobs WHERE id=? AND owner=? AND session=? AND expires>?').get(id,owner,session,Date.now());
    if (!job) throw new CloudError(404,'This storage change expired or was replaced. Start it again.');
    const current = db.prepare('SELECT revision FROM vaults WHERE user_id=?').get(owner);
    if ((current?.revision || 0) !== job.revision) throw conflict();
    return job;
  }
  function start(owner, session, { target, baseRevision, confirmed }) {
    if (confirmed !== true || !['encrypted','unencrypted'].includes(target)) throw new CloudError(400,'Confirm your cloud storage choice.');
    cleanup();
    return store.transaction(() => {
      const current = store.vault(owner);
      if (current.revision !== baseRevision || (current.vault?.version === 4) !== (target === 'encrypted')) throw conflict();
      const previous = db.prepare('SELECT id FROM storage_jobs WHERE owner=?').get(owner);
      if (previous) discard(previous.id);
      if (db.prepare('SELECT COUNT(*) AS n FROM storage_jobs').get().n >= 64) throw new CloudError(429,'Too many storage changes are active. Try again shortly.');
      const id = randomUUID();
      db.prepare('INSERT INTO storage_jobs VALUES(?,?,?,?,?,?)').run(id,owner,session,baseRevision,target,Date.now()+lifetime);
      db.prepare('INSERT INTO storage_parts(job,doc,revision,updated) SELECT ?,id,revision,updated_at FROM documents WHERE user_id=?').run(id,owner);
      db.prepare('INSERT INTO storage_parts(job,doc,revision,updated,provider) SELECT ?,id,revision,updated,provider FROM library_files WHERE owner=?').run(id,owner);
      return {id,documents:db.prepare('SELECT doc AS id,revision,provider FROM storage_parts WHERE job=? ORDER BY doc').all(id).map(({provider,...row})=>provider ? {...row,provider} : row)};

    });
  }
  function stage(owner, session, id, doc, { sealed, baseRevision }) {
    find(owner,session,id);
    const part = db.prepare('SELECT revision,bytes,provider FROM storage_parts WHERE job=? AND doc=?').get(id,doc);
    if (!part || part.provider || part.revision !== baseRevision) throw conflict();
    const json = JSON.stringify(validateSealed(sealed)), bytes = Buffer.byteLength(json);
    const used = db.prepare('SELECT COALESCE(SUM(bytes),0) AS n FROM storage_parts WHERE job=?').get(id).n;
    if (used - part.bytes + bytes > Math.max(store.quota, store.used(owner)) * 2 + 4096) throw new CloudError(413,'This conversion exceeds the cloud storage limit.');
    if (db.prepare('SELECT COALESCE(SUM(bytes),0) AS n FROM storage_parts').get().n - part.bytes + bytes > 4_000_000_000) throw new CloudError(429,'Cloud conversion storage is busy. Try again shortly.');
    db.prepare('UPDATE storage_parts SET sealed=?,bytes=? WHERE job=? AND doc=?').run(json,bytes,id,doc);
    db.prepare('UPDATE storage_jobs SET expires=? WHERE id=?').run(Date.now()+lifetime,id);
    return { staged: true };
  }
  function stageExternal(actor, id, doc, input) {
    const owner=actor.user.id, job=find(owner,actor.hash,id);
    const part=db.prepare('SELECT revision,provider,pointer FROM storage_parts WHERE job=? AND doc=?').get(id,doc);
    if (!part?.provider || input.id!==doc || part.revision!==input.baseRevision) throw conflict();
    const plan=storage.target(actor,{id:doc,baseRevision:part.revision});
    const remote=storage.validatePointer(actor,input,plan,job.target==='encrypted');
    if (part.pointer && JSON.parse(part.pointer).remote.object!==remote.object) storage.retire(owner,JSON.parse(part.pointer).remote);
    const pointer=JSON.stringify({remote,metadata:input.metadata,bytes:input.bytes});
    db.prepare('UPDATE storage_parts SET pointer=? WHERE job=? AND doc=?').run(pointer,id,doc);
    db.prepare('UPDATE storage_jobs SET expires=? WHERE id=?').run(Date.now()+lifetime,id);
    return {staged:true};
  }
  function commit(owner, session, id, input) {
    return store.transaction(() => {
      const job = find(owner,session,id), previous = store.vault(owner), priorUsage = store.used(owner);
      let vault;
      if (job.target === 'unencrypted' && plainVault(input.vault)) vault = input.vault;
      if (job.target === 'encrypted' && input.vault?.version === 3) vault = validateVault(input.vault);
      if (!vault) throw new CloudError(400,'The storage descriptor does not match your choice.');
      const missing = db.prepare(`SELECT 1 FROM documents d LEFT JOIN storage_parts p ON p.job=? AND p.doc=d.id
        WHERE d.user_id=? AND (p.sealed IS NULL OR p.revision<>d.revision OR p.updated<>d.updated_at) LIMIT 1`).get(id,owner);
      const deleted = db.prepare('SELECT 1 FROM storage_parts p WHERE job=? AND provider IS NULL AND NOT EXISTS(SELECT 1 FROM documents WHERE user_id=? AND id=p.doc) LIMIT 1').get(id,owner);
      const missingRemote=db.prepare('SELECT 1 FROM library_files f LEFT JOIN storage_parts p ON p.job=? AND p.doc=f.id WHERE f.owner=? AND (p.pointer IS NULL OR p.revision<>f.revision OR p.updated<>f.updated) LIMIT 1').get(id,owner);
      const removedRemote=db.prepare('SELECT 1 FROM storage_parts p WHERE job=? AND provider IS NOT NULL AND NOT EXISTS(SELECT 1 FROM library_files WHERE owner=? AND id=p.doc) LIMIT 1').get(id,owner);
      if (missing || deleted || missingRemote || removedRemote) throw conflict();
      for (const part of db.prepare('SELECT doc,revision,pointer FROM storage_parts WHERE job=? AND pointer IS NOT NULL').all(id)) {
        const {remote,metadata,bytes}=JSON.parse(part.pointer);
        storage.replace(owner,part.doc,part.revision,remote,metadata,bytes);
      }
      const update = db.prepare('UPDATE documents SET title=?,project=?,journal=?,sealed=?,bytes=?,receipt=? WHERE user_id=? AND id=?');
      // Keep at most one manuscript in memory. An invalid part or a full quota rolls back all rows.
      for (const part of db.prepare('SELECT doc,sealed FROM storage_parts WHERE job=? AND provider IS NULL').iterate(id)) {
        const row = storedRow(vault, owner, part.doc, JSON.parse(part.sealed));
        update.run(row.title,row.project,row.journal,row.sealed,row.bytes,row.receipt,owner,part.doc);
      }
      const json = JSON.stringify(vault);
      if (previous.vault && previous.vault.version !== 4) db.prepare('INSERT OR IGNORE INTO previous_private_vaults VALUES(?,?)').run(owner,JSON.stringify(previous.vault));
      db.prepare(`INSERT INTO vaults(user_id,vault,revision,bytes,updated_at,storage_id) VALUES(?,?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET vault=excluded.vault,revision=excluded.revision,bytes=excluded.bytes,updated_at=excluded.updated_at,storage_id=excluded.storage_id`)
        .run(owner,json,job.revision+1,Buffer.byteLength(json),new Date().toISOString(),id);
      if (store.used(owner) > Math.max(priorUsage, store.quota)) throw new CloudError(413,'Your cloud storage is full. Free space and try again.','QUOTA_EXCEEDED');
      discard(id,true);
      return store.vault(owner);
    });
  }
  function cancel(owner, session, id) {
    const job = db.prepare('SELECT id FROM storage_jobs WHERE id=? AND owner=? AND session=?').get(id,owner,session);
    if (job) discard(id);
    return { cancelled: true };
  }
  function close() {
    clearInterval(timer);
    for (const job of db.prepare('SELECT id FROM storage_jobs').all()) discard(job.id);
  }
  return { start, stage, stageExternal, commit, cancel, close };
}
module.exports = { storageChanges };
