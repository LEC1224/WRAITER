import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { BookOpenCheck, BrainCircuit, Download, FileText, Globe2, Keyboard, PencilLine, Plug, Search, Settings2, Sun, X } from 'lucide-react';
import { availableSettingsSections, searchSettings } from './settings-catalog.js';
import { shortcutFromEvent } from './hotkeys.js';

const icons = { general: Settings2, appearance: Sun, hotkeys: Keyboard, typing: PencilLine, grammar: BookOpenCheck,
  language: Globe2, ai: BrainCircuit, connections: Plug, local: Download, logging: FileText };

function moveFocus(event, items, active, select) {
  const index = items.indexOf(active);
  let next;
  if (event.key === 'ArrowDown') next = (index + 1) % items.length;
  else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else return;
  event.preventDefault();
  items[next]?.focus();
  select?.(items[next]?.dataset.section);
}

export default function SettingsNavigation({ tab, web, onNavigate, commandRef, findShortcut, disabled }) {
  const [query, setQuery] = useState('');
  const search = useRef(null), list = useRef(null);
  const sections = availableSettingsSections(web);
  const searching = Boolean(query.trim());
  const results = searching ? searchSettings(query, web) : [];
  function choose(section, field) {
    setQuery('');
    onNavigate(section, field);
  }
  function clearSearch() {
    setQuery('');
    search.current?.focus();
  }
  function focusSearch() {
    search.current?.focus();
    search.current?.select();
  }
  useImperativeHandle(commandRef, () => command => {
    if (disabled) return;
    if (command === 'find') { focusSearch(); return; }
    const section = command === 'proofreading-connection' ? 'connections' : command.startsWith('settings-') ? command.slice(9) : null;
    if (section && sections.some(item => item.id === section)) {
      setQuery('');
      onNavigate(section, null, command === 'proofreading-connection' ? 'proofread' : null);
    }
  });
  useEffect(() => {
    function find(event) {
      if (disabled || event.defaultPrevented || !findShortcut || shortcutFromEvent(event) !== findShortcut) return;
      event.preventDefault();
      focusSearch();
    }
    document.addEventListener('keydown', find);
    return () => document.removeEventListener('keydown', find);
  }, [disabled, findShortcut]);
  function keyDown(event) {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (event.target === search.current) {
      if (searching && results.length && (event.key === 'ArrowDown' || event.key === 'Enter')) {
        event.preventDefault();
        const first = list.current?.querySelector('button');
        if (event.key === 'Enter') first?.click();
        else first?.focus();
      }
      return;
    }
    const buttons = list.current && [...list.current.querySelectorAll('button')];
    if (buttons?.includes(event.target)) moveFocus(event, buttons, event.target, searching ? undefined : onNavigate);
  }
  return <div className="settings-navigation" onKeyDown={keyDown}>
    <div className="settings-search">
      <Search size={15} aria-hidden="true"/>
      <input ref={search} type="search" aria-label="Search settings" placeholder="Search settings" value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button type="button" aria-label="Clear settings search" onClick={clearSearch}><X size={14}/></button>}
    </div>
    {searching ? <div className="settings-results" ref={list} role="group" aria-label="Settings search results">
      <p className="settings-results-count" role="status">{results.length === 0 ? 'No matching settings' : results.length === 1 ? '1 matching setting' : results.length + ' matching settings'}</p>
      {results.map(({ section, id, label }) => <button key={id} type="button" onClick={() => choose(section.id, id)}>
        <span>{label}</span><small>{section.label}</small>
      </button>)}
    </div> : <>
      <select className="field-input settings-section-select" aria-label="Settings category" value={tab} data-initial-focus onChange={event => choose(event.target.value)}>
        {[...new Set(sections.map(section => section.group))].map(group => <optgroup key={group} label={group}>
          {sections.filter(section => section.group === group).map(section => <option key={section.id} value={section.id}>{section.label}</option>)}
        </optgroup>)}
      </select>
      <div className="settings-section-list" ref={list} role="tablist" aria-label="Settings categories" aria-orientation="vertical">
        {sections.map(({ id, label, group }, index) => {
          const Icon = icons[id];
          return <React.Fragment key={id}>
            {sections[index - 1]?.group !== group && <span className="settings-group-label" aria-hidden="true">{group}</span>}
            <button type="button" id={'settings-tab-' + id} data-section={id} data-initial-focus={id === tab || undefined} role="tab"
              aria-selected={id === tab} aria-controls={id === tab ? 'settings-panel' : undefined} tabIndex={id === tab ? 0 : -1}
              onClick={() => choose(id)}><Icon size={16} aria-hidden="true"/>{label}</button>
          </React.Fragment>;
        })}
      </div>
    </>}
  </div>;
}
