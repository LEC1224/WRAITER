import React, { useState } from 'react';
import { ApproveDevice, RequestApproval } from './DeviceApproval.jsx';
import './vault-controls.css';

export default function VaultControls({ version, unlockMethod, deviceSetup = true, unlocked, hasRecovery, actions, onDone, rememberDefault = false }) {
  const [mode, setMode] = useState(!unlocked && !version ? 'setup' : 'home');
  const [secret, setSecret] = useState(''), [repeat, setRepeat] = useState('');
  const [remember, setRemember] = useState(rememberDefault), [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const plain = version === 4;
  const creating = mode === 'setup' || !version;
  const configuring = creating || mode === 'change' || mode === 'passphrase';
  const choosingAccess = deviceSetup && configuring && (!version || plain) && !draft && mode !== 'passphrase';
  function select(next) {
    setMode(next); setSecret(''); setRepeat(''); setDraft(null); setMessage(''); setError('');
  }
  async function perform(task) {
    setBusy(true); setError(''); setMessage('');
    try { await task(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function finish(prepared) {
    await actions.commit({ id: prepared.id, remember });
    select('home'); setMessage(prepared.device ? 'This device can open your private library.' : plain ? 'Cloud encryption is on.' : 'Document passphrase saved.');
    await onDone?.();
  }
  function submit(event) {
    event.preventDefault();
    void perform(async () => {
      if (draft) return finish(draft);
      if (configuring) {
        if (secret !== repeat) throw new Error('The document passphrases do not match.');
        const prepared = await actions.prepare(secret);
        setSecret(''); setRepeat('');
        if (prepared.recoveryKey) setDraft(prepared);
        else await finish(prepared);
      } else {
        await actions.unlock({ secret, recovery: mode === 'recovery', remember });
        select('home'); await onDone?.();
      }
    });
  }
  if (version === 3 && !unlocked && mode === 'request') return <RequestApproval actions={actions} remember={remember} setRemember={setRemember} onDone={onDone} onBack={() => select('home')}/>;
  if (version === 3 && unlocked && mode === 'approve') return <ApproveDevice actions={actions} onBack={() => select('home')}/>;
  if (unlockMethod === 'trusted-device' && !unlocked && mode === 'home') return <section className="vault-controls">
    <h3>Unlock your private library</h3>
    <p>Approve this device from a device that already opens your documents, or enter your saved recovery key.</p>
    <button className="primary-button" onClick={() => select('request')}>Approve from another device</button>
    <button className="secondary-button" onClick={() => select('recovery')}>Use recovery key</button>
  </section>;
  if (mode === 'unencrypted') return <section className="vault-controls" aria-label="Confirm unencrypted storage">
    <h3>Store cloud documents unencrypted?</h3>
    <p>You’ll be able to open your cloud library as soon as you sign in, without a document passphrase. Your chosen storage will hold your titles, manuscripts and editing history in readable form. For documents in WRAITER Cloud, LEC1224’s server holds that copy.</p>
    <p>Other WRAITER users cannot access your library. HTTPS encrypts traffic between your device and WRAITER in either mode. A server administrator or anyone who gains access to the server or its backups could read unencrypted documents.</p>
    <p>“I won’t open or read your documents, and I won’t sell your data.” — LEC1224</p>
    <p>With private encryption, even a server administrator needs your document key to read the stored files. An unlocked device or a compromised app can still expose documents you open. Turning encryption on later protects the live library. Earlier unencrypted backups and Git history may still exist.</p>
    <p>Manuscripts saved locally in WRAITER desktop stay on your computer unless you choose to upload them to WRAITER Cloud.</p>
    <button className="primary-button" disabled={busy} onClick={() => perform(async () => { await actions.disableEncryption({ confirmed: true }); select('home'); await onDone?.(); })}>Store my cloud documents unencrypted</button>
    <button className="secondary-button" disabled={busy} onClick={() => select(version ? 'home' : 'setup')}>Cancel</button>
    {busy && <p role="status">Updating cloud storage. Keep this window open until the change finishes.</p>}{error && <p role="alert">{error}</p>}
  </section>;
  const editing = configuring || !unlocked;
  return <div className="vault-controls">
    {choosingAccess && <section>
      <h3>Open private documents on this device</h3>
      <p>On a personal device, WRAITER can remember your document key. Save a recovery key for new devices, or approve them from this one. Signing out forgets this device.</p>
      <button className="primary-button" disabled={busy} onClick={() => perform(async () => setDraft({ ...await actions.prepare({ method: 'trusted-device' }), device: true }))}>Trust this device and get recovery key</button>
      <button className="secondary-button" disabled={busy} onClick={()=>select('passphrase')}>Use a document passphrase</button>
      {plain && <button className="secondary-button" disabled={busy} onClick={()=>select('home')}>Cancel</button>}
    </section>}
    {choosingAccess ? null : editing ? <form onSubmit={submit}>
      {draft ? <>
        <h3>Save your recovery key</h3>
        <p>Save this key in your password manager or another private place. It opens your documents if you lose access to your trusted devices.</p>
        <label>Recovery key<input readOnly value={draft.recoveryKey} onFocus={event => event.target.select()} spellCheck={false}/></label>
        <button className="primary-button" disabled={busy}>I saved my recovery key</button>
      </> : <>
        <h3>{configuring ? plain ? 'Turn on cloud encryption' : version === 3 ? 'Set a new document passphrase' : 'Set up private document access' : 'Unlock documents'}</h3>
        {configuring && <p>Choose a passphrase of at least 12 characters that you have never used as your account password. Enter it only in Document access.{plain ? ' WRAITER will encrypt all your current cloud documents on this device. Earlier unencrypted backups and Git history may still exist.' : version && version !== 3 ? ' Your existing documents and history will open with this passphrase. Update your other WRAITER apps before using them with this library.' : ''}</p>}
        {!configuring && version === 2 && mode !== 'recovery' && <p>If you reset your account password, enter the previous password that opens your documents.</p>}
        <label>{configuring ? 'New document passphrase' : mode === 'recovery' ? 'Saved recovery key' : version === 2 ? 'Account password' : 'Document passphrase'}
          <input name={configuring ? 'new-document-passphrase' : version === 2 && mode !== 'recovery' ? 'password' : 'document-unlock-secret'} type="password" autoComplete={configuring ? 'new-password' : 'off'} required minLength={configuring ? 12 : 1} maxLength={4096} value={secret} onChange={event => setSecret(event.target.value)}/>
        </label>
        {configuring && <label>Confirm document passphrase<input type="password" autoComplete="new-password" required value={repeat} onChange={event => setRepeat(event.target.value)}/></label>}
        <label className="vault-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>Remember document access on this device</label>
        <button className="primary-button" disabled={busy}>{configuring ? 'Save document passphrase' : 'Unlock documents'}</button>
        {!configuring && hasRecovery && <button className="secondary-button" disabled={busy} type="button" onClick={() => select(mode === 'recovery' ? 'home' : 'recovery')}>{mode === 'recovery' ? (unlockMethod === 'trusted-device' ? 'Back to device approval' : 'Use password or passphrase') : 'Use recovery key'}</button>}
      </>}
      {(draft || mode === 'passphrase' || (unlocked && configuring)) && <button className="secondary-button" disabled={busy} type="button" onClick={() => select(unlocked ? 'home' : 'setup')}>Back</button>}
    </form> : <button className="secondary-button" onClick={() => select('change')}>{plain ? 'Turn on cloud encryption' : version === 3 ? 'Set a new document passphrase' : 'Upgrade document protection'}</button>}
    {plain && !configuring && <p>Your cloud documents are stored unencrypted in their chosen location.</p>}
    {!plain && !draft && (!version || (unlocked && !configuring)) && <button className="secondary-button" disabled={busy} onClick={() => select('unencrypted')}>{version ? 'Turn off cloud encryption…' : 'Use unencrypted storage…'}</button>}
    {version === 3 && !configuring && <button className="secondary-button" disabled={busy} onClick={() => select(unlocked ? 'approve' : 'request')}>{unlocked ? 'Approve a device' : 'Approve from another device'}</button>}
    {busy && plain && draft && <p role="status">Encrypting your cloud library. Keep this window open until the change finishes.</p>}
    {error && <p role="alert" className="vault-error">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
