const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('./store.cjs');
const { createApplication } = require('./server.cjs');
const auth = require('./auth.cjs');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'wraiter-storage-'));
  const store = new Store(dir);
  const { server } = createApplication({ store,env:{WRAITER_ORIGIN:'http://127.0.0.1:3020',WRAITER_SECURE_COOKIES:'0'} });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); await fs.rm(dir,{ recursive:true, force:true }); });
  const { VaultAccess } = await import('../src/vault-access.js');
  function client(user, token = auth.token()) {
    store.addSession(auth.digest(token),user,Date.now()+100_000,'device');
    let key = null;
    const access = new VaultAccess({ userId:user,state:store.vault(user),isCurrent:()=>true,getKey:()=>key,
      install: (next,state)=>{ key=next; access.state=state; },request });
    async function request(route, { method='GET',body, generation=access.state.storageId, aware=true }={}) {
      const response = await fetch('http://127.0.0.1:'+server.address().port+route,{method,headers:{
        Authorization:'Bearer '+token,'X-Wraiter-Request':'1','X-Wraiter-Vault-Version':'3','Content-Type':'application/json',
        ...(aware && {'X-Wraiter-Storage-Version':'1'}), ...(generation && {'X-Wraiter-Storage':generation}) }, ...(body && {body:JSON.stringify(body)})});
      const data = await response.json();
      if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status,code:data.code});
      return data;
    }
    return {access,request,getKey:()=>key};
  }
  function user(email) { const account=store.createUser(email,'synthetic-hash'); store.verify(account.id); return account.id; }
  return {store,client,user:user('owner@example.test'),stranger:user('stranger@example.test')};
}
const contents = { project:{id:'prose',title:'Private title',chapters:[{text:'A manuscript marker'}],snapshots:[{checkpoint:'preserved'}]},journal:[{edit:'an earlier draft'}] };

test('device-based private setup supports recovery, device approval and adding an optional passphrase', async t => {
  const {store,user,client} = await fixture(t);
  const owner = client(user);
  const setup = await owner.access.prepare({method:'trusted-device'});
  assert.equal(store.vault(user).vault, null);
  await owner.access.commit(setup);
  const state = store.vault(user);
  assert.equal(state.vault.unlockMethod, 'trusted-device');
  assert.ok(!JSON.stringify(state).includes(setup.recoveryKey));
  const other = client(user), recovered = client(user);
  await recovered.access.unlock({secret:setup.recoveryKey, recovery:true});
  const approval = await other.access.startPairing();
  await recovered.access.approveDevice(approval.code);
  assert.equal((await other.access.checkPairing(approval)).approved,true);
  const changed = await other.access.prepare('an optional private passphrase');
  await other.access.commit(changed);
  const {verifyVaultKey} = await import('../src/cloud-vault.js');
  assert.equal(store.vault(user).vault.unlockMethod,undefined);
  await verifyVaultKey(user,store.vault(user).vault,owner.getKey());
  await client(user).access.unlock({secret:setup.recoveryKey,recovery:true});
});

