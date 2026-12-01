import React, { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Search, X } from 'lucide-react';
import { formatShortcut } from './hotkeys.js';
import { matchingCommands, writingMenuGroups } from './document-commands.js';
import './command-menu.css';

const shortcutNames = { 'save-copy': 'saveCopy', 'edit-link': 'insertLink', 'page-break': 'pageBreak',
  'go-paragraph': 'goParagraph', 'toggle-ai': 'toggleAI', 'toggle-continuous': 'toggleContinuous',
  'settings-general': 'preferences' };

export default function WritingMenu({ Modal, web, hotkeys = {}, onClose, onCommand }) {
  const groups = writingMenuGroups(web);
  const [category, setCategory] = useState('File'), [query, setQuery] = useState('');
  const search = useRef(null), list = useRef(null);
  const searching = Boolean(query.trim());
  const commands = searching ? matchingCommands(groups, query) :
    groups.find(([label]) => label === category)[1].map(([label, id]) => ({ label, id, group: category }));
  function run(id) {
    // Restore the manuscript selection before commands check for open dialogs.
    // Commands also run when the operating system throttles animation frames.
    flushSync(onClose);
    onCommand(id);
  }
  function keyDown(event) {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
      search.current.focus();
      return;
    }
    const items = [...list.current.querySelectorAll('button')];
    if (event.target === search.current) {
      if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); items[0].focus(); }
      else if (event.key === 'Enter' && searching && commands.length) { event.preventDefault(); run(commands[0].id); }
      return;
    }
    const index = items.indexOf(event.target);
    if (index < 0) return;
    const offsets = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
    if (Object.hasOwn(offsets, event.key)) {
      event.preventDefault();
      items[(offsets[event.key] + items.length) % items.length].focus();
    }
  }
  return <Modal title="Writing menu" onClose={onClose} className="command-dialog">
    <div className="command-body" onKeyDown={keyDown}>
      <div className="command-filters">
        <label className="command-search"><Search size={16} aria-hidden="true"/>
          <input ref={search} type="search" aria-label="Find a command" placeholder="Find a command" data-initial-focus value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        {query && <button className="icon-button" aria-label="Clear command search" onClick={() => { setQuery(''); search.current.focus(); }}><X size={15}/></button>}
        {!searching && <select className="field-input command-category" aria-label="Menu category" value={category} onChange={event => setCategory(event.target.value)}>
          {groups.map(([label]) => <option key={label}>{label}</option>)}
        </select>}
      </div>
      <div className="command-results" ref={list} role="group" aria-label={searching ? 'Matching commands' : category + ' commands'}>
        {commands.map(({ label, id, group }) => {
          const shortcut = hotkeys[shortcutNames[id] || id];
          return <button type="button" key={id} aria-label={label} onClick={() => run(id)}>
            <span>{label}</span>{searching && <small>{group}</small>}{shortcut && <kbd>{formatShortcut(shortcut)}</kbd>}
          </button>;
        })}
        {commands.length === 0 && <p role="status">No matching commands</p>}
      </div>
    </div>
  </Modal>;
}
