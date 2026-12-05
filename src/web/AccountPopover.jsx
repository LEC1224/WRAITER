import React, { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { formatBytes } from './api.js';
import { SignInMethods } from '../SocialSignIn.jsx';
import { socialActions } from './social-actions.js';
import PasswordChange from './PasswordChange.jsx';
import VaultControls from '../VaultControls.jsx';

export default function AccountPopover({ account, used, quota, documentKey, access, remember, busy, trigger, onClose, onLogout, onPasswordChange, onDelete }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const panel = useRef(null);
  useEffect(() => {
    function outside(event) {
      if (!panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) onClose();
    }
    function escape(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose, trigger]);

  function submitDelete(event) {
    event.preventDefault();
    onDelete(new FormData(event.currentTarget).get('password'));
  }
  return <section className="web-account-popover" id="web-account-panel" aria-label="Account options" ref={panel}>
    <strong>Account</strong>
    <p>{account.user.email}</p>
    <p>{formatBytes(used)} of {formatBytes(quota)} used</p>
    <button onClick={onLogout} disabled={busy}><LogOut size={16}/>Sign out</button>
    <details className="cloud-vault-settings"><summary>Document access</summary>
      <VaultControls key={access.state.vault?.version} version={access.state.vault?.version} unlockMethod={access.state.vault?.unlockMethod} hasRecovery={Boolean(access.state.vault?.recovery)} unlocked actions={access} rememberDefault={remember}/>
    </details>
    <SignInMethods actions={socialActions}/>
    <PasswordChange unencrypted={access.state.vault?.version === 4} user={account.user} sessionTag={account.sessionCacheTag} documentKey={documentKey} onChanged={onPasswordChange}/>
    <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy &amp; data</a>
    <button className="web-delete-account" aria-expanded={confirmDelete} onClick={() => setConfirmDelete(value => !value)}>Delete account…</button>
    {confirmDelete && <form className="web-delete-form" onSubmit={submitDelete}>
      <p>This permanently deletes your WRAITER account, hosted documents and settings. Files in your own Drive or repository stay there. Download your library first.</p>
      {account.user.passwordless ? <label><input type="checkbox" required/> I confirm permanent deletion of my cloud account and documents.</label> : <label>Current password<input name="password" type="password" autoComplete="current-password" required/></label>}
      <button disabled={busy}>Delete my account and data</button>
    </form>}
    <small>AI requests use your own provider’s API key and billing. Keys stay in this browser session.</small>
  </section>;
}
