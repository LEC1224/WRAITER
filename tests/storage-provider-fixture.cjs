const assert = require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');

function providerFiles() {
  const drive=new Map(), git=new Map(), paths=new Map();
  const repo={id:24,private:true,full_name:'writer/books',permissions:{push:true}};
  const network=async (url,options={})=>{
    const {hostname,pathname,searchParams}=new URL(url);
    assert.ok(options.headers.Authorization.startsWith('Bearer '));
    if(hostname==='www.googleapis.com'){
      if(pathname==='/drive/v3/files' && options.method==='POST') return Response.json({id:'WraiterFolder'});
      if(pathname==='/drive/v3/files') return Response.json({files:[]});
      if(pathname==='/upload/drive/v3/files'){
        const boundary=options.headers['Content-Type'].split('boundary=')[1], parts=(await options.body.text()).split('--'+boundary);
        const body=i=>parts[i].split('\r\n\r\n')[1].slice(0,-2), file=randomUUID();
        drive.set(file,{metadata:JSON.parse(body(1)),content:body(2),trashed:false});
        return Response.json({id:file});
      }
      const entry=drive.get(pathname.split('/').pop()); if(!entry) return new Response(null,{status:404});
      if(searchParams.get('alt')==='media') return new Response(entry.content);
      if(options.method==='PATCH') entry.trashed=true;
      return Response.json({...entry.metadata,trashed:entry.trashed});
    }
    assert.equal(hostname,'api.github.com');
    if(pathname==='/user/installations') return Response.json({installations:[{id:7,permissions:{contents:'write'}}]});
    if(pathname==='/user/installations/7/repositories') return Response.json({repositories:[repo,{...repo,id:26,private:false}]});
    if(pathname==='/repositories/24') return Response.json(repo);
    const bytes=options.body && JSON.parse(options.body);
    if(pathname.includes('/contents/') && options.method==='PUT'){
      assert.ok(!paths.has(pathname));
      const data=Buffer.from(bytes.content,'base64'), sha=createHash('sha1').update(data).digest('hex');
      git.set(sha,data);paths.set(pathname,sha);return Response.json({content:{sha}});
    }
    if(pathname.includes('/contents/') && options.method==='DELETE'){assert.equal(bytes.sha,paths.get(pathname));paths.delete(pathname);return Response.json({});}
    if(pathname.includes('/git/blobs/')) {assert.equal(options.headers.Accept,'application/vnd.github.raw+json');return new Response(git.get(pathname.split('/').pop()));}
    throw new Error('Unexpected provider request: '+pathname);
  };
  return {network,drive,git,paths};
}

module.exports={providerFiles};
