import React, { useEffect, useState } from 'react';
import { languageName } from './languages.js';
import { dictionaryExampleHints } from './local-grammar.js';
import { personalDictionary, subscribeDictionary, addPersonalWord, updatePersonalWord, removePersonalWord } from './offline-grammar-client.js';
import { loadGrammarExceptions, subscribeGrammarExceptions, addGrammarException, updateGrammarException, removeGrammarException } from './personal-grammar-exceptions.js';
import './personal-dictionary.css';

function describeException(entry) {
  const names = {
    'did-base': 'Past tense after “did”', 'repeated-auxiliary': 'Repeated helping verb',
    'function-word-repeat': 'Repeated function word', 'interrupted-infinitive': 'Extra “have” before an infinitive',
    'perfect-agreement/bare-singular': 'Singular subject with “have”', 'modal-of': '“Of” after a modal verb',
    'pronoun-agreement/plural': 'Plural pronoun agreement', 'pronoun-agreement/singular': 'Singular pronoun agreement',
    'pronoun-agreement/first': 'First-person singular agreement', 'context/repeated-word': 'Repeated word',
    'context/delete/have/past-verb/preposition': 'Extra helping verb before a preposition'
  };
  return Object.hasOwn(names, entry.scope?.id) ? names[entry.scope.id] : entry.scope?.example || entry.original.trim();
}

function editDescription(entry) {
  if (entry.replacement === null) return entry.reason;
  return entry.replacement ? entry.original.trim() + ' → ' + entry.replacement.trim() : 'Remove “' + entry.original.trim() + '”';
}

