import React, { useState } from 'react';
import { BookOpen, Cloud, Download, FileText, LoaderCircle, Plus, RefreshCw, Search, Settings2, Trash2, Upload } from 'lucide-react';
import DocumentStorage, {storageNames} from '../DocumentStorage.jsx';
import { download, filename, formatBytes } from './api.js';

function DocumentCard({ item, busy, preferred, onMove, onOpen, onRename, onDownload, onRemove }) {
  const readOnly = item.unreadable || item.legacy;
  const date = new Date(item.updatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return <article className="web-doc-card">
    <button className="web-doc-open" onClick={() => onOpen(item.id)} disabled={busy || readOnly}>
      <div className="web-document-icon"><FileText size={27}/></div>
      <h3>{item.title}</h3>
      <p>
        {item.legacy && <span className="web-unreadable">Earlier unencrypted copy. Download or delete it, or retry encryption.<br/></span>}
        {item.unreadable && <span className="web-unreadable">Download the encrypted record or delete it. Other documents are unaffected.<br/></span>}
        {date} · {formatBytes(item.bytes || 0)} · {storageNames[item.provider || 'wraiter']}
      </p>
      <span className="web-doc-continue">Continue writing <span>→</span></span>
    </button>
    <div className="web-doc-actions">
      {onMove && preferred && preferred!==(item.provider || 'wraiter') && <button disabled={busy || item.unreadable} onClick={()=>onMove(item,preferred)}>Move to {storageNames[preferred]}</button>}
      <button onClick={() => onRename(item)} disabled={busy || readOnly}>Rename</button>
      <button onClick={() => onDownload(item)} disabled={busy}
        title={item.unreadable ? 'Download encrypted record' : 'Download WRAITER document'}
        aria-label={item.unreadable ? `Download encrypted ${item.id}` : `Download ${item.title}`}><Download size={15}/></button>
      <button onClick={() => onRemove(item)} disabled={busy} title="Delete document" aria-label={`Delete ${item.title}`}><Trash2 size={15}/></button>
    </div>
  </article>;
}

function RecoveryDrafts({ records, onDiscard, onRecoverEarlier }) {
  const [secret,setSecret] = useState(''), [status,setStatus] = useState(''), [working,setWorking] = useState(false);
  async function recover(event) {
    event.preventDefault(); setWorking(true); setStatus('');
    try { setStatus(await onRecoverEarlier(secret)); setSecret(''); }
    catch (error) { setStatus(error.message); }
    finally { setWorking(false); }
  }
  function downloadDraft(record) {
    const name = record.unreadable ? `${filename(record.project.id)} - stored recovery.json` : `${filename(record.project.title)} - recovery.wraiter`;
    download(JSON.stringify(record.unreadable ? record.raw : record.project, null, 2), name);
  }
  if (!records.length) return null;
  return <section className="web-recovery">
    <h3>Browser recovery drafts</h3>
    <p>These drafts have edits that were not confirmed by the cloud. Download a copy before reopening or replacing a cloud document.</p>
    {onRecoverEarlier && records.some(record => record.unreadable) && <details><summary>Recover drafts from an earlier encryption setting</summary>
      <form onSubmit={recover}><label>Earlier document passphrase or recovery key<input type="password" autoComplete="off" value={secret} onChange={event => setSecret(event.target.value)} required/></label>
        <button disabled={working}>Recover browser drafts</button>{status && <p role="status">{status}</p>}</form></details>}
    {records.map(record => <div key={JSON.stringify(record.key)}>
      <span>{record.project.title}
        {record.unreadable && <small>Its stored record is preserved. Download it before discarding.</small>}
        <small>{new Date(record.savedAt).toLocaleString()}</small>
      </span>
      <button onClick={() => downloadDraft(record)}><Download size={15}/>Download recovery</button>
      <button onClick={() => onDiscard(record)}>Discard</button>
    </div>)}
  </section>;
}

export default function DocumentLibrary({ storageActions, onMove, unencrypted, onRecoverEarlier, listing, recoveries, query, onQuery, busy, notice, exportProgress, onCancelExport,
  onCreate, onImport, onRefresh, onExport, onOpen, onRename, onDownload, onRemove, onRetryEncryption, onDiscard }) {
  const [preferred,setPreferred]=useState('');
  const documents = listing?.documents || [];
  const term = query.toLocaleLowerCase();
  const visible = term ? documents.filter(item => item.title.toLocaleLowerCase().includes(term)) : documents;
  const used = listing?.usedBytes || 0, quota = listing?.quotaBytes ?? 250_000_000;
  return <main className="web-library">
    <div className="web-library-heading">
      <div><h1>Document library</h1><p>{unencrypted ? 'Cloud encryption is off.' : 'Documents are decrypted on this device.'}</p></div>
      <button className="web-submit" disabled={busy} onClick={onCreate}><Plus size={18}/>New document</button>
    </div>
    {notice && <div className="web-message success" role="status">{notice}</div>}
    <div className="web-library-tools">
      <label className="web-search"><Search size={18}/>
        <input type="search" aria-label="Search your documents" placeholder="Find a document…" value={query} onChange={event => onQuery(event.target.value)}/>
      </label>
      <button onClick={onRefresh} disabled={busy} title="Refresh library"><RefreshCw size={17}/></button>
      <button className="web-outline-button" onClick={onImport} disabled={busy}><Upload size={16}/>Import document</button>
      <button className="web-outline-button" onClick={onExport} disabled={busy || !documents.length}><Download size={16}/>Download library</button>
    </div>
    <p className="web-export-note">Downloads a copy you can open in WRAITER desktop.</p>
    {exportProgress && <div className="web-export-progress" role="status">
      <span>{exportProgress}</span><button className="secondary-button" onClick={onCancelExport}>Cancel</button>
    </div>}
    <div className="web-library-content">
      <section className="web-documents">
        <div className="web-section-heading"><h2>Documents <span>{documents.length}</span></h2><span>LAST EDITED</span></div>
        {busy && <div className="web-working" role="status"><LoaderCircle className="spin" size={17}/>Working…</div>}
        {visible.length ? <div className="web-doc-grid">
          {visible.map(item => <DocumentCard key={item.id} item={item} preferred={preferred} onMove={onMove} busy={busy} onOpen={onOpen} onRename={onRename} onDownload={onDownload} onRemove={onRemove}/>)}
        </div> : <div className="web-empty">
          <BookOpen size={40}/><h3>{query ? 'No documents match your search.' : 'No documents'}</h3>
          <p>{query ? 'Try another title.' : 'Create or import a document.'}</p>
          {!query && <button className="web-outline-button" onClick={onCreate} disabled={busy}><Plus size={17}/>New document</button>}
        </div>}
        {documents.some(item => item.legacy) && <section className="web-recovery">
          <h3>Earlier unencrypted documents</h3>
          <p>These documents remain read-only until encryption succeeds. Download or remove documents if your storage is full. Other documents remain available.</p>
          <button disabled={busy} onClick={onRetryEncryption}>Retry encryption</button>
        </section>}
        <RecoveryDrafts records={recoveries} onDiscard={onDiscard} onRecoverEarlier={onRecoverEarlier}/>
      </section>
      <aside className="web-library-aside">
        <div className="web-storage-card">
          <Cloud size={22}/><h3>Included WRAITER storage</h3><p>This allowance covers documents kept on LEC1224’s server.</p>
          <div className="web-quota-track"><span style={{ width: `${Math.min(100, used / quota * 100)}%` }}/></div>
          <div className="web-quota-label"><strong>{formatBytes(used)}</strong><span>of {formatBytes(quota)}</span></div>
          <small>Includes documents, conversations, references and saved checkpoints.</small>
          {storageActions && <DocumentStorage actions={storageActions} onChange={setPreferred}/>}
        </div>
        <div className="web-ai-note"><Settings2 size={18}/><div>
          <strong>AI connection</strong><p>Connect your own cloud provider in the editor’s Settings → Connections. Writing works without AI.</p>
        </div></div>
      </aside>
    </div>
  </main>;
}
