const { randomUUID } = require('node:crypto');
const { CloudError, MAX_METADATA_BYTES } = require('./store.cjs');
const { canonicalBase64Length } = require('./base64.mjs');

const providers = ['google', 'github'];
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const conflict = () => new CloudError(409, 'This manuscript or its storage location changed. Open the latest copy or save your draft as a new document to preserve both.', 'REVISION_CONFLICT');
const reconnect = () => new CloudError(403, 'Reconnect this provider in Document storage to continue.', 'STORAGE_RECONNECT');

// SQLite holds the library directory. Provider file bodies and OAuth tokens
// are deliberately absent from it and from WRAITER database backups.
function libraryStorage(store) {
  const { db } = store;
  db.exec(
    'CREATE TABLE IF NOT EXISTS library_preferences(owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, provider TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS library_locations(owner TEXT REFERENCES users ON DELETE CASCADE, provider TEXT, subject TEXT NOT NULL, location TEXT NOT NULL, PRIMARY KEY(owner,provider));' +
    'CREATE TABLE IF NOT EXISTS library_files(owner TEXT REFERENCES users ON DELETE CASCADE, id TEXT, provider TEXT NOT NULL, remote TEXT NOT NULL, metadata TEXT NOT NULL, revision INTEGER NOT NULL, bytes INTEGER NOT NULL, updated TEXT NOT NULL, PRIMARY KEY(owner,id));' +
    'CREATE TABLE IF NOT EXISTS library_uploads(object TEXT PRIMARY KEY, owner TEXT REFERENCES users ON DELETE CASCADE, session TEXT, doc TEXT, revision INTEGER, provider TEXT, location TEXT, expires INTEGER);' +
    'CREATE TABLE IF NOT EXISTS library_retired(owner TEXT REFERENCES users ON DELETE CASCADE, object TEXT, remote TEXT NOT NULL, PRIMARY KEY(owner,object));'
  );
  const grants = new Map();
  const preference = owner => db.prepare('SELECT provider FROM library_preferences WHERE owner=?').get(owner)?.provider || 'wraiter';
  const location = (owner, provider) => db.prepare('SELECT subject,location FROM library_locations WHERE owner=? AND provider=?').get(owner,provider);
  const external = (owner,id) => db.prepare('SELECT * FROM library_files WHERE owner=? AND id=?').get(owner,id);
  const hosted = (owner,id) => db.prepare('SELECT revision FROM documents WHERE user_id=? AND id=?').get(owner,id);
  function grant(actor, provider) {
    const value = grants.get(actor.hash + ':' + provider);
    if (!value || value.expires <= Date.now() || value.owner !== actor.user.id) throw reconnect();
    return value;
  }
  function authorize(actor, provider, identity, token) {
    const owner = actor.user.id, selected = location(owner,provider);
    if (selected && selected.subject !== identity.subject) throw new CloudError(409,'Choose the provider account already connected to this library.');
    prune();
    if (grants.size >= 8192) throw new CloudError(503,'Storage authorization is busy. Try again shortly.');
    grants.set(actor.hash + ':' + provider,{ owner,subject:identity.subject,token:token.access_token,refresh:token.refresh_token,
      expires:Date.now() + (token.refresh_token ? 30 * 86400_000 : Math.min(Number(token.expires_in) || 86400, 30 * 86400) * 1000),
      tokenExpires:Date.now() + (Number(token.expires_in) || 86400) * 1000 });
  }
  function prune() {
    for (const row of db.prepare('SELECT * FROM library_uploads WHERE expires<=?').all(Date.now())) {
      const staged=db.prepare("SELECT 1 FROM storage_parts WHERE json_extract(pointer,'$.remote.object')=? LIMIT 1").get(row.object);
      if (staged) continue;
      retire(row.owner,{provider:row.provider,location:JSON.parse(row.location),object:row.object});
      db.prepare('DELETE FROM library_uploads WHERE object=?').run(row.object);
    }
    for (const [k,v] of grants) if (v.expires <= Date.now() || !db.prepare('SELECT 1 FROM sessions WHERE hash=? AND expires>?').get(k.split(':')[0],Date.now())) grants.delete(k); }
  async function credential(actor,provider,service,site) {
    const g = grant(actor,provider);
    if (g.tokenExpires < Date.now() + 60_000 && g.refresh) {
      g.renewing ||= service.refreshStorage(provider,site,g.refresh).then(next => {
        if (!next.access_token) throw reconnect();
        g.token = next.access_token; g.refresh = next.refresh_token || g.refresh;
        g.tokenExpires = Date.now() + (Number(next.expires_in) || 3600) * 1000;
      }).catch(() => { grants.delete(actor.hash + ':' + provider); throw reconnect(); }).finally(() => { delete g.renewing; });
      await g.renewing;
    }
    if (g.tokenExpires <= Date.now()) throw reconnect();
    return { token:g.token, subject:g.subject };
  }
  function status(actor,service,site) {
    const owner = actor.user.id;
    return { preferred:preference(owner), signedInWith:db.prepare('SELECT provider FROM session_auth WHERE hash=?').get(actor.hash)?.provider,
      providers:providers.map(provider => {
        const c = service.config(provider,site,'storage'), saved = location(owner,provider);
        let connected = false;
        try { grant(actor,provider); connected = true; } catch {}
        return { provider,available:!!c,connected,needsCleanup:!!db.prepare("SELECT 1 FROM library_retired WHERE owner=? AND json_extract(remote,'$.provider')=? LIMIT 1").get(owner,provider),location:saved && JSON.parse(saved.location), ...(c?.install && {install:c.install}) };
      }) };
  }
  function select(actor,{ provider, target }) {
    const owner = actor.user.id;
    if (provider !== 'wraiter') {
      if (!providers.includes(provider)) throw new CloudError(400,'Choose a storage provider.');
      const g = grant(actor,provider);
      if (target) {
        const clean = provider === 'google' && /^[A-Za-z0-9_-]{5,200}$/.test(target.folder || '') ? {folder:target.folder} :
          provider === 'github' && Number.isSafeInteger(target.repo) && target.repo > 0 && /^[\w.-]+\/[\w.-]+$/.test(target.name || '') ? {repo:target.repo,name:target.name} : null;
        if (!clean) throw new CloudError(400,'Choose a WRAITER folder or repository.');
        const prior = location(owner,provider);
        if (prior && prior.subject !== g.subject) throw reconnect();
        db.prepare('INSERT INTO library_locations VALUES(?,?,?,?) ON CONFLICT(owner,provider) DO UPDATE SET location=excluded.location').run(owner,provider,g.subject,JSON.stringify(clean));
      } else if (!location(owner,provider)) throw new CloudError(400,'Choose a location first.');
    }
    db.prepare('INSERT INTO library_preferences VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET provider=excluded.provider').run(owner,provider);
    return { preferred:provider };
  }
  function disconnect(actor,provider) {
    if (!providers.includes(provider)) throw new CloudError(400,'Unknown storage provider.');
    grants.delete(actor.hash+':'+provider);
    return {disconnected:true};
  }
  function target(actor,{id,baseRevision,destination,create=false}) {
    if (!validId(id)) throw new CloudError(400,'Invalid manuscript identifier.');
    const owner=actor.user.id, old=external(owner,id), prior=old || hosted(owner,id);
    if (create ? !!prior : !prior || prior.revision !== baseRevision) throw conflict();
    const provider=destination || (create ? preference(owner) : old?.provider || 'wraiter');
    if (provider === 'wraiter') return {provider};
    if (!providers.includes(provider)) throw new CloudError(400,'Choose a storage provider.');
    const g=grant(actor,provider), saved=location(owner,provider);
    if (!saved || saved.subject !== g.subject) throw reconnect();
    // Existing documents keep their folder or repository when a writer chooses
    // a different destination for new documents.
    const dest = old && old.provider === provider && !destination ? JSON.parse(old.remote).location : JSON.parse(saved.location);
    return {provider,location:dest};
  }
  function plan(actor,input) {
    const dest=target(actor,input);
    if (dest.provider==='wraiter') return dest;
    const object=randomUUID();
    db.prepare('INSERT INTO library_uploads VALUES(?,?,?,?,?,?,?,?)').run(object,actor.user.id,actor.hash,input.id,input.baseRevision || 0,dest.provider,JSON.stringify(dest.location),Date.now()+2*3600_000);
    return {...dest,object};
  }
  function descriptor(row) {
    if (!row) return null;
    return {id:row.id,revision:row.revision,updatedAt:row.updated,bytes:row.bytes,remote:JSON.parse(row.remote)};
  }
  function list(owner) {
    return db.prepare('SELECT id,provider,metadata,revision,bytes,updated AS updatedAt FROM library_files WHERE owner=?').all(owner).map(row=>({...row,encrypted:true,metadata:JSON.parse(row.metadata)}));
  }
  function retire(owner,remote) {
    db.prepare('DELETE FROM library_uploads WHERE owner=? AND object=?').run(owner,remote.object);
    db.prepare('INSERT OR IGNORE INTO library_retired VALUES(?,?,?)').run(owner,remote.object,JSON.stringify(remote));
  }
  function validatePointer(actor, input, target, privateMode) {
    const { remote:r, metadata:m, bytes } = input;
    const lease=typeof r?.object==='string' && db.prepare('SELECT * FROM library_uploads WHERE object=?').get(r.object);
    if (!lease || lease.expires<=Date.now() || lease.owner!==actor.user.id || lease.session!==actor.hash ||
        lease.doc!==input.id || lease.revision!==(input.baseRevision || 0) || lease.provider!==target.provider ||
        lease.location!==JSON.stringify(target.location)) throw conflict();
    if (!r || r.provider !== target.provider || JSON.stringify(r.location) !== JSON.stringify(target.location) ||
        typeof r.object !== 'string' || !/^[a-f0-9-]{36}$/.test(r.object) || !/^[a-f0-9]{64}$/.test(r.digest || '') ||
        (r.provider === 'google' ? !/^[\w-]{5,200}$/.test(r.file || '') : !/^[a-f0-9]{40,64}$/.test(r.file || '')) ||
        r.private !== privateMode || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 100_000_000 ||
        !m || Object.keys(m).length!==2 || canonicalBase64Length(m.iv,12,12) < 0 || canonicalBase64Length(m?.ciphertext,16,MAX_METADATA_BYTES) < 0 ||
        canonicalBase64Length(r.payloadIV,12,12) < 0) throw new CloudError(400,'Invalid provider file receipt.');
    return {provider:r.provider,location:target.location,object:r.object,file:r.file,digest:r.digest,private:r.private,payloadIV:r.payloadIV,metadataIV:m.iv};
  }
  function replace(owner,id,revision,remote,metadata,bytes) {
    const old=external(owner,id);
    if (old) retire(owner,JSON.parse(old.remote));
    db.prepare('DELETE FROM library_uploads WHERE object=?').run(remote.object);
    const updatedAt=new Date().toISOString();
    db.prepare('INSERT INTO library_files VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET provider=excluded.provider,remote=excluded.remote,metadata=excluded.metadata,revision=excluded.revision,bytes=excluded.bytes,updated=excluded.updated')
      .run(owner,id,remote.provider,JSON.stringify(remote),JSON.stringify(metadata),revision,bytes,updatedAt);
    return {id,revision,bytes,updatedAt,...(old && {retiredProvider:old.provider}),usedBytes:store.used(owner),quotaBytes:store.quota};
  }
  function commit(actor,input,generation) {
    return store.transaction(()=>{
      const owner=actor.user.id;
      store.requireStorage(owner,generation);
      const vault=store.vault(owner).vault;
      if (!vault) throw conflict();
      const plan=target(actor,input);
      const remote=validatePointer(actor,input,plan,vault.version !== 4);
      const prior=hosted(owner,input.id);
      if (prior) db.prepare('DELETE FROM documents WHERE user_id=? AND id=?').run(owner,input.id);
      return replace(owner,input.id,(input.baseRevision || 0)+1,remote,input.metadata,input.bytes);
    });
  }
  function moveHosted(owner,input,generation) {
    return store.transaction(()=>{
      const previous=external(owner,input.id);
      if (!previous || previous.revision!==input.baseRevision || input.destination!=='wraiter') throw conflict();
      const saved=store.save(owner,input.id,{id:input.id,sealed:input.sealed,storageId:generation},true);
      const revision=previous.revision+1;
      db.prepare('UPDATE documents SET revision=? WHERE user_id=? AND id=?').run(revision,owner,input.id);
      remove(owner,input.id,previous.revision);
      return {...saved,revision,retiredProvider:previous.provider};
    });
  }
  function remove(owner,id,revision) {
    return store.transaction(()=>{
      const row=external(owner,id);
      if (!row || row.revision !== revision) throw conflict();
      retire(owner,JSON.parse(row.remote));
      db.prepare('DELETE FROM library_files WHERE owner=? AND id=?').run(owner,id);
      return {deleted:true,removedProvider:row.provider};
    });
  }
  return { authorize,credential,status,select,disconnect,target,plan,commit,moveHosted,remove,preference,external,descriptor,list,retire,replace,validatePointer,prune,
    hasFiles:owner=>!!db.prepare('SELECT 1 FROM library_files WHERE owner=? LIMIT 1').get(owner),
    retired:(owner,provider)=>db.prepare('SELECT remote FROM library_retired WHERE owner=? AND json_extract(remote,\'$.provider\')=? LIMIT 12').all(owner,provider).map(row=>JSON.parse(row.remote)),
    acknowledge:(owner,object)=>db.prepare('DELETE FROM library_retired WHERE owner=? AND object=?').run(owner,object),
    close:()=>grants.clear() };
}
module.exports = { libraryStorage };
