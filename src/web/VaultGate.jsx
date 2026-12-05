import React, { useState } from 'react';
import { SignInMethods } from '../SocialSignIn.jsx';
import { socialActions } from './social-actions.js';
import VaultControls from '../VaultControls.jsx';
import DocumentStorage from '../DocumentStorage.jsx';
import { request } from './api.js';
import appIcon from '../../assets/icon.svg';

function LockedAccountControls({ disabled, user, sessionTag }) {
  const [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function remove(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await request('/api/account', { method: 'DELETE', expectedUser: user.id, expectedSession: sessionTag, body: { password, confirmDelete: true } }); location.assign('/'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <details className="web-locked-account"><summary>Account controls</summary><form onSubmit={remove}><p>Delete your account and its cloud documents even if you cannot unlock them. Files in your own Drive or repository, downloads and browser recovery copies stay with you.</p>{user.passwordless ? <label><input type="checkbox" required/> I confirm permanent deletion of my cloud account and documents.</label> : <label>Current account password<input type="password" autoComplete="current-password" required disabled={disabled || busy} value={password} onChange={event => setPassword(event.target.value)}/></label>}{error && <div className="web-message error" role="alert">{error}</div>}<button className="secondary-button" disabled={disabled || busy}>Delete my account and data</button></form></details>;
}

export default function VaultGate({ storageActions, user, state, sessionTag, actions, onSignOut, onRefresh }) {
  const [error, setError] = useState('');
  return <main className="web-vault-screen"><section className="web-vault-card">
    <div className="web-brand compact"><img className="web-brand-mark" src={appIcon} alt=""/><span>WRAITER<small>Document access</small></span></div>
    <p className="web-vault-account">{user.email}</p>
    {storageActions && <DocumentStorage actions={storageActions}/>}
    <VaultControls version={state.vault?.version} unlockMethod={state.vault?.unlockMethod} hasRecovery={Boolean(state.vault?.recovery)} unlocked={false} actions={actions}/>
    <button className="web-text-button" onClick={() => onRefresh().catch(err => setError(err.message))}>Refresh document access</button>
    <button className="web-text-button" onClick={() => onSignOut().catch(err => setError(err.message))}>Sign out</button>
    {error && <p role="alert">{error}</p>}
    <SignInMethods actions={socialActions}/>
    <LockedAccountControls user={user} sessionTag={sessionTag}/>
    <a className="web-privacy-link" href="/privacy.html" target="_blank" rel="noreferrer">Privacy &amp; data</a>
  </section></main>;
}
