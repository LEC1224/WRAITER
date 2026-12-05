const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {providerFiles} = require('./storage-provider-fixture.cjs');
const {createApplication} = require('../cloud/server.cjs');
const auth = require('../cloud/auth.cjs');
const {providerFixture} = require('./social-provider-fixture.cjs');

test('real account routes keep provider manuscripts off the host across moves, concurrency, storage-mode changes and recovery',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'wraiter-external-'));
  const identity=await providerFixture(), files=providerFiles();
  const env={...identity.env,WRAITER_DATA_DIR:dir,WRAITER_ORIGIN:'http://127.0.0.1:3020',WRAITER_SECURE_COOKIES:'0',
    WRAITER_STORAGE_GITHUB_CLIENT_ID:'storage-client',WRAITER_STORAGE_GITHUB_CLIENT_SECRET:'storage-secret',WRAITER_STORAGE_GITHUB_APP:'wraiter-documents'};
  const {server,store}=createApplication({env,socialFetch:identity.network});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const {id:owner}=store.createUser('storage@example.test','no-password');store.verify(owner);
  const token=auth.token();store.addSession(auth.digest(token),owner,Date.now()+600000,'web');
  let cookie='', generation, lastBody;
  const raw=async(route,{method='GET',body}={})=>{
    const res=await fetch(base+route,{method,headers:{Authorization:'Bearer '+token,'X-Wraiter-User':owner,'X-Wraiter-Request':'1',
      'X-Wraiter-Vault-Version':'3','X-Wraiter-Storage-Version':'1','X-Wraiter-Provider-Storage':'1','Content-Type':'application/json',Cookie:cookie,...(generation && {'X-Wraiter-Storage':generation})},
      redirect:'manual',...(body && {body:JSON.stringify(body)})});
    if(res.headers.get('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0];
    const value=await res.json().catch(()=>({}));
    if(!res.ok && res.status!==303)throw Object.assign(new Error(value.error),{status:res.status,code:value.code});
    if(route==='/api/library-storage/commit')lastBody=JSON.stringify(body);
    return value;
  };
  async function connect(provider) {
    const {url}=await raw('/api/social/start',{method:'POST',body:{provider,intent:'storage'}});
    if(provider==='google') assert.match(new URL(url).searchParams.get('scope'),/drive\.file/);
    if(provider==='github') assert.equal(new URL(url).searchParams.has('scope'),false);
    const callback=new URL(identity.authorize(url));await raw(callback.pathname+callback.search);
    assert.equal((await raw('/api/social/continue')).stage,'ready');
    await raw('/api/social/finish',{method:'POST',body:{}});
  }
  const {providerStorage}=await import('../src/provider-storage.js');
  const {VaultAccess}=await import('../src/vault-access.js');
  const {sealDocument,openStoredDocument,bindStorageKey}=await import('../src/cloud-vault.js');
  const transport=providerStorage(raw,files.network);
  const request=(route,options={})=>transport.dispatch(route,options,owner,true);
  let key;
  const access=new VaultAccess({userId:owner,state:store.vault(owner),request,isCurrent:()=>true,getKey:()=>key,
    install:(next,state)=>{key=bindStorageKey(next,state);generation=state.storageId;}});
  const prepared=await access.prepare({method:'trusted-device'});await access.commit(prepared);
  const draft={project:{id:'book',title:'Private manuscript marker',chapters:[],wraiterCloud:'original field'},journal:[{edit:'Original edit'}]};
  const sealed=await sealDocument(key,owner,'book',draft);
  await request('/api/documents',{method:'POST',body:{id:'book',sealed}});
  await connect('google');
  await transport.manage('select',{provider:'google'},owner);
  const newContents={...draft,project:{...draft.project,id:'external-first'}};
  const newSeal=await sealDocument(key,owner,'external-first',newContents);
  await request('/api/documents',{method:'POST',body:{id:'external-first',sealed:newSeal}});
  assert.equal(store.list(owner).documents.length,1);
  assert.deepEqual(await openStoredDocument(key,owner,'external-first',await request('/api/documents/external-first')),newContents);
  await request('/api/documents/external-first',{method:'DELETE',body:{baseRevision:1}});
  assert.equal([...files.drive.values()].filter(f=>!f.trashed).length,0);
  const write=(rev,options={})=>request('/api/documents/book',{method:'PUT',body:{id:'book',baseRevision:rev,sealed},...options});
  await write(1,{destination:'google'});
  assert.equal(store.list(owner).documents.length,0);
  assert.equal((await raw('/api/documents')).documents[0].provider,'google');
  assert.deepEqual(await openStoredDocument(key,owner,'book',await request('/api/documents/book')),draft);
  const privateFile=[...files.drive.values()].find(file=>!file.trashed).content;
  assert.ok(!privateFile.includes(draft.project.title));
  assert.ok(!lastBody.includes(sealed.payload.ciphertext));
  assert.equal(JSON.stringify(store.db.prepare('SELECT * FROM library_files').all()).includes(sealed.payload.ciphertext),false);
  assert.equal((await raw('/api/social/methods')).linked.length,0,'storage consent grants no identity link');
  const before=store.used(owner);
  const results=await Promise.allSettled([write(2),write(2)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await raw('/api/documents/book')).revision,3);
  assert.equal(store.used(owner),before);
  await assert.rejects(raw('/api/documents',{method:'POST',body:{id:'unintended-host-copy',sealed}}),e=>e.code==='STORAGE_CONFLICT');
  await connect('github');
  const repos=await transport.manage('repositories',{provider:'github'},owner);
  assert.deepEqual(repos,[{repo:24,name:'writer/books'}]);
  await transport.manage('select',{provider:'github',target:repos[0]},owner);
  await write(3,{destination:'github'});
  assert.deepEqual(await openStoredDocument(key,owner,'book',await request('/api/documents/book')),draft);
  await access.disableEncryption({confirmed:true});
  const rawFile=await request('/api/documents/book');
  assert.ok(rawFile.unencrypted);assert.deepEqual(rawFile.project,draft.project);assert.deepEqual(rawFile.journal,draft.journal);
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM library_files').all()).includes(draft.project.title));
  const privateAgain=await access.prepare({method:'trusted-device'});await access.commit(privateAgain);
  assert.deepEqual(await openStoredDocument(key,owner,'book',await request('/api/documents/book')),draft);
  await transport.manage('select',{provider:'wraiter'},owner);
  const saved=await request('/api/documents/book');
  await request('/api/documents/book',{method:'PUT',destination:'wraiter',body:{id:'book',baseRevision:saved.revision,sealed:saved.sealed}});
  assert.equal(store.list(owner).documents.length,1);assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM library_files').get().n,0);
  assert.deepEqual(await openStoredDocument(key,owner,'book',await request('/api/documents/book')),draft);
});

test('large Google Drive files use a resumable session restricted to the Drive upload origin',async()=>{
  const {writeProviderFile}=await import('../src/provider-files.js');
  const plan={provider:'google',location:{folder:'WraiterFolder'},object:'11111111-1111-4111-8111-111111111111'};
  const value={title:'Large manuscript',notes:'x'.repeat(5_000_100)};
  const calls=[];
  const upload='https://www.googleapis.com/upload/drive/v3/files?upload_id=test';
  async function network(url,options) {
    calls.push(url);
    if(options.method==='POST')return new Response(null,{headers:{Location:upload}});
    assert.equal(url,upload);assert.equal(options.method,'PUT');assert.equal(options.body.length,Number(Buffer.byteLength(JSON.stringify(value))));
    return Response.json({id:'SavedDriveFile'});
  }
  assert.equal((await writeProviderFile(network,'test-only','account',plan,value)).remote.file,'SavedDriveFile');
  assert.equal(calls.length,2);
  let requests=0;
  await assert.rejects(writeProviderFile(async()=>{requests++;return new Response(null,{headers:{Location:'https://example.test/unexpected'}});},'test-only','account',plan,value),/unexpected upload location/);
  assert.equal(requests,1);
});
