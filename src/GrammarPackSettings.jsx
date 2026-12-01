import React, { useEffect, useState } from 'react';

const megabytes = bytes => Math.round(bytes / 1000000);

export default function GrammarPackSettings({ pack }) {
  const [state, setState] = useState(null);
  useEffect(() => pack.subscribe(setState), [pack]);
  const phase = state?.phase ?? 'checking';
  return <section id="setting-englishGrammarPack" className="grammar-pack-settings" aria-label="Enhanced English grammar" tabIndex={-1}>
    <h4>Enhanced English grammar</h4>
    <p className="small-muted">Download the desktop English grammar model to check sentence context on this device. Your text stays in the browser.</p>
    {phase === 'checking' && <p role="status">Checking browser storage…</p>}
    {phase === 'unavailable' && <p role="status">This browser does not allow local storage for the grammar model.</p>}
    {phase === 'installed' && <p role="status">Installed on this browser · {megabytes(state.total)} MB</p>}
    {phase === 'partial' && <p role="status">{megabytes(state.bytes)} of {megabytes(state.total)} MB saved</p>}
    {phase === 'downloading' && <div className="grammar-pack-progress"><progress value={state.bytes} max={state.total} aria-label="English grammar download"/><span>{megabytes(state.bytes)} / {megabytes(state.total)} MB</span></div>}
    {state?.error && <p role="alert" className="settings-error">{state.error}</p>}
    <div className="local-buttons">
      {phase === 'available' && <button className="secondary-button" type="button" onClick={pack.install}>Download English grammar ({megabytes(state.total)} MB)</button>}
      {phase === 'partial' && <button className="secondary-button" type="button" onClick={pack.install}>Resume download</button>}
      {phase === 'downloading' && <button className="secondary-button" type="button" onClick={pack.cancel}>Cancel download</button>}
      {(phase === 'installed' || phase === 'partial') && <button className="secondary-button" type="button" onClick={pack.remove}>Remove English grammar</button>}
      {phase === 'removing' && <p role="status">Removing download…</p>}
    </div>
  </section>;
}
