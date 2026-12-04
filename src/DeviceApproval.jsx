import React, { useEffect, useRef, useState } from 'react';

const prefix = 'WRAITER-DEVICE-1:';

function ApprovalQR({ code }) {
  const canvas = useRef(null), [available, setAvailable] = useState(true);
  useEffect(() => {
    let active = true;
    import('qrcode').then(async ({ default: QRCode }) => {
      if (active) await QRCode.toCanvas(canvas.current, prefix + code, { width: 184, margin: 4 });
    }).catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, [code]);
  return available && <canvas className="vault-qr" ref={canvas} aria-label="One-time device approval QR code" role="img"/>;
}

export function RequestApproval({ actions, remember, setRemember, onDone, onBack }) {
  const [ticket, setTicket] = useState(null), [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const preference = useRef(remember), complete = useRef(onDone);
  preference.current = remember; complete.current = onDone;
  useEffect(() => {
    let active = true, id, timer;
    setTicket(null); setError('');
    async function check() {
      if (!active) return;
      const result = await actions.checkPairing({ id, remember: preference.current });
      if (!active) return;
      if (result.approved) { setTicket(null); await complete.current?.(); return; }
      timer = setTimeout(() => check().catch(failed), 2000);
    }
    function failed(err) {
      if (!active) return;
      setError(err.message); setTicket(null);
      if (id) void actions.cancelPairing(id).catch(() => {});
    }
    async function start() {
      const request = await actions.startPairing();
      id = request.id;
      if (!active) { await actions.cancelPairing(id).catch(() => {}); return; }
      setTicket(request);
      await check();
    }
    start().catch(failed);
    return () => {
      active = false; clearTimeout(timer);
      if (id) void actions.cancelPairing(id).catch(() => {});
    };
  }, [actions, attempt]);
  return <section className="vault-controls" aria-label="Request device approval">
    <h3>Approve from another device</h3>
    {ticket && <>
      <p>On a device with this library open, go to <strong>Document access → Approve a device</strong>. Scan this QR code or enter the code below on your own unlocked device. Keep this screen open.</p>
      <ApprovalQR code={ticket.code}/>
      <label>One-time approval code<input className="vault-code" readOnly value={ticket.code} onFocus={event => event.target.select()} spellCheck={false}/></label>
      <label className="vault-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>Remember document access on this device</label>
      <p role="status">Waiting for approval. The code expires in five minutes.</p>
    </>}
    {!ticket && !error && <p role="status">Checking device approval…</p>}
    {error && <><p role="alert" className="vault-error">{error}</p><button className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Get a new code</button></>}
    <button className="secondary-button" onClick={onBack}>Cancel request</button>
  </section>;
}

async function readApprovalImage(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a QR image smaller than 20 MB or enter the code.');
  const bitmap = await createImageBitmap(file);
  try {
    const factor = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { default: jsQR } = await import('jsqr');
    const data = jsQR(pixels.data, pixels.width, pixels.height)?.data;
    if (!data?.startsWith(prefix) || !/^(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/.test(data.slice(prefix.length))) {
      throw new Error('Choose a photo of the WRAITER approval QR code or enter the code from the new device.');
    }
    return data.slice(prefix.length);
  } finally { bitmap.close(); }
}

export function ApproveDevice({ actions, onBack }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [approved, setApproved] = useState(false);
  async function scan(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true); setError(''); setCode('');
    try { setCode(await readApprovalImage(file)); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await actions.approveDevice(code); setCode(''); setApproved(true); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  if (approved) return <div className="vault-controls"><p role="status">Device approved. Return to the new device to open your library.</p><button onClick={onBack}>Done</button></div>;
  return <form className="vault-controls" onSubmit={submit}>
    <h3>Approve a device</h3>
    <p>Use the code displayed on the device you want to add. Approval gives that device access to this entire library.</p>
    <label>Scan or choose QR image<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={scan}/></label>
    <label>Approval code from new device<input className="vault-code" value={code} onChange={event => setCode(event.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} required maxLength={100}/></label>
    {error && <p role="alert" className="vault-error">{error}</p>}
    <button className="primary-button" disabled={busy || !code}>Approve device</button>
    <button className="secondary-button" type="button" disabled={busy} onClick={onBack}>Cancel</button>
  </form>;
}
