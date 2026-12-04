import React, { useEffect, useState } from 'react';
import './social-signin.css';
import googleButton from '../assets/social-google.png';
import microsoftButton from '../assets/social-microsoft.png';

const names = { google: 'Google', microsoft: 'Microsoft', facebook: 'Facebook', github: 'GitHub' };
const brandedButtons = { google: googleButton, microsoft: microsoftButton };

export function SocialButtons({ actions, disabled, onSignedIn }) {
  const [options, setOptions] = useState([]), [pending, setPending] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    actions.providers().then(value => { if (active) setOptions(value.providers); }).catch(() => {});
    return () => { active = false; actions.cancel?.(); };
  }, [actions]);
  async function signIn(provider) {
    setPending(provider); setError('');
    try { await actions.start(provider, 'signin'); await onSignedIn?.(); }
    catch (err) { setError(err.message); } finally { setPending(''); }
  }
  if (!options.length) return null;
  return <div className="social-signin">
    <p className="social-link-help">Already use WRAITER? To connect a new provider, sign in as usual and open Sign-in methods.</p>
    {options.map(({ id, name }) => <button key={id} type="button" className={brandedButtons[id] ? 'social-brand' : 'secondary-button'} disabled={disabled || !!pending} onClick={() => signIn(id)}>
      {brandedButtons[id] ? <img src={brandedButtons[id]} alt={'Sign in with ' + name}/> : 'Sign in with ' + name}
    </button>)}
    {pending && actions.cancel && <div role="status">Continue in your browser. <button type="button" className="text-button" onClick={() => actions.cancel()}>Cancel sign-in</button></div>}
    {error && <p className="connection-status error" role="alert">{error}</p>}
  </div>;
}

export function SignInMethods({ actions }) {
  const [open, setOpen] = useState(false), [data, setData] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [password, setPassword] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    const refresh = () => actions.methods().then(value => { if (active) setData(value); }).catch(err => { if (active) setError(err.message); });
    refresh();
    window.addEventListener('focus', refresh);
    const channel = typeof BroadcastChannel === 'function' && new BroadcastChannel('wraiter-signin-methods');
    if (channel) channel.onmessage = refresh;
    return () => { active = false; window.removeEventListener('focus', refresh); channel?.close?.(); };
  }, [open, actions]);
  useEffect(() => () => actions.cancel?.(), [actions]);
  async function run(action) {
    setError(''); setBusy(true);
    try { await action(); } catch (err) { setError(err.message); }
    finally { setPassword(''); await actions.methods().then(setData).catch(() => {}); setBusy(false); }
  }
  return <details className="cloud-vault-settings social-methods" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Sign-in methods</summary>
    {open && data && <>
      {!data.providers.length && !data.linked.length && <p>No sign-in providers are configured on this server.</p>}
      {!data.fresh && (data.providers.length > 0 || data.linked.length > 0) && <p>Confirm your sign-in to change your account’s sign-in methods.</p>}
      {!data.fresh && !data.passwordless && <label>Current account password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)}/><button type="button" className="secondary-button" disabled={busy || !password} onClick={() => run(() => actions.proof(password))}>Confirm password</button></label>}
      {[...new Set([...data.providers.map(p => p.id), ...data.linked])].map(id => {
        const linked = data.linked.includes(id), available = data.providers.some(p => p.id === id);
        return <div className="social-method" key={id}><span>{names[id]}</span>
          {linked && available && <button type="button" className="secondary-button" disabled={busy} onClick={() => run(() => actions.start(id, 'reauth'))}>Confirm with {names[id]}</button>}
          {linked ? <button type="button" className="secondary-button" disabled={busy || !data.fresh} onClick={() => run(() => actions.unlink(id))}>Disconnect {names[id]}</button>
            : <button type="button" className="secondary-button" disabled={busy || !data.fresh} onClick={() => run(() => actions.start(id, 'link'))}>Connect {names[id]}</button>}
        </div>;
      })}
      {busy && actions.cancel && <button type="button" className="text-button" onClick={() => actions.cancel()}>Cancel browser sign-in</button>}
    </>}
    {open && !data && !error && <p role="status">Loading sign-in methods…</p>}
    {error && <p className="connection-status error" role="alert">{error}</p>}
  </details>;
}
