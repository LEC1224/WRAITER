// Both the browser and the Electron main process transfer manuscripts directly
// to the writer's provider. Never send provider tokens to a file-supplied URL.
const DRIVE = 'https://www.googleapis.com';
const GITHUB = 'https://api.github.com';
const encoder = new TextEncoder();
const maxBytes = 100_000_000;
const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value);

async function call(network, url, token, options = {}) {
  const response = await network(url,{...options,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    headers:{Accept:'application/json',Authorization:'Bearer ' + token,...options.headers}});
  if (!response.ok) {
    if (response.status===403 && new URL(url).origin===DRIVE) {
      const error=(await response.json().catch(()=>({}))).error;
      if (error?.details?.some(item=>item.reason==='SERVICE_DISABLED') || error?.errors?.some(item=>item.reason==='accessNotConfigured'))
        throw new Error('Google Drive API must be enabled for this WRAITER site before files can be stored there.');
    }
    const message = response.status === 401 ? 'Reconnect this account in Document storage.' :
      response.status === 404 ? 'The provider could not find this file or location. Check your storage connection.' :
      response.status === 403 ? 'The provider denied access. Check folder or repository permissions and available space.' :
      'The storage provider could not complete the request (' + response.status + ').';
    throw Object.assign(new Error(message),{status:response.status,providerError:true});
  }
  return response;
}
const send = (method, body) => ({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const driveList = q => DRIVE + '/drive/v3/files?' + new URLSearchParams({q,spaces:'drive',fields:'files(id,name),nextPageToken',pageSize:'100'});
const folderProperty = owner => "appProperties has { key='wraiterAccount' and value='" + owner + "' }";

export async function driveFolder(network, token, owner) {
  if (!safeId(owner)) throw new Error('Invalid library account.');
  const q = "trashed=false and mimeType='application/vnd.google-apps.folder' and " + folderProperty(owner);
  const existing = await (await call(network,driveList(q),token)).json();
  if (existing.files?.[0]) return {folder:existing.files[0].id};
  const result = await (await call(network,DRIVE+'/drive/v3/files?fields=id',token,send('POST',{
    name:'WRAITER',mimeType:'application/vnd.google-apps.folder',appProperties:{wraiterAccount:owner}
  }))).json();
  if (!safeId(result.id)) throw new Error('Google Drive did not return a folder.');
  return {folder:result.id};
}

export async function githubRepositories(network, token) {
  async function pages(path,key) {
    const values=[];
    for (let page=1; ; page++) {
      const result=await (await call(network,GITHUB+path+'?per_page=100&page='+page,token)).json();
      if (!Array.isArray(result[key])) throw new Error('GitHub did not return the available repositories.');
      values.push(...result[key]);
      if (result[key].length < 100) return values;
    }
  }
  const repos=new Map();
  for (const installation of await pages('/user/installations','installations')) {
    if (!Number.isSafeInteger(installation.id) || installation.permissions?.contents !== 'write') continue;
    for (const repo of await pages('/user/installations/'+installation.id+'/repositories','repositories')) {
      if (repo.private && !repo.archived && !repo.disabled && repo.permissions?.push !== false && Number.isSafeInteger(repo.id))
        repos.set(repo.id,{repo:repo.id,name:repo.full_name});
    }
  }
  return [...repos.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
async function repoUrl(network,token,id) {
  if (!Number.isSafeInteger(id) || id<1) throw new Error('Invalid repository.');
  const repo=await (await call(network,GITHUB+'/repositories/'+id,token)).json();
  if (repo.id!==id || !repo.private || !/^[\w.-]+\/[\w.-]+$/.test(repo.full_name)) throw new Error('Choose a private GitHub repository for your manuscripts.');
  return GITHUB+'/repos/'+repo.full_name;
}
function contentPath(owner,object) {
  if (!safeId(owner) || !/^[a-f0-9-]{36}$/.test(object)) throw new Error('Invalid provider file identifier.');
  return '/contents/WRAITER/'+owner+'/'+object+'.wraiter';
}
function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let output='';
  for (let i=0;i<bytes.length;i+=24576) output+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
  return output;
}
async function digest(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''); }

export async function writeProviderFile(network,token,owner,plan,value,signal) {
  const bytes=encoder.encode(JSON.stringify(value));
  if (bytes.length>maxBytes) throw new Error('This manuscript exceeds the provider file size limit.');
  const checksum=await digest(bytes);
  const {provider,location,object}=plan;
  let file;
  if (provider==='google' && safeId(location.folder)) {
    const title=typeof value.title==='string' && value.title.replace(/[\x00-\x1f<>:"/\\|?*]/g,'-').trim().slice(0,120);
    const meta={name:(title || object)+'.wraiter',parents:[location.folder],appProperties:{wraiterAccount:owner,wraiterObject:object}};
    if (bytes.length>5_000_000) {
      const session=await call(network,DRIVE+'/upload/drive/v3/files?uploadType=resumable&fields=id',token,{
        ...send('POST',meta),headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/json','X-Upload-Content-Length':String(bytes.length)},signal
      });
      const endpoint=new URL(session.headers.get('Location'));
      if (endpoint.origin!==DRIVE || endpoint.pathname!=='/upload/drive/v3/files' || endpoint.username || endpoint.password)
        throw new Error('Google Drive returned an unexpected upload location.');
      file=(await (await call(network,endpoint.href,token,{method:'PUT',headers:{'Content-Type':'application/json'},body:bytes,signal})).json()).id;
    } else {
      const boundary='wraiter-'+crypto.randomUUID();
      const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',bytes,'\r\n--'+boundary+'--']);
      file=(await (await call(network,DRIVE+'/upload/drive/v3/files?uploadType=multipart&fields=id',token,{
        method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body,signal
      })).json()).id;
    }
  } else if (provider==='github') {
    const root=await repoUrl(network,token,location.repo);
    const result=await (await call(network,root+contentPath(owner,object),token,{...send('PUT',{message:'Save WRAITER manuscript',content:base64(bytes)}),signal})).json();
    file=result.content?.sha;
  }
  if (!safeId(file)) throw new Error('The provider did not confirm the saved file.');
  return {remote:{provider,location,object,file,digest:checksum},bytes:bytes.length};
}

export async function readProviderFile(network,token,owner,remote,signal) {
  if (!safeId(remote.file)) throw new Error('Invalid provider file identifier.');
  let response;
  if (remote.provider==='google') response=await call(network,DRIVE+'/drive/v3/files/'+remote.file+'?alt=media',token,{signal});
  else if (remote.provider==='github') {
    const root=await repoUrl(network,token,remote.location.repo);
    response=await call(network,root+'/git/blobs/'+remote.file,token,{signal,headers:{Accept:'application/vnd.github.raw+json'}});
  } else throw new Error('Unsupported document storage.');
  if (Number(response.headers.get('Content-Length'))>maxBytes) throw new Error('This provider file is too large.');
  const reader=response.body.getReader(), chunks=[];
  let length=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>maxBytes) { await reader.cancel(); throw new Error('This provider file is too large.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(length);
  let offset=0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
  if (await digest(bytes)!==remote.digest) throw new Error('The provider file changed outside WRAITER. Download it from your provider to inspect the changes.');
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function removeProviderFile(network,token,owner,remote) {
  if (!remote.file) {
    if (remote.provider==='google' && safeId(remote.object) && safeId(owner)) {
      const q=folderProperty(owner)+" and trashed=false and appProperties has { key='wraiterObject' and value='"+remote.object+"' }";
      const result=await (await call(network,driveList(q),token)).json();
      for (const entry of result.files) await removeProviderFile(network,token,owner,{...remote,file:entry.id});
    } else if (remote.provider==='github') {
      const root=await repoUrl(network,token,remote.location.repo);
      let file;
      try { file=await (await call(network,root+contentPath(owner,remote.object),token)).json(); }
      catch (error) {if(error.status===404)return;throw error;}
      await removeProviderFile(network,token,owner,{...remote,file:file.sha});
    }
    return;
  }
  if (!safeId(remote.file)) throw new Error('Invalid provider file identifier.');
  if (remote.provider==='google') {
    const url=DRIVE+'/drive/v3/files/'+remote.file;
    const file=await (await call(network,url+'?fields=appProperties,trashed',token)).json();
    if (file.trashed) return;
    if (file.appProperties?.wraiterAccount!==owner || file.appProperties?.wraiterObject!==remote.object) throw new Error('The provider file does not belong to this library.');
    await call(network,url,token,send('PATCH',{trashed:true}));
  } else if (remote.provider==='github') {
    const root=await repoUrl(network,token,remote.location.repo);
    await call(network,root+contentPath(owner,remote.object),token,send('DELETE',{message:'Remove superseded WRAITER file',sha:remote.file}));
  }
}
