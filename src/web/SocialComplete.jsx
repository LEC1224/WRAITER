import React, { useEffect, useState } from 'react';
import { request } from './api.js';

export default function SocialComplete() {
  const [flow, setFlow] = useState(null), [email, setEmail] = useState(''), [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState('');
  async function finish(proof = '') {
    const result = await request('/api/social/finish', { method: 'POST', body: { code: proof } });
    if (result.desktop || result.intent === 'signin') { setDone(result.desktop ? 'Return to the desktop app' : 'Open WRAITER'); setFlow({ next: result.next, desktop: result.desktop }); location.replace(result.next); return; }
    if (typeof BroadcastChannel === 'function') { const channel = new BroadcastChannel('wraiter-signin-methods'); channel.postMessage('refresh'); channel.close(); }
    setDone(result.intent === 'storage' ? 'Storage provider connected' : result.intent === 'link' ? 'Sign-in method connected' : 'Sign-in confirmed'); window.close();
  }
  useEffect(() => {
    async function load() {
      if (new URLSearchParams(location.search).has('expired')) throw new Error('This sign-in has expired or was already used. Start again in WRAITER.');
      const data = await request('/api/social/continue');
      setFlow(data); setEmail(data.email);
      if (data.stage === 'ready') await finish();
      else if (data.stage !== 'email' && data.stage !== 'code') throw new Error(data.message || 'This sign-in has expired. Start again in WRAITER.');
    }
    load().catch(e => setError(e.message));
  }, []);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (flow.stage === 'code') await finish(code);
      else { const result = await request('/api/social/email', { method: 'POST', body: { email } }); setCode(''); setFlow({ ...flow, ...result }); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const form = !done && ['email', 'code'].includes(flow?.stage);
  return <main className="web-vault-screen"><section className="web-vault-card">
    <h1>{done || (form ? 'Confirm your email for WRAITER' : 'WRAITER sign-in')}</h1>
    {form && <form className="social-confirm" onSubmit={submit}>
      {flow.stage === 'email' ? <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)}/></label>
        : <><p>Enter the eight-digit code sent to {flow.email}.</p><label>Confirmation code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" required value={code} onChange={e => setCode(e.target.value)}/></label></>}
      <button className="primary-button" disabled={busy}>{flow.stage === 'email' ? 'Email me a code' : 'Confirm and continue'}</button>
      {flow.stage === 'code' && <button className="text-button" type="button" disabled={busy} onClick={() => { setFlow({ ...flow, stage: 'email' }); setError(''); }}>Change email or request a new code</button>}
    </form>}
    {error && <p role="alert" className="web-message error">{error}</p>}
    {!form && !error && !done && <p role="status">Completing sign-in…</p>}
    {done && !flow?.next && <p>You can close this tab and return to WRAITER.</p>}
    {(error || done && flow?.next) && <a href={flow?.cancel || flow?.next || '/'}>{flow?.desktop || flow?.cancel ? 'Return to desktop WRAITER' : 'Return to WRAITER'}</a>}
  </section></main>;
}
