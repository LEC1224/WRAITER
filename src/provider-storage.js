import { isUnencryptedKey, openDocument, openUnencryptedStorage } from './cloud-vault.js';
import { driveFolder, githubRepositories, readProviderFile, removeProviderFile, writeProviderFile } from './provider-files.js';

export function providerStorage(raw, network = fetch) {
  // Retire old copies only after WRAITER has committed their replacements.
  // A subsequent authorized session retries cleanup interrupted by closing the app.
  const cleaning = new Map();
  async function cleanup(owner,provider,token,post) {
    const id=owner+':'+provider;
    if (cleaning.has(id)) return cleaning.get(id);
    const task=(async()=>{
      const {files}=await post('retired',{provider});
      for (const file of files) {
        try {
          await removeProviderFile(network,token,owner,file);
          await post('acknowledge',{object:file.object});
        } catch { /* Leave the receipt for the next authorized session. */ }
      }
    })();
    cleaning.set(id,task);
    try { await task; } finally { cleaning.delete(id); }
  }
  async function dispatch(path,options,owner,enabled) {
    const {method='GET',body,signal,externalKey,...context}=options;
    const post=(route,input)=>raw('/api/library-storage/'+route,{...context,signal,method:'POST',body:input});
    const credential=async provider=>(await post('credential',{provider})).token;
    if (method==='GET' && path.startsWith('/api/documents/')) {
      const row=await raw(path,options);
      if (!row.remote) return row;
      const {remote}=row, token=await credential(remote.provider);
      const value=await readProviderFile(network,token,owner,remote,signal);
      if (remote.private) return {...row,sealed:value.sealed};
      const {wraiterCloud,...project}=value;
      if (!wraiterCloud || !Array.isArray(wraiterCloud.journal)) throw new Error('Invalid WRAITER provider file.');
      if (Object.hasOwn(wraiterCloud,'previous')) project.wraiterCloud=wraiterCloud.previous;
      return {...row,unencrypted:true,project,journal:wraiterCloud.journal,receipt:{metadataIV:remote.metadataIV,payloadIV:remote.payloadIV}};
    }
    if (method==='DELETE' && path.startsWith('/api/documents/')) {
      const removed=await raw(path,options);
      if (removed.removedProvider) try {
        const token=await credential(removed.removedProvider);
        await cleanup(owner,removed.removedProvider,token,post);
      } catch { /* Queued until the writer reconnects storage. */ }
      return removed;
    }
    const conversion=/^\/api\/storage-changes\/[a-f0-9-]+\/external\/([A-Za-z0-9_-]+)$/.exec(path);
    const writing=body?.sealed && (conversion || /^\/api\/documents(?:\/[A-Za-z0-9_-]+)?$/.test(path)) && ['POST','PUT'].includes(method);
    if (!enabled && (conversion || options.destination)) throw new Error('Update the WRAITER service to use provider storage.');
    if (!writing || !enabled) return raw(path,options);
    const id=conversion?.[1] || body.id || path.split('/').pop();
    const input={id,create:method==='POST',baseRevision:body.baseRevision,...(options.destination && {destination:options.destination})};
    const plan=await post('target',input);
    if (plan.provider==='wraiter') {
      if (conversion || options.destination && options.destination!=='wraiter') throw new Error('The storage destination changed. Refresh your library.');
      if (options.destination==='wraiter') {
        const result=await raw('/api/library-storage/to-hosted',{...context,method:'POST',signal,body:{...input,sealed:body.sealed}});
        try { await cleanup(owner,result.retiredProvider,await credential(result.retiredProvider),post); } catch { /* Retry after reconnecting. */ }
        return result;
      }
      return raw(path,options);
    }
    const key=externalKey || (plan.plainVault ? await openUnencryptedStorage(plan.plainVault) : null);
    const privateMode=!isUnencryptedKey(key);
    let value;
    if (privateMode) value={format:'wraiter-encrypted',version:1,account:owner,id,sealed:body.sealed};
    else {
      const {project,journal}=await openDocument(key,owner,id,body.sealed);
      value={...project,wraiterCloud:{journal,...(Object.hasOwn(project,'wraiterCloud') && {previous:project.wraiterCloud})}};
    }
    const token=await credential(plan.provider);
    const {remote,bytes}=await writeProviderFile(network,token,owner,plan,value,signal);
    Object.assign(remote,{private:privateMode,payloadIV:body.sealed.payload.iv});
    const pointer={...input,remote,bytes,metadata:body.sealed.metadata};
    let result;
    try {
      result=conversion ? await raw(path,{...context,method:'PUT',body:pointer,signal}) : await post('commit',pointer);
    } catch (error) {
      // A network interruption can hide a successful commit. Never remove its
      // data. An explicit rejection means this version was never published.
      if ((error.status || error.code)>=400 && (error.status || error.code)<500) await removeProviderFile(network,token,owner,remote).catch(()=>{});
      throw error;
    }
    if (!conversion && result.retiredProvider) {
      const prior=result.retiredProvider;
      try { await cleanup(owner,prior,prior===plan.provider ? token : await credential(prior),post); } catch { /* Retry after reconnecting. */ }
    }
    return result;
  }

  async function manage(action,input,owner,context={}) {
    const post=(route,body)=>raw('/api/library-storage/'+route,{...context,method:'POST',body});
    if (action==='status') {
      const result=await raw('/api/library-storage/status',context);
      await Promise.all(result.providers.filter(p=>p.connected && p.needsCleanup).map(async p=>{
        try { const {token}=await post('credential',{provider:p.provider}); await cleanup(owner,p.provider,token,post); } catch { /* Retry on reconnect. */ }
      }));
      return result;
    }
    const {provider}=input;
    if (!['google','github','wraiter'].includes(provider)) throw new Error('Choose a storage provider.');
    if (action==='disconnect') return post('disconnect',{provider});
    if (provider==='wraiter' && action==='select') return post('select',{provider});
    const {token}=await post('credential',{provider});
    if (action==='repositories' && provider==='github') return githubRepositories(network,token);
    if (action==='select') {
      let target=input.target;
      if (provider==='google' && !target) target=await driveFolder(network,token,owner);
      if (provider==='github' && target) {
        const choices=await githubRepositories(network,token);
        target=choices.find(repo=>repo.repo===target.repo);
        if (!target) throw new Error('Choose a private repository granted to WRAITER.');
      }
      const result=await post('select',{provider,target});
      await cleanup(owner,provider,token,post).catch(()=>{});
      return result;
    }
    throw new Error('Unsupported document storage action.');
  }
  return {dispatch,manage};
}
