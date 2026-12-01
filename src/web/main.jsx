import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Plus, Upload, Download, Trash2, Cloud, Search, Mail, Check, LoaderCircle, Settings2, X, ShieldCheck, FileText, RefreshCw } from 'lucide-react';
import { request, setRequestUser, setRequestSession, download, filename, formatBytes } from './api.js';
import { discardRecovery } from './recovery.js';
import { newProject } from '../document.js';
import { sealDocument, createAccountVault, unlockAccountVault, unlockVault, bindVaultToAccount } from '../cloud-vault.js';
import { rememberSessionKey, recalledSessionKey, forgetSessionKey, forgetAllSessionKeys } from './session-key.js';
import AccountPopover from './AccountPopover.jsx';
import VaultGate, { SessionUnlock } from './VaultGate.jsx';
import SuggestionDialog from '../SuggestionDialog.jsx';
import SuggestionModal from './SuggestionModal.jsx';
import SuggestionAdmin from './SuggestionAdmin.jsx';
import { startSuggestionDiagnostics, recordEditorCrash, browserAttachments } from './suggestion-diagnostics.js';
import { readCloudDocument, readLibrary } from './vault-client.js';
import appIcon from '../../assets/icon.svg';
import '../styles.css';
import './web.css';

let SharedApp;
class EditorBoundary extends React.Component {
  state = { error: null };
  componentDidCatch(error) { recordEditorCrash(error); }
  static getDerivedStateFromError(error) { return { error }; }
  render() { return this.state.error ? <div className="web-empty"><h2>The writing view needs to reload</h2><p>Your cloud documents and browser recovery copies are preserved.</p><button className="primary-button" onClick={() => location.reload()}>Reload writing view</button></div> : this.props.children; }
}
function Brand({ small = false }) { return <div className={`web-brand${small ? ' compact' : ''}`}><img className="web-brand-mark" src={appIcon} alt=""/><span>WRAITER<small>Cloud writing workspace</small></span></div>; }
function Auth({ onSignedIn, sessionMessage, initialEmail = '' }) {
  const params = new URLSearchParams(location.search), fragment = new URLSearchParams(location.hash.slice(1)), initial = /\/verify\/?$/.test(location.pathname) || params.get('verify') ? 'verify' : /\/reset\/?$/.test(location.pathname) || params.get('reset') ? 'reset' : 'login';
  const [mode, setMode] = useState(initial), [email, setEmail] = useState(initialEmail), [password, setPassword] = useState(''), [repeat, setRepeat] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const trustedReset = useRef(null);
  const changeMode = next => { setMode(next); setError(''); setNotice(''); setPassword(''); setRepeat(''); };
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (['register', 'reset'].includes(mode)) {
        if (password.length < 10 || !/[\p{L}]/u.test(password) || !/\d/.test(password)) throw new Error('Use at least 10 characters, including a letter and a number. Capitals and symbols are optional.');
        if (password !== repeat) throw new Error('The passwords do not match.');
      }
      if (mode === 'verify') {
        const confirmed = await request('/api/auth/verify', { method: 'POST', body: { token: fragment.get('token') || params.get('token') || params.get('verify') } });
        history.replaceState({}, '', '/'); setEmail(confirmed.user?.email || ''); changeMode('login'); setNotice('Email confirmed. Sign in to open your documents.'); return;
      }
      if (mode === 'reset') {
        let candidate;
        try { const current = await request('/api/auth/me', { expectedUser: null, expectedSession: null }), state = await request('/api/vault', { expectedUser: current.user.id, expectedSession: current.sessionCacheTag }), key = await recalledSessionKey(current, state); if (key) candidate = { userId: current.user.id, key, vault: state.vault, revision: state.revision }; } catch {}
        const reset = await request('/api/auth/reset', { method: 'POST', expectedUser: null, expectedSession: null, body: { token: fragment.get('token') || params.get('token') || params.get('reset'), password } });
        trustedReset.current = candidate?.userId === reset.userId ? candidate : null;
        await forgetAllSessionKeys().catch(() => {}); history.replaceState({}, '', '/'); changeMode('login'); setNotice('Your password was reset. Sign in with your new password.'); return;
      }
      const result = await request(`/api/auth/${mode}`, { method: 'POST', body: { email: email.trim(), ...(mode === 'forgot' ? {} : { password }) } });
      if (mode === 'login') { const secret = password; setPassword(''); const candidate = trustedReset.current; trustedReset.current = null; await onSignedIn(secret, candidate, result); return; }
      setPassword(''); setRepeat(''); setNotice(result.message || (mode === 'register' ? 'Check your inbox for the confirmation link.' : 'If an account exists, a password-reset link is on its way.'));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const headings = { login: ['Sign in', 'Access your WRAITER cloud documents.'], register: ['Create account', 'Register an account with 1 GB of document storage.'], forgot: ['Reset account password', 'We’ll email you a link to reset your account password.'], resend: ['Resend email confirmation', 'Request a new email confirmation link.'], reset: ['Set account password', 'Choose a new password for your account.'], verify: ['Confirm email address', 'Confirm your email to activate your account.'] };
  return <main className="web-auth"><section className="web-auth-story"><Brand/><div className="web-auth-copy"><h1>WRAITER Cloud</h1><p>Edit documents in your browser and synchronize them with WRAITER desktop.</p><p>Documents and titles are encrypted on your device before upload. Signing in also opens your documents.</p><p>AI is optional. Connect directly to a supported cloud provider using your own API key.</p></div><div className="web-auth-benefits"><span><Cloud size={16}/>1 GB of private storage</span><span><BookOpen size={16}/>Desktop & mobile</span><span><ShieldCheck size={16}/>Email-confirmed accounts</span></div></section><section className="web-auth-form"><div className="web-mobile-brand"><Brand small/></div><form onSubmit={submit}><span className="web-eyebrow">WRAITER CLOUD · BETA</span><h2>{headings[mode][0]}</h2>{sessionMessage && <div className="web-message error" role="alert">{sessionMessage}</div>}<p>{headings[mode][1]}</p>{!['verify', 'reset'].includes(mode) && <label>Email address<input name="email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com"/></label>}{['login', 'register', 'reset'].includes(mode) && <label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? 1 : 10} value={password} onChange={event => setPassword(event.target.value)}/>{mode !== 'login' && <small>10+ characters, with letters and numbers. Capitals and symbols are optional.</small>}</label>}{['register', 'reset'].includes(mode) && <label>Confirm password<input name="password-confirmation" type="password" autoComplete="new-password" required minLength={10} value={repeat} onChange={event => setRepeat(event.target.value)}/></label>}{error && <div className="web-message error" role="alert">{error}</div>}{notice && <div className="web-message success" role="status"><Mail size={18}/><span>{notice}</span></div>}<button className="web-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18}/> : mode === 'verify' ? <Check size={18}/> : null}{({ login: 'Sign in', register: 'Create account', forgot: 'Send reset link', resend: 'Resend confirmation', reset: 'Reset password', verify: 'Confirm my email' })[mode]}</button>{mode === 'login' ? <><button className="web-text-button" type="button" onClick={() => changeMode('forgot')}>Forgot your password?</button><button className="web-text-button" type="button" onClick={() => changeMode('resend')}>Resend confirmation email</button><div className="web-auth-switch">New to WRAITER? <button type="button" onClick={() => changeMode('register')}>Create an account</button></div></> : <button className="web-text-button" type="button" onClick={() => changeMode('login')}>Back to sign in</button>}<div className="web-auth-note">Your password is stored as a salted hash. AI is optional and uses your own cloud provider API key.</div><a className="web-privacy-link" href="/privacy.html" target="_blank" rel="noreferrer">Privacy & data</a></form></section></main>;
}
function Root() {
  const [suggesting,setSuggesting] = useState(false), [suggested,setSuggested] = useState(false);
  const adminPage = /^\/admin\/?$/.test(location.pathname);
  const [account, setAccount] = useState(null), [checking, setChecking] = useState(true), [listing, setListing] = useState(null), [recoveries, setRecoveries] = useState([]), [query, setQuery] = useState(''), [editor, setEditor] = useState(false), [editorKey, setEditorKey] = useState(0), [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [accountOpen, setAccountOpen] = useState(false);
  const apiRef = useRef(null), currentAccount = useRef(null), vaultKey = useRef(null), exportController = useRef(null), sessionEpoch = useRef(0), loginPassword = useRef('');
  const accountTrigger = useRef(null);
  const closeAccount = useCallback(() => setAccountOpen(false), []);
  const linkedDocument = useRef(new URLSearchParams(location.search).get('document'));
  const [unlocked, setUnlocked] = useState(false), [exportProgress, setExportProgress] = useState(''), [sessionMessage, setSessionMessage] = useState(''), [gate, setGate] = useState(null);
  useEffect(() => { setSuggesting(false); setSuggested(false); if (account?.user.id) return startSuggestionDiagnostics(); }, [account?.user.id]);
  useEffect(() => { if (suggested) { const timeout = setTimeout(() => setSuggested(false),4000); return () => clearTimeout(timeout); } }, [suggested]);
  function clearSession(message = '') {
    const prior = currentAccount.current;
    sessionEpoch.current++;
    if (prior) void forgetSessionKey(prior.user.id, prior.sessionCacheTag).catch(() => {});
    else void forgetAllSessionKeys().catch(() => {});
    exportController.current?.abort();
    exportController.current = null;
    apiRef.current?.dispose();
    apiRef.current = null;
    currentAccount.current = null;
    vaultKey.current = null;
    loginPassword.current = '';
    if (prior) linkedDocument.current = null;
    window.wraiter = undefined;
    setRequestUser(null);
    setRequestSession(null);
    setGate(null);
    setEditor(false);
    setUnlocked(false);
    setAccount(null);
    setListing(null);
    setRecoveries([]);
    setQuery('');
    setAccountOpen(false);
    setExportProgress('');
    setNotice('');
    setBusy('');
    setError('');
    setSessionMessage(message);
  }
  useEffect(() => { const changed = event => clearSession(event.detail || 'Your account changed in another tab. Sign in again.'); window.addEventListener('wraiter-account-changed', changed); window.addEventListener('wraiter-session-expired', changed); return () => { window.removeEventListener('wraiter-account-changed', changed); window.removeEventListener('wraiter-session-expired', changed); }; }, []);
  function showLibrary({ listing, recoveries }) {
    setListing(listing);
    setRecoveries(recoveries);
  }
  async function refresh(options) {
    const data = currentAccount.current, key = vaultKey.current, epoch = sessionEpoch.current;
    if (!data || !key) throw new Error('Unlock your documents to access your library.');
    const library = await readLibrary(data.user.id, key, data.sessionCacheTag, options);
    if (epoch !== sessionEpoch.current || currentAccount.current?.user.id !== data.user.id || vaultKey.current !== key) return;
    showLibrary(library);
    return library;
  }
  async function retryEncryption() {
    const result = await refresh({ migrate: true });
    if (result) setNotice(result.failures.length ? `${result.failures.length} document(s) could not be encrypted. ${result.failures[0].message}` : 'Document encryption completed.');
  }
  async function openLibrary() {
    const epoch = sessionEpoch.current, api = apiRef.current;
    setBusy('library'); setError('');
    try { await api?.flush(); if (epoch !== sessionEpoch.current) return; setEditor(false); await refresh(); }
    catch (err) { if (epoch === sessionEpoch.current) { setEditor(false); setError(err.message); await refresh().catch(() => {}); } }
    finally { if (epoch === sessionEpoch.current) setBusy(''); }
  }
  async function loginWithPassword(password, candidate, authenticated) { const epoch = sessionEpoch.current; try { await signedIn(password, candidate, authenticated); } catch (err) { if (epoch === sessionEpoch.current) { loginPassword.current = ''; setError(err.message); setGate({ kind: 'signin' }); } } }
  async function openAccountDocuments(data, state, key, epoch) {
    if (epoch !== sessionEpoch.current || currentAccount.current?.user.id !== data.user.id) return;
    currentAccount.current = data; setAccount(data); setRequestUser(data.user.id); setRequestSession(data.sessionCacheTag);
    try { await rememberSessionKey(data, state, key); } catch { if (epoch === sessionEpoch.current) setNotice('This browser could not remember document access. Sign in again after reloading.'); }
    if (epoch !== sessionEpoch.current || currentAccount.current?.user.id !== data.user.id) return;
    await unlockDocuments(key);
    if (epoch !== sessionEpoch.current) return;
    loginPassword.current = '';
    setGate(null);
    const id = linkedDocument.current;
    linkedDocument.current = null;
    if (id) {
      try { await launch(id); }
      catch (err) {
        if (epoch !== sessionEpoch.current) return;
        history.replaceState({}, '', '/');
        setError(err.status === 404 ? 'This document is unavailable in your account.' : err.message);
      }
    }
  }
  async function signedIn(password, trustedCandidate, authenticated) {
    const epoch = sessionEpoch.current, data = await request('/api/auth/me', { expectedUser: authenticated?.user?.id || null, expectedSession: authenticated?.sessionCacheTag || null }); if (epoch !== sessionEpoch.current) return;
    if (currentAccount.current?.user.id && currentAccount.current.user.id !== data.user.id) { await forgetSessionKey(currentAccount.current.user.id).catch(() => {}); if (epoch !== sessionEpoch.current) return; }
    setRequestUser(data.user.id); setRequestSession(data.sessionCacheTag); setSessionMessage(''); document.documentElement.dataset.theme = ['paper', 'dark', 'contrast'].includes(data.settings?.theme) ? data.settings.theme : 'paper'; setAccount(data); currentAccount.current = data; setGate(null);
    if (new URLSearchParams(location.search).get('next') === 'admin') { location.replace('/admin'); return; }
    if (adminPage) return;
    const state = await request('/api/vault', { expectedUser: data.user.id, expectedSession: data.sessionCacheTag }); if (epoch !== sessionEpoch.current) return;
    const cached = await recalledSessionKey(data, state).catch(() => null); if (epoch !== sessionEpoch.current) return;
    if (cached) { await openAccountDocuments(data, state, cached, epoch); return; }
    if (!password) { setGate({ kind: state.vault?.version === 2 ? 'unlock' : 'signin', userId: data.user.id, epoch }); return; }
    loginPassword.current = password;
    let key, next = state;
    if (trustedCandidate?.userId === data.user.id && trustedCandidate.revision === state.revision && JSON.stringify(trustedCandidate.vault) === JSON.stringify(state.vault)) {
      const vault = await bindVaultToAccount(data.user.id, state.vault, trustedCandidate.key, password); if (epoch !== sessionEpoch.current) return;
      next = await request('/api/vault', { method: 'PUT', expectedUser: data.user.id, expectedSession: data.sessionCacheTag, body: { vault, baseRevision: state.revision } }); key = trustedCandidate.key;
    } else if (!state.vault) {
      const created = await createAccountVault(data.user.id, password); if (epoch !== sessionEpoch.current) return;
      next = await request('/api/vault', { method: 'PUT', expectedUser: data.user.id, expectedSession: data.sessionCacheTag, body: { vault: created.vault, baseRevision: state.revision } }); key = created.key;
    } else {
      try {
        key = state.vault.version === 1 ? await unlockVault(data.user.id, state.vault, password) : await unlockAccountVault(data.user.id, state.vault, password);
        if (state.vault.version === 1) { const vault = await bindVaultToAccount(data.user.id, state.vault, key, password); if (epoch !== sessionEpoch.current) return; next = await request('/api/vault', { method: 'PUT', expectedUser: data.user.id, expectedSession: data.sessionCacheTag, body: { vault, baseRevision: state.revision } }); }
      } catch (err) {
        if (epoch === sessionEpoch.current && err.code !== 'ACCOUNT_CHANGED') setGate({ kind: 'recover', state, userId: data.user.id, epoch }); return;
      }
    }
    await openAccountDocuments(data, next, key, epoch);
  }
  async function unlockSession(password) {
    const pending = gate, account = currentAccount.current;
    if (pending?.kind !== 'unlock' || account?.user.id !== pending.userId || pending.epoch !== sessionEpoch.current) return;
    const expected = { expectedUser: account.user.id, expectedSession: account.sessionCacheTag };
    const data = await request('/api/auth/me', expected);
    const state = await request('/api/vault', expected);
    if (sessionEpoch.current !== pending.epoch) return;
    if (state.vault?.version !== 2) { setGate({ ...pending, kind: 'signin' }); return; }
    const key = await unlockAccountVault(account.user.id, state.vault, password);
    await openAccountDocuments(data, state, key, pending.epoch);
  }
  async function recoveredDocuments(key, state, refreshed) {
    const pending = gate, data = refreshed || currentAccount.current;
    if (!pending || pending.epoch !== sessionEpoch.current || data?.user.id !== pending.userId || currentAccount.current?.user.id !== pending.userId) return;
    await openAccountDocuments(data, state, key, pending.epoch);
  }
  async function changedPassword(data, key) {
    if (currentAccount.current?.user.id !== data.user?.id || vaultKey.current !== key) return;
    const epoch = sessionEpoch.current; currentAccount.current = data; setAccount(data); setRequestSession(data.sessionCacheTag); apiRef.current?.setSessionTag(data.sessionCacheTag); try { await rememberSessionKey(data, data.vaultState, key); } catch { if (epoch === sessionEpoch.current) setNotice('Password changed. This browser could not remember document access; sign in again after reloading.'); }
  }
  async function unlockDocuments(key, onProgress) {
    const data = currentAccount.current, epoch = sessionEpoch.current;
    if (!data) return;
    const [library, { createBrowserAdapter }] = await Promise.all([
      readLibrary(data.user.id, key, data.sessionCacheTag, { migrate: true, onProgress }),
      import('./adapter.js')
    ]);
    if (epoch !== sessionEpoch.current || currentAccount.current?.user.id !== data.user.id) return;
    vaultKey.current = key;
    if (library.failures.length) setNotice(`${library.failures.length} earlier document(s) could not be encrypted. Those copies remain read-only and unencrypted on the server. Download or delete them, then retry encryption. ${library.failures[0].message}`);
    const api = createBrowserAdapter({ user: data.user, vaultKey: key, sessionTag: data.sessionCacheTag, settings: data.settings || {}, onLibrary: openLibrary, onChanged: () => {}, onError: setError });
    apiRef.current = api; window.wraiter = api; document.body.dataset.platform = 'web';
    showLibrary(library);
    setUnlocked(true);
  }
  useEffect(() => { if (/\/(verify|reset)\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('verify') || new URLSearchParams(location.search).has('reset')) { setChecking(false); return; } signedIn().catch(err => { if (err.status !== 401) { setError(err.message); setGate({ kind: 'signin' }); } }).finally(() => setChecking(false)); }, []);
  async function run(name, action) { const epoch = sessionEpoch.current; setBusy(name); setError(''); setNotice(''); try { await action(); } catch (err) { if (epoch === sessionEpoch.current) setError(err.message); } finally { if (epoch === sessionEpoch.current) setBusy(''); } }
  async function launch(id) {
    const api = apiRef.current, epoch = sessionEpoch.current;
    if (!SharedApp) SharedApp = (await import('./CloudEditor.jsx')).default;
    if (epoch !== sessionEpoch.current || apiRef.current !== api) return; if (id) await api.initialize(id); if (epoch !== sessionEpoch.current || apiRef.current !== api) return;
    setEditorKey(key => key + 1); setEditor(true); history.replaceState({}, '', '/');
  }
  async function create() { const project = newProject(), api = apiRef.current, epoch = sessionEpoch.current; await api.newProject(project); if (epoch === sessionEpoch.current && apiRef.current === api) await launch(); }
  async function importFile() {
    const api = apiRef.current, epoch = sessionEpoch.current;
    const result = await api.open(); if (!result || epoch !== sessionEpoch.current || apiRef.current !== api) return;
    if (result.import) { const [{ importDocument }, { extensions }] = await Promise.all([import('../io.js'), import('../Editor.jsx')]); const imported = await importDocument(result, extensions); if (epoch !== sessionEpoch.current || apiRef.current !== api) return; await api.bindNative(imported.project, { openToken: result.openToken }); if (epoch !== sessionEpoch.current || apiRef.current !== api) return; if (imported.warning) setNotice(imported.warning); }
    if (epoch === sessionEpoch.current && apiRef.current === api) await launch();
  }
  async function remove(item) { if (!confirm(`Delete “${item.title}” from your cloud library? This removes its stored document and checkpoints.`)) return; await request(`/api/documents/${item.id}`, { method: 'DELETE', expectedUser: account.user.id, expectedSession: account.sessionCacheTag, body: { baseRevision: item.revision } }); await refresh(); }
  async function rename(item) { const userId = account.user.id, sessionTag = account.sessionCacheTag, key = vaultKey.current; const title = prompt('Document title', item.title); if (!title?.trim() || title === item.title) return; const detail = await readCloudDocument(userId, key, item.id, sessionTag), { createHistory, recordProjectChange } = await import('../history.js'); const project = { ...detail.project, title: title.trim(), updatedAt: new Date().toISOString() }, before = createHistory(detail.project, { events: detail.journal || [] }), journal = recordProjectChange(before, detail.project, project, { label: 'Rename document' }); project.historySequence = journal.sequence; const sealed = await sealDocument(key, userId, item.id, { project, journal: journal.events }); await request(`/api/documents/${item.id}`, { method: 'PUT', expectedUser: userId, expectedSession: sessionTag, body: { sealed, baseRevision: detail.revision } }); await refresh(); }
  async function saveCopy(item) {
    const userId = account.user.id, sessionTag = account.sessionCacheTag, key = vaultKey.current;
    const epoch = sessionEpoch.current;
    if (item.legacy || item.unreadable) {
      const stored = await request(`/api/documents/${item.id}`, { expectedUser: userId, expectedSession: sessionTag });
      if (epoch !== sessionEpoch.current) return;
      const hasProject = item.legacy && stored.project?.format === 'wraiter' && Array.isArray(stored.journal);
      const name = hasProject ? `${filename(item.title)} - earlier copy.wraiter`
        : `${filename(item.id)} - ${item.legacy ? 'earlier stored record' : 'encrypted document'}.json`;
      download(JSON.stringify(hasProject ? stored.project : stored, null, 2), name);
      return;
    }
    const detail = await readCloudDocument(userId, key, item.id, sessionTag);
    if (epoch === sessionEpoch.current) download(JSON.stringify(detail.project, null, 2), `${filename(detail.project.title)}.wraiter`);
  }
  async function downloadLibrary() {
    const userId = account.user.id, sessionTag = account.sessionCacheTag, key = vaultKey.current, documents = listing.documents, api = apiRef.current;
    setBusy('download-library'); setError(''); setExportProgress('Preparing download…');
    const controller = new AbortController();
    exportController.current = controller;
    const current = () => exportController.current === controller;
    let flushed = false;
    try {
      const { exportLibrary } = await import('./library-export.js');
      controller.signal.throwIfAborted();
      await exportLibrary({
        documents, userId, key, signal: controller.signal,
        onProgress: ({ completed, total }) => { if (current()) setExportProgress(`Preparing ${completed} of ${total}`); },
        loadDocument: async id => {
          if (!flushed) { await api?.flush(); flushed = true; }
          return request(`/api/documents/${encodeURIComponent(id)}`, { signal: controller.signal, expectedUser: userId, expectedSession: sessionTag });
        }
      });
      if (current()) setNotice('Library download prepared.');
    } catch (err) {
      if (!current()) return;
      if (err.name === 'AbortError') setNotice('Library download cancelled.');
      else setError(err.message);
    } finally {
      if (current()) {
        exportController.current = null;
        setExportProgress('');
        setBusy('');
      }
    }
  }
  async function removeAccount(password) {
    const epoch = sessionEpoch.current, api = apiRef.current;
    const expected = { expectedUser: account.user.id, expectedSession: account.sessionCacheTag };
    await api?.flush();
    await request('/api/account', { method: 'DELETE', ...expected, body: { password } });
    await endAccountSession(expected.expectedUser, epoch);
  }
  async function endAccountSession(userId, epoch) {
    if (epoch !== sessionEpoch.current) return;
    await forgetSessionKey(userId).catch(() => {});
    if (epoch !== sessionEpoch.current) return;
    clearSession();
    location.assign('/');
  }
  async function logout() {
    const epoch = sessionEpoch.current, api = apiRef.current;
    const expected = { expectedUser: account?.user.id, expectedSession: account?.sessionCacheTag };
    try { await api?.flush(); }
    catch (err) {
      if (epoch !== sessionEpoch.current || !confirm(`${err.message}\n\nYour recovery draft stays in this browser. Sign out anyway?`)) return;
    }
    await request('/api/auth/logout', { method: 'POST', ...expected, body: {} });
    await endAccountSession(expected.expectedUser, epoch);
  }
  if (checking) return <div className="web-loading"><Brand/><LoaderCircle className="spin"/><p>Loading account…</p></div>;
  if (!account) return <Auth onSignedIn={loginWithPassword} sessionMessage={sessionMessage}/>;
  if (adminPage) return <SuggestionAdmin onSignOut={logout}/>;
  if (!unlocked && gate?.kind === 'unlock') return <SessionUnlock user={account.user} onUnlock={unlockSession} onSignIn={() => setGate({ ...gate, kind: 'signin' })} onSignOut={logout}/>;
  if (!unlocked && gate?.kind === 'signin') return <Auth onSignedIn={loginWithPassword} initialEmail={account.user.email} sessionMessage={error || 'Sign in to open your documents on this browser.'}/>;
  if (!unlocked && gate?.kind === 'recover') return <VaultGate user={account.user} vaultState={gate.state} sessionTag={account.sessionCacheTag} kind={gate.kind} accountPassword={loginPassword.current} onRecovered={recoveredDocuments} onSignOut={logout}/>;
  if (!unlocked) return <div className="web-loading"><Brand/><LoaderCircle className="spin"/><p>Opening documents…</p></div>;
  const docs = (listing?.documents || []).filter(item => item.title.toLocaleLowerCase().includes(query.toLocaleLowerCase())), used = listing?.usedBytes || 0, quota = listing?.quotaBytes || 1e9;
  return <div className={`web-root${editor ? ' editing' : ''}`}><header className="web-cloud-header"><button className="web-brand-button" onClick={() => run('library', openLibrary)}><Brand small/></button><span className="web-beta-label">BETA</span><div className="web-header-actions"><button className="primary-button suggest-button" onClick={() => setSuggesting(true)}>Suggest</button>{editor && <button onClick={() => run('library', openLibrary)} disabled={Boolean(busy)}><BookOpen size={16}/><span>Library</span></button>}<button ref={accountTrigger} onClick={() => setAccountOpen(value => !value)} aria-label={`Account options for ${account.user.email}`} aria-expanded={accountOpen} aria-controls={accountOpen ? "web-account-panel" : undefined}><span className="web-avatar">{account.user.email.slice(0, 1).toUpperCase()}</span><span className="web-account-email">{account.user.email}</span></button></div></header>
    {suggesting && <SuggestionDialog Modal={SuggestionModal} submit={input => request('/api/suggestions', { method:'POST', body:{ ...input, attachments:input.includeDiagnostics ? browserAttachments() : [] } })} onClose={() => setSuggesting(false)} onSent={() => { setSuggesting(false); setSuggested(true); }}/>}
    {suggested && <div className="web-suggestion-status" role="status">Suggestion submitted.</div>}
    {accountOpen && <AccountPopover key={account.user.id} account={account} used={used} quota={quota} documentKey={vaultKey.current}
      busy={Boolean(busy)} trigger={accountTrigger} onClose={closeAccount} onPasswordChange={changedPassword}
      onLogout={() => { closeAccount(); run('logout', logout); }} onDelete={password => run('delete-account', () => removeAccount(password))}/>}
    {error && <div className="web-global-error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={18}/></button></div>}{editor ? <div className="web-editor-shell"><EditorBoundary key={editorKey}><SharedApp/></EditorBoundary></div> : <main className="web-library"><div className="web-library-heading"><div><h1>Document library</h1><p>Documents are decrypted on this device.</p></div><button className="web-submit" disabled={Boolean(busy)} onClick={() => run('create', create)}><Plus size={18}/>New document</button></div>{notice && <div className="web-message success" role="status">{notice}</div>}<div className="web-library-tools"><label className="web-search"><Search size={18}/><input type="search" aria-label="Search your documents" placeholder="Find a document…" value={query} onChange={event => setQuery(event.target.value)}/></label><button onClick={() => run('refresh', refresh)} disabled={Boolean(busy)} title="Refresh library"><RefreshCw size={17}/></button><button className="web-outline-button" onClick={() => run('import', importFile)} disabled={Boolean(busy)}><Upload size={16}/>Import document</button><button className="web-outline-button" onClick={downloadLibrary} disabled={Boolean(busy) || !listing?.documents?.length}><Download size={16}/>Download library</button></div><p className="web-export-note">Downloads decrypted documents for WRAITER desktop.</p>{exportProgress && <div className="web-export-progress" role="status"><span>{exportProgress}</span><button className="secondary-button" onClick={() => exportController.current?.abort()}>Cancel</button></div>}<div className="web-library-content"><section className="web-documents"><div className="web-section-heading"><h2>Documents <span>{listing?.documents?.length || 0}</span></h2><span>LAST EDITED</span></div>{busy && <div className="web-working" role="status"><LoaderCircle className="spin" size={17}/>Working…</div>}{docs.length ? <div className="web-doc-grid">{docs.map(item => <article className="web-doc-card" key={item.id}><button className="web-doc-open" onClick={() => run(item.id, () => launch(item.id))} disabled={Boolean(busy) || item.unreadable || item.legacy}><div className="web-document-icon"><FileText size={27}/></div><h3>{item.title}</h3><p>{item.legacy && <span className="web-unreadable">Earlier unencrypted copy. Download or delete it, or retry encryption.<br/></span>}{item.unreadable && <span className="web-unreadable">Download the encrypted record or delete it. Other documents are unaffected.<br/></span>}{new Date(item.updatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })} · {formatBytes(item.bytes || 0)}</p><span className="web-doc-continue">Continue writing <span>→</span></span></button><div className="web-doc-actions"><button onClick={() => run('rename', () => rename(item))} disabled={Boolean(busy) || item.unreadable || item.legacy}>Rename</button><button onClick={() => run('download', () => saveCopy(item))} title={item.unreadable ? "Download encrypted record" : "Download WRAITER document"} aria-label={item.unreadable ? `Download encrypted ${item.id}` : `Download ${item.title}`} disabled={Boolean(busy)}><Download size={15}/></button><button onClick={() => run('delete', () => remove(item))} title="Delete document" aria-label={`Delete ${item.title}`} disabled={Boolean(busy)}><Trash2 size={15}/></button></div></article>)}</div> : <div className="web-empty"><BookOpen size={40}/><h3>{query ? 'No documents match your search.' : 'No documents'}</h3><p>{query ? 'Try another title.' : 'Create or import a document.'}</p>{!query && <button className="web-outline-button" onClick={() => run('create', create)} disabled={Boolean(busy)}><Plus size={17}/>New document</button>}</div>}{listing?.documents?.some(item => item.legacy) && <section className="web-recovery"><h3>Earlier unencrypted documents</h3><p>These documents remain read-only until encryption succeeds. Download or remove documents if your storage is full. Other documents remain available.</p><button disabled={Boolean(busy)} onClick={() => run('migrate', retryEncryption)}>Retry encryption</button></section>}{recoveries.length > 0 && <section className="web-recovery"><h3>Browser recovery drafts</h3><p>These drafts have edits that were not confirmed by the cloud. Download a copy before reopening or replacing a cloud document.</p>{recoveries.map(record => <div key={JSON.stringify(record.key)}><span>{record.project.title}{record.unreadable && <small>Its stored record is preserved. Download it before discarding.</small>}<small>{new Date(record.savedAt).toLocaleString()}</small></span><button onClick={() => download(JSON.stringify(record.unreadable ? record.raw : record.project, null, 2), record.unreadable ? `${filename(record.project.id)} - stored recovery.json` : `${filename(record.project.title)} - recovery.wraiter`)}><Download size={15}/>Download recovery</button><button onClick={() => { if (confirm('Discard this browser recovery copy? Download it first if you need its edits.')) run('discard', async () => { const removed = await discardRecovery(account.user.id, record); const library = await refresh(); if (library && !removed) setNotice('The recovery draft changed in another window. Review the current copy before discarding it.'); }); }}>Discard</button></div>)}</section>}</section><aside className="web-library-aside"><div className="web-storage-card"><Cloud size={22}/><h3>Cloud storage</h3><p>Encrypted documents, titles and editing history count toward your storage limit.</p><div className="web-quota-track"><span style={{ width: `${Math.min(100, used / quota * 100)}%` }}/></div><div className="web-quota-label"><strong>{formatBytes(used)}</strong><span>of 1 GB</span></div><small>Includes documents, conversations, references and saved checkpoints.</small></div><div className="web-ai-note"><Settings2 size={18}/><div><strong>AI connection</strong><p>Connect your own cloud provider in the editor’s Settings → Connections. Writing works without AI.</p></div></div></aside></div></main>}</div>;
}
createRoot(document.getElementById('root')).render(<Root/>);
