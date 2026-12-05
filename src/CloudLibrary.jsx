import React, { useEffect, useMemo, useState } from 'react';
import { Cloud, Download, Upload, RefreshCw } from 'lucide-react';

import { SocialButtons, SignInMethods } from './SocialSignIn.jsx';
import VaultControls from './VaultControls.jsx';
import DocumentStorage, { storageNames } from './DocumentStorage.jsx';

const size = bytes => `${Number(((bytes || 0) / 1_000_000).toFixed(1))} MB`;
export default function CloudLibrary({ Modal, onClose, project, onOpen, onUpload }) {
  const api = window.wraiter;
  const [status, setStatus] = useState(null), [library, setLibrary] = useState(null), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const social = useMemo(() => ({
    providers: api.cloudSocialProviders, methods: api.cloudSocialMethods, cancel: api.cloudSocialCancel,
    start: (provider, intent) => api.cloudSocialStart({ provider, intent }), proof: api.cloudSocialProof, unlink: api.cloudSocialUnlink
  }), [api]);
  const [preferred,setPreferred]=useState('wraiter');
  const storageActions=useMemo(()=>({manage:(action,input)=>api.cloudStorage({action,input}),connect:provider=>api.cloudSocialStart({provider,intent:'storage'}),openInstall:url=>api.openLink(url)}),[api]);
  const actions = useMemo(() => ({
    disableEncryption: api.cloudVaultDisableEncryption, prepare: api.cloudVaultPrepare, commit: api.cloudVaultCommit, unlock: api.cloudVaultUnlock,
    startPairing: api.cloudVaultStartPairing, checkPairing: api.cloudVaultCheckPairing,
    cancelPairing: api.cloudVaultCancelPairing, approveDevice: api.cloudVaultApproveDevice
  }), [api]);
  async function refresh() { const next = await api.cloudStatus(); setStatus(next); setLibrary(next.connected && next.vault?.unlocked ? await api.cloudList() : null); }
  useEffect(() => { refresh().catch(error => setError(error.message)); }, []);
  async function perform(action) { setBusy(true); setError(''); setMessage(''); try { await action(); } catch (error) { setError(String(error.message || error)); } finally { setBusy(false); } }
  async function signOut() { if (status?.user?.email) setEmail(status.user.email); await api.cloudLogout(); setPassword(''); await refresh(); }
  return <Modal title="WRAITER cloud library" subtitle={status?.vault?.version === 4 ? "Cloud documents are stored unencrypted in their chosen location." : status?.vault?.exists ? "Cloud documents and titles are encrypted on your device." : "Local desktop documents are uploaded only when you choose to upload them."} onClose={busy ? () => {} : onClose} wide>
    {!status ? <p role="status">Checking your cloud account…</p> : !status.connected ? <form className="cloud-login" onSubmit={event => { event.preventDefault(); perform(async () => { await api.cloudLogin({ email, password }); setPassword(''); await refresh(); }); }}>
      <label>Email<input className="field-input" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></label>
      <label>Password<input className="field-input" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
      <p className="small-muted">To create an account with a WRAITER password, register at <button type="button" className="text-button" onClick={() => api.openLink('https://wraiter.lecani.se')}>wraiter.lecani.se</button>.</p>
      <button className="primary-button" disabled={busy}>Sign in</button>
      <SocialButtons actions={social} disabled={busy} onSignedIn={refresh}/>
    </form> : <>
      <div className="cloud-account-row"><div><Cloud size={18} /><strong>{status.user?.email}</strong><small>{size(library?.usedBytes ?? status.usedBytes)} of {size(library?.quotaBytes ?? status.quotaBytes ?? 250_000_000)} used</small></div><button className="secondary-button" disabled={busy} onClick={() => perform(refresh)}><RefreshCw size={14} />Refresh</button><button className="secondary-button" disabled={busy} onClick={() => perform(signOut)}>Sign out</button></div>
      {status.providerStorage && <DocumentStorage actions={storageActions} onChange={setPreferred}/>}
      <SignInMethods actions={social}/>
      {!status.vault?.unlocked ? <VaultControls key={status.user.id + ':' + status.vault.revision} version={status.vault.version} unlockMethod={status.vault.unlockMethod} deviceSetup={status.trustedDeviceSetup === true} hasRecovery={status.vault.canUseRecoveryKey} unlocked={false} actions={actions} onDone={refresh}/> : <>
        <details className="cloud-vault-settings"><summary>Document access</summary>
          <VaultControls key={status.vault.version} version={status.vault.version} unlockMethod={status.vault.unlockMethod} deviceSetup={status.trustedDeviceSetup === true} hasRecovery={status.vault.canUseRecoveryKey} unlocked actions={actions} onDone={refresh} rememberDefault={status.vault.remembered}/>
        </details>
        {status.vault.migration?.failures?.length > 0 && <div className="connection-status error" role="alert"><p>Some earlier documents could not be encrypted. Their existing cloud copies were preserved. Download important drafts and retry before treating those copies as private.</p><button className="secondary-button" disabled={busy} onClick={() => perform(async () => { await api.cloudVaultMigrate(); await refresh(); })}>Retry encrypting earlier documents</button></div>}
        <div className="cloud-upload-actions"><button className="primary-button" disabled={busy || !project} onClick={() => perform(async () => { await onUpload(false); await refresh(); setMessage(status.vault.version === 4 ? 'Unencrypted cloud copy saved.' : 'Encrypted cloud copy saved. Local file saving remains separate.'); })}><Upload size={15} />Upload / update current manuscript</button><button className="secondary-button" disabled={busy || !project} onClick={() => perform(async () => { await onUpload(true); await refresh(); setMessage(status.vault.version === 4 ? 'Saved as a separate unencrypted cloud document.' : 'Saved as a separate encrypted cloud document.'); })}>Upload as new copy</button></div>
        <p className="small-muted">Uploads are explicit. Open creates a separate local draft. Each desktop upload starts fresh cloud undo history; your complete desktop undo history and embedded checkpoints stay preserved. Use Upload / update to send changes.</p>
        <div className="cloud-document-list">{library?.documents?.length ? library.documents.map(document => <div className="cloud-document-row" key={document.id}><div><strong>{document.title || 'Untitled manuscript'}</strong><small>{new Date(document.updatedAt).toLocaleString()} · {size(document.bytes)} · {storageNames[document.provider || 'wraiter']}{document.legacy ? ' · Earlier unencrypted copy' : ''}</small></div>{status.providerStorage && (document.provider || 'wraiter') !== preferred && !document.unreadable && <button className="secondary-button" disabled={busy} onClick={()=>perform(async()=>{await api.cloudMove({id:document.id,destination:preferred});await refresh();})}>Move to {storageNames[preferred]}</button>}<button className="secondary-button" disabled={busy || document.unreadable} onClick={() => perform(async () => { await onOpen(document.id); onClose(); })}><Download size={15} />Open local copy</button></div>) : <p>Your cloud library is empty.</p>}</div>
      </>}
    </>}
    {message && <p className="connection-status" role="status">{message}</p>}{error && <p className="connection-status error" role="alert">{error}</p>}
  </Modal>;
}
