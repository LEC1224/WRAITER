import React, { useState } from 'react';
import { ApproveDevice, RequestApproval } from './DeviceApproval.jsx';
import './vault-controls.css';

export default function VaultControls({ version, unlocked, hasRecovery, actions, onDone, rememberDefault = false }) {
  const [mode, setMode] = useState(!unlocked && !version ? 'setup' : 'home');
  const [secret, setSecret] = useState(''), [repeat, setRepeat] = useState('');
  const [remember, setRemember] = useState(rememberDefault), [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const creating = mode === 'setup' || !version;
  const configuring = creating || mode === 'change';
  function select(next) {
    setMode(next); setSecret(''); setRepeat(''); setDraft(null); setMessage(''); setError('');
  }
  async function perform(task) {
    setBusy(true); setError(''); setMessage('');
    try { await task(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function finish(prepared) {
    await actions.commit({ id: prepared.id, remember });
    select('home'); setMessage('Document passphrase saved.');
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
  const editing = configuring || !unlocked;
  return <div className="vault-controls">
    {editing ? <form onSubmit={submit}>
      {draft ? <>
        <h3>Save your recovery key</h3>
        <p>Save this key in your password manager or another private place. It opens your documents if you lose your passphrase and trusted devices.</p>
        <label>Recovery key<input readOnly value={draft.recoveryKey} onFocus={event => event.target.select()} spellCheck={false}/></label>
        <button className="primary-button" disabled={busy}>I saved my recovery key</button>
      </> : <>
        <h3>{configuring ? version === 3 ? 'Set a new document passphrase' : 'Set up private document access' : 'Unlock documents'}</h3>
        {configuring && <p>Choose a passphrase of at least 12 characters that you have never used as your account password. Enter it only in Document access.{version && version !== 3 ? ' Your existing documents and history will open with this passphrase. Update your other WRAITER apps before using them with this library.' : ''}</p>}
        {!configuring && version === 2 && mode !== 'recovery' && <p>If you reset your account password, enter the previous password that opens your documents.</p>}
        <label>{configuring ? 'New document passphrase' : mode === 'recovery' ? 'Saved recovery key' : version === 2 ? 'Account password' : 'Document passphrase'}
          <input name={configuring ? 'new-document-passphrase' : version === 2 && mode !== 'recovery' ? 'password' : 'document-unlock-secret'} type="password" autoComplete={configuring ? 'new-password' : 'off'} required minLength={configuring ? 12 : 1} maxLength={4096} value={secret} onChange={event => setSecret(event.target.value)}/>
        </label>
        {configuring && <label>Confirm document passphrase<input type="password" autoComplete="new-password" required value={repeat} onChange={event => setRepeat(event.target.value)}/></label>}
        <label className="vault-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>Remember document access on this device</label>
        <button className="primary-button" disabled={busy}>{configuring ? 'Save document passphrase' : 'Unlock documents'}</button>
        {!configuring && hasRecovery && <button className="secondary-button" disabled={busy} type="button" onClick={() => select(mode === 'recovery' ? 'home' : 'recovery')}>{mode === 'recovery' ? 'Use password or passphrase' : 'Use recovery key'}</button>}
      </>}
      {(draft || (unlocked && configuring)) && <button className="secondary-button" disabled={busy} type="button" onClick={() => select(unlocked ? 'home' : 'setup')}>Back</button>}
    </form> : <button className="secondary-button" onClick={() => select('change')}>{version === 3 ? 'Set a new document passphrase' : 'Upgrade document protection'}</button>}
    {version === 3 && !configuring && <button className="secondary-button" disabled={busy} onClick={() => select(unlocked ? 'approve' : 'request')}>{unlocked ? 'Approve a device' : 'Approve from another device'}</button>}
    {error && <p role="alert" className="vault-error">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