test('only an explicit choice stores readable manuscripts and journals, and re-encryption uses a fresh private key', async t => {
  const {store,user,client,stranger} = await fixture(t);
  const {sealDocument,openStoredDocument,openUnencryptedStorage,unlockVault,openDocument} = await import('../src/cloud-vault.js');
  const owner=client(user), outsider=client(stranger);
  const setup=await owner.access.prepare('first confidential passphrase');
  await owner.access.commit(setup);
  const original=owner.getKey(), raw=Buffer.from(await crypto.subtle.exportKey('raw',original)).toString('base64');
  const sealed=await sealDocument(original,user,'prose',contents);
  await owner.request('/api/documents',{method:'POST',body:{id:'prose',sealed}});
  await assert.rejects(owner.access.disableEncryption({confirmed:false}),/Confirm/);
  const locked=client(user);
  await assert.rejects(locked.access.disableEncryption({confirmed:true}),/Unlock/);
  assert.deepEqual(store.document(user,'prose').sealed,sealed);
  await owner.access.disableEncryption({confirmed:true});
  const plain=store.vault(user);
  assert.equal(plain.vault.version,4); assert.notEqual(plain.vault.transportKey,raw);
  const row=store.db.prepare('SELECT * FROM documents WHERE user_id=? AND id=?').get(user,'prose');
  assert.equal(row.sealed,null); assert.equal(row.title,contents.project.title); assert.deepEqual(JSON.parse(row.project),contents.project); assert.deepEqual(JSON.parse(row.journal),contents.journal);
  assert.equal(store.list(user).documents[0].unencrypted,true);
  assert.equal(store.vault(user).legacyDocuments,0);
  const fresh=client(user), key=await openUnencryptedStorage((await fresh.request('/api/vault')).vault);
  assert.deepEqual(await openStoredDocument(key,user,'prose',await fresh.request('/api/documents/prose')),contents);
  await assert.rejects(fresh.request('/api/vault',{aware:false}), e=>e.status===426);
  await assert.rejects(locked.request('/api/documents/prose',{method:'PUT',body:{sealed,baseRevision:1}}),e=>e.code==='STORAGE_CONFLICT');
  await assert.rejects(outsider.request('/api/documents/prose'),e=>e.status===404);
  await assert.rejects(outsider.request('/api/documents/prose',{generation:plain.storageId}),e=>e.status===409);
  const update=await sealDocument(key,user,'prose',contents);
  const saved=await fresh.request('/api/documents/prose',{method:'PUT',body:{sealed:update,baseRevision:1}});
  assert.equal(saved.revision,2);
  assert.deepEqual((await fresh.request('/api/documents/prose')).receipt,{metadataIV:update.metadata.iv,payloadIV:update.payload.iv});
  const next=await owner.access.prepare('new confidential passphrase');
  assert.ok(next.recoveryKey); await owner.access.commit(next);
  const current=store.vault(user), encrypted=store.document(user,'prose');
  assert.equal(current.vault.version,3); assert.notEqual(current.storageId,plain.storageId); assert.equal(encrypted.revision,2);
  const privateKey=await unlockVault(user,current.vault,next.recoveryKey,{recovery:true});
  assert.deepEqual(await openDocument(privateKey,user,'prose',encrypted.sealed),contents);
  await assert.rejects(openDocument(key,user,'prose',encrypted.sealed));
  await assert.rejects(openDocument(original,user,'prose',encrypted.sealed));
  const live=store.db.prepare('SELECT title,project,journal,sealed FROM documents WHERE user_id=?').get(user);
  assert.ok(!JSON.stringify(live).includes('manuscript marker')); assert.equal(live.project,'{}'); assert.equal(live.journal,'[]');
  await assert.rejects(fresh.request('/api/documents/prose',{method:'PUT',body:{sealed:update,baseRevision:2}}),e=>e.code==='STORAGE_CONFLICT');
});

test('partial, malformed, over-quota and concurrent conversions preserve the original active library', async t => {
  const {store,user,client,stranger}=await fixture(t);
  const {createUnencryptedStorage,sealDocument}=await import('../src/cloud-vault.js');
  const owner=client(user),other=client(user),outside=client(stranger);
  const initial=await owner.access.prepare('a private document passphrase');
  await owner.access.commit(initial);
  const original=owner.getKey(), source=store.vault(user), output=await createUnencryptedStorage();
  const ids=['a','b'];
  for (const id of ids) await owner.request('/api/documents',{method:'POST',body:{id,sealed:await sealDocument(original,user,id,contents)}});
  const start=async ()=>(await owner.request('/api/storage-changes',{method:'POST',body:{target:'unencrypted',baseRevision:source.revision,confirmed:true}})).id;
  const stage=(actor,job,id,key)=>sealDocument(key,user,id,contents).then(sealed=>actor.request('/api/storage-changes/'+job+'/documents/'+id,{method:'PUT',body:{baseRevision:1,sealed}}));
  const finish=job=>owner.request('/api/storage-changes/'+job,{method:'POST',body:{vault:output.vault}});
  const job=await start();
  await assert.rejects(stage(other,job,'a',output.key),e=>e.status===404);
  await assert.rejects(stage(outside,job,'a',output.key),e=>e.status===404);
  await stage(owner,job,'a',output.key); await assert.rejects(finish(job),e=>e.status===409);
  await stage(owner,job,'b',original); await assert.rejects(finish(job),e=>e.status===409);
  assert.equal(store.list(user).documents.filter(d=>d.encrypted).length,2);
  await stage(owner,job,'b',output.key);
  const larger = { ...contents, project: { ...contents.project, notes: 'x'.repeat(8000) } };
  await owner.request('/api/storage-changes/'+job+'/documents/b',{method:'PUT',body:{baseRevision:1,sealed:await sealDocument(output.key,user,'b',larger)}});
  const quota=store.quota; store.quota=1; await assert.rejects(finish(job),e=>e.status===413); store.quota=quota;
  await other.request('/api/documents/b',{method:'PUT',body:{baseRevision:1,sealed:await sealDocument(original,user,'b',contents)}});
  await assert.rejects(finish(job),e=>e.status===409);
  assert.deepEqual(store.vault(user),source);
  await owner.request('/api/storage-changes/'+job,{method:'DELETE'});
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM storage_parts').get().n,0);
});
