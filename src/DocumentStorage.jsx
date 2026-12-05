import React, { useEffect, useRef, useState } from 'react';
import { Cloud, Folder, Github } from 'lucide-react';
import './document-storage.css';

export const storageNames={google:'Google Drive',github:'GitHub',wraiter:'WRAITER Cloud'};
const icons={google:Folder,github:Github,wraiter:Cloud};

export default function DocumentStorage({actions,onChange}) {
  const [state,setState]=useState(null), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [pending,setPending]=useState(''), [repos,setRepos]=useState(null), [chosen,setChosen]=useState('');
  const current=useRef(true);
  async function refresh() {
    const next=await actions.manage('status');
    if (current.current) { setState(next); onChange?.(next.preferred); }
    return next;
  }
  useEffect(()=>{
    current.current=true;
    refresh().catch(e=>{if(current.current)setError(e.message);});
    return ()=>{current.current=false;};
  },[actions]);
  async function run(action) {
    setError(''); setBusy(true);
    try { await action(); } catch(e) { if(current.current)setError(e.message); }
    finally { if(current.current)setBusy(false); }
  }
  async function select(provider,target) {
    await actions.manage('select',{provider,target});
    if (current.current) { setRepos(null); setPending(''); await refresh(); }
  }
  async function choose(provider,changeRepository=false) {
    if (provider==='github') {
      const currentRepo=state?.providers.find(p=>p.provider==='github')?.location;
      if (currentRepo && !changeRepository) return select(provider,currentRepo);
      const available=await actions.manage('repositories',{provider});
      if (current.current) { setRepos(available); setChosen(String(available[0]?.repo || '')); }
    } else await select(provider,state?.providers.find(p=>p.provider===provider)?.location);
  }
  useEffect(()=>{
    if (!pending) return;
    let active=true, running=false;
    const poll=async()=>{
      if (!active || running) return;
      running=true;
      try {
        const next=await refresh();
        if (active && next.providers.find(p=>p.provider===pending)?.connected) {
          active=false; setPending(''); await run(()=>choose(pending));
        }
      } catch(e) { if(active) { setError(e.message); setPending(''); } }
      finally { running=false; }
    };
    const timer=setInterval(poll,1800);
    const timeout=setTimeout(()=>{if(active){setPending('');setError('The provider connection expired. Connect again to continue.');}},600_000);
    window.addEventListener('focus',poll);
    return ()=>{active=false;clearInterval(timer);clearTimeout(timeout);window.removeEventListener('focus',poll);};
  },[pending,actions]);
  async function connect(row) {
    if (row.provider==='wraiter') return select('wraiter');
    if (!row.connected) {
      await actions.connect(row.provider);
      if (!current.current) return;
      const next=await refresh();
      if (!next.providers.find(p=>p.provider===row.provider)?.connected) {setPending(row.provider);return;}
    }
    await choose(row.provider);
  }
  const rows=state ? [...state.providers].sort((a,b)=>Number(b.provider===state.signedInWith)-Number(a.provider===state.signedInWith)).concat({provider:'wraiter',available:true,connected:true}) : [];
  const destination = state?.preferred;
  return <details className="storage-disclosure">
    <summary>{destination && destination !== 'wraiter'
      ? `Manage ${storageNames[destination]} storage`
      : 'Save to GitHub or Google Drive'}</summary>
    <section className="document-storage" aria-label="Document storage">
      <p>Choose where new manuscripts are saved. Files in your Google Drive or GitHub repository use your own storage.</p>
      {!state && !error && <p role="status">Loading storage options…</p>}
      {rows.map(row=>{
        const id=row.provider, Icon=icons[id], selected=id===state.preferred;
        const detail=id==='google' ? (state.signedInWith==='google' ? 'Signed in with Google · WRAITER folder in your Drive' : 'WRAITER folder in your Drive') : id==='github' ? row.location?.name || 'A private repository you choose' : '250 MB included';
        return <div key={id} className="document-storage-row"><Icon size={18} aria-hidden="true"/><div><strong>{storageNames[id]}</strong><small>{detail}</small>
          {selected && <small className="storage-current">Default for new documents</small>}</div>
          {!row.available ? <small>Unavailable on this site</small> : (!selected || !row.connected) ?
            <button type="button" className="secondary-button" disabled={busy || !!pending} onClick={()=>run(()=>connect(row))}>
              {row.connected ? 'Use' : row.location ? 'Reconnect' : 'Connect'} {id==='github' ? 'GitHub repository' : storageNames[id]}
            </button> : id==='github' && <button type="button" className="secondary-button" disabled={busy || !!pending} onClick={()=>run(()=>choose(id,true))}>Change repository</button>}
          {row.connected && id!=='wraiter' && <button type="button" className="text-button" disabled={busy || !!pending} onClick={()=>run(async()=>{await actions.manage('disconnect',{provider:id});await refresh();})}>Disconnect {storageNames[id]} storage on this device</button>}
          {row.needsCleanup && !row.connected && <small>Reconnect to remove superseded files from this provider.</small>}
        </div>;
      })}
      {pending && <p role="status">Finish connecting {storageNames[pending]} in your browser. <button type="button" className="text-button" onClick={()=>setPending('')}>Cancel</button></p>}
      {repos && <div className="storage-repositories">
        {repos.length ? <><label>GitHub repository<select value={chosen} onChange={event=>setChosen(event.target.value)}>{repos.map(repo=><option key={repo.repo} value={repo.repo}>{repo.name}</option>)}</select></label>
          <button type="button" className="primary-button" disabled={busy || !chosen} onClick={()=>run(()=>select('github',repos.find(r=>String(r.repo)===chosen)))}>Use this repository</button></> :
          <p>Give WRAITER access to a private repository on GitHub, then refresh this list.</p>}
        <button type="button" className="text-button" onClick={()=>actions.openInstall(state.providers.find(p=>p.provider==='github').install)}>Choose repositories on GitHub</button>
        <button type="button" className="text-button" disabled={busy} onClick={()=>run(()=>choose('github',true))}>Refresh repositories</button>
        <button type="button" className="text-button" onClick={()=>setRepos(null)}>Cancel</button>
      </div>}
      {busy && <p role="status">Connecting storage…</p>}
      {error && <p className="vault-error" role="alert">{error} <button type="button" className="text-button" onClick={()=>run(refresh)}>Refresh</button></p>}
    </section>
  </details>;
}