function EntryForm({ words, entry, defaultLanguage, pending, onSave, onCancel }) {
  const [example, setExample] = useState(words ? entry || '' : entry?.scope?.example || entry?.original.trim() || '');
  const [language, setLanguage] = useState(entry?.language || defaultLanguage);
  const [result, setResult] = useState(null);
  const [choice, setChoice] = useState(0);
  const saved = !words && entry?.scope?.kind === 'pattern' && entry.scope.example === example && entry.language === language;
  useEffect(() => {
    if (words || saved || !example.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const hints = await dictionaryExampleHints(example, language, controller.signal);
        if (!controller.signal.aborted) setResult({ example, language, hints });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ example, language, error: error.message });
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [words, saved, example, language]);

  const current = result?.example === example && result.language === language ? result : null;
  const hints = saved ? [entry] : current?.hints;
  const selected = hints?.[choice];
  function submit(event) {
    event.preventDefault();
    if (words && example.trim()) return onSave(example.trim());
    if (selected) return onSave({ ...selected, category: 'grammar', language });
  }
  return <form className="dictionary-form" onSubmit={submit}>
    <label>{words ? 'Word' : 'Example sentence'}
      <input autoFocus required maxLength={words ? 100 : 3500} className="field-input" value={example}
        onChange={event => { setChoice(0); setExample(event.target.value); }} />
    </label>
    {!words && <>
      <label>Language<select aria-label="Language" className="field-input" value={language}
        onChange={event => { setChoice(0); setLanguage(event.target.value); }}>
        <option value="en">English</option><option value="sv">Swedish</option>
      </select></label>
      {current?.error && <p role="alert">{current.error}</p>}
      {!!example.trim() && !hints && !current?.error && <p role="status">Checking…</p>}
      {hints?.length === 0 && <p role="status">No matching grammar patterns.</p>}
      {hints?.length === 1 && <p>{editDescription(hints[0])}</p>}
      {hints?.length > 1 && <label>Suggestion<select aria-label="Suggestion" className="field-input" value={choice}
        onChange={event => setChoice(Number(event.target.value))}>
        {hints.map((hint, index) => <option key={index} value={index}>{editDescription(hint)} · {hint.scope.example}</option>)}
      </select></label>}
    </>}
    <div className="dictionary-actions">
      <button type="submit" className="primary-button" disabled={pending || (words ? !example.trim() : !selected)}>Save entry</button>
      <button type="button" className="secondary-button" disabled={pending} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

export default function PersonalDictionary({ Modal, onClose, language = 'en' }) {
  const [section, setSection] = useState('Words');
  const words = section === 'Words';
  const [entries, setEntries] = useState(null);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let revision = 0;
    function refresh() {
      const current = ++revision;
      const read = words ? personalDictionary() : loadGrammarExceptions();
      read.then(result => {
        if (current !== revision) return;
        setEntries([...result].sort((a, b) => words ? a.localeCompare(b) :
          a.original.localeCompare(b.original) || a.language.localeCompare(b.language)));
      }).catch(() => {
        if (current === revision) setError('Could not load the personal dictionary.');
      });
    }
    const unsubscribe = (words ? subscribeDictionary : subscribeGrammarExceptions)(refresh);
    refresh();
    return () => { revision++; unsubscribe(); };
  }, [words]);

  function selectSection(name) {
    if (section === name) return;
    setEntries(null); setQuery(''); setForm(null); setError(''); setSection(name);
  }
  async function change(operation) {
    setPending(true); setError('');
    try { await operation(); setForm(null); }
    catch (err) { setError(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    finally { setPending(false); }
  }
  function save(value) {
    return change(() => {
      if (words) return form.entry ? updatePersonalWord(form.entry, value) : addPersonalWord(value);
      return form.entry ? updateGrammarException(form.entry, value) : addGrammarException(value.language, value);
    });
  }
  const filter = query.trim().toLowerCase();
  const filtered = entries?.filter(entry => !filter || (words ? entry : [describeException(entry), entry.scope?.example, editDescription(entry), languageName(entry.language)].join(' ')).toLowerCase().includes(filter));
  return <Modal title="Personal dictionary" onClose={onClose} wide>
    <div className="settings-tabs" role="tablist" aria-label="Dictionary entries">
      {['Words', 'Grammar exceptions'].map(name => <button key={name} type="button" role="tab"
        aria-selected={name === section} className={name === section ? 'selected' : ''} disabled={pending}
        onClick={() => selectSection(name)}>{name}</button>)}
    </div>
    <div className="settings-content" role="tabpanel" aria-label={section}>
      {error && <p role="alert">{error}</p>}
      {form ? <EntryForm words={words} entry={form.entry} defaultLanguage={/^sv\b/i.test(language) ? 'sv' : 'en'} pending={pending} onSave={save} onCancel={() => { setForm(null); setError(''); }} /> : <>
        <div className="dictionary-actions">
          <input type="search" className="field-input" aria-label={'Search ' + section.toLowerCase()}
            placeholder={'Search ' + section.toLowerCase()} value={query} onChange={e => setQuery(e.target.value)} />
          <button type="button" className="primary-button" disabled={pending} onClick={() => { setForm({}); setError(''); }}>
            {words ? 'Add word' : 'Add exception'}
          </button>
        </div>
        {entries === null && !error && <p role="status">Loading…</p>}
        {filtered?.length === 0 && <p className="small-muted">{filter ? 'No matching entries.' : words ? 'No saved words.' : 'No saved grammar exceptions.'}</p>}
        {!!filtered?.length && <ul className="dictionary-list">{filtered.map(entry => {
          const label = words ? entry : describeException(entry);
          const target = words ? 'word ' + entry : 'exception for ' + label + ' (' + languageName(entry.language) + ')';
          return <li key={words ? entry : entry.language + entry.key}>
            <span>{label}{!words && <small>{languageName(entry.language)} · {entry.scope?.example && entry.scope.example !== label ? entry.scope.example : editDescription(entry)}
              {entry.scope?.kind !== 'pattern' && ' · Inactive'}</small>}</span>
            <button type="button" className="secondary-button" disabled={pending} aria-label={'Edit ' + target}
              onClick={() => { setForm({ entry }); setError(''); }}>Edit</button>
            <button type="button" className="danger-button subtle" disabled={pending} aria-label={'Delete ' + target}
              onClick={() => change(() => words ? removePersonalWord(entry) : removeGrammarException(entry))}>Delete</button>
          </li>;
        })}</ul>}
      </>}
    </div>
  </Modal>;
}
