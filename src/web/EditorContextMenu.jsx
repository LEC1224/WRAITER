import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { contextMenuTemplate } from '../editor-context-menu.js';
import { formatShortcut, macKeyboard } from '../hotkeys.js';
import './editor-context-menu.css';

const targets = '.manuscript[contenteditable="true"], [data-chapter-id], [data-project-tab]';
const roleLabels = { copy: 'Copy', cut: 'Cut', paste: 'Paste' };

async function clipboardAction(role, editor) {
  if (!editor || editor.isDestroyed) return;
  const { view } = editor;
  view.focus();
  if (role !== 'paste') {
    if (!document.execCommand(role)) throw new Error('Use the keyboard shortcut to ' + role + ' the selection.');
    return;
  }
  const original = view.state;
  let html, text;
  try {
    if (navigator.clipboard?.read) {
      const [item] = await navigator.clipboard.read();
      if (item?.types.includes('text/html')) html = await (await item.getType('text/html')).text();
      else if (item?.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
    } else text = await navigator.clipboard.readText();
  } catch {
    throw new Error('Use ' + (macKeyboard ? '⌘V' : 'Ctrl+V') + ' in the manuscript to paste from this browser.');
  }
  if (editor.isDestroyed || view.state.doc !== original.doc || !view.state.selection.eq(original.selection)) return;
  if (html) view.pasteHTML(html);
  else if (text) view.pasteText(text);
}

export default function EditorContextMenu({ actions, editor, hotkeys, notify }) {
  const [menu, setMenu] = useState(null), [submenu, setSubmenu] = useState(null);
  const surface = useRef(null), sequence = useRef(0), latest = useRef(null);
  latest.current = { actions, editor, hotkeys, notify };
  useLayoutEffect(() => {
    function dismiss() {
      sequence.current++;
      setMenu(null);
      setSubmenu(null);
    }
    async function open(event, keyboard) {
      const target = event.target instanceof Element && event.target.closest(targets);
      if (!target || document.querySelector('[role="dialog"]') || event.target.closest('input,textarea,select')) return;
      // Touch selections keep their platform editing handles. Chapter and tab
      // long presses can still open their manuscript commands.
      if (event.pointerType === 'touch' && target.isContentEditable) return;
      event.preventDefault();
      const id = ++sequence.current;
      const bounds = target.getBoundingClientRect();
      const x = keyboard ? Math.max(8, bounds.left + 20) : event.clientX;
      const y = keyboard ? Math.min(innerHeight - 12, Math.max(8, bounds.top + 26)) : event.clientY;
      try {
        const context = await latest.current.actions.current.prepareEditorMenu({ id, x, y, source: keyboard ? 'keyboard' : 'mouse', target: event.target });
        if (sequence.current !== id || !context) return;
        const items = contextMenuTemplate({ platform: 'web', macKeyboard, isEditable: !!context.editor }, context, {
          command: command => latest.current.actions.current.runEditorMenuAction({ id, command })
        }, latest.current.hotkeys);
        setSubmenu(null);
        setMenu({ id, x, y, items, previous: document.activeElement });
      } catch (error) {
        if (sequence.current === id) latest.current.notify(error.message);
      }
    }
    const pointer = event => {
      if (event.shiftKey || surface.current?.contains(event.target)) return;
      open(event, event.button === 0 && !event.clientX && !event.clientY);
    };
    const keyboard = event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event, true);
    };
    const outside = event => { if (!surface.current?.contains(event.target)) dismiss(); };
    document.addEventListener('contextmenu', pointer);
    document.addEventListener('keydown', keyboard);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', dismiss);
    window.addEventListener('resize', dismiss);
    return () => {
      sequence.current++;
      document.removeEventListener('contextmenu', pointer);
      document.removeEventListener('keydown', keyboard);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('resize', dismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!menu || !surface.current) return;
    const box = surface.current, bounds = box.getBoundingClientRect();
    box.style.left = Math.max(4, Math.min(menu.x, innerWidth - bounds.width - 4)) + 'px';
    box.style.top = Math.max(4, Math.min(menu.y, innerHeight - bounds.height - 4)) + 'px';
    box.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [menu, submenu]);
  if (!menu) return null;

  function close(restore) {
    sequence.current++;
    setMenu(null);
    setSubmenu(null);
    if (restore && menu.previous?.isConnected) menu.previous.focus({ preventScroll: true });
  }
  function choose(item) {
    if (item.submenu) { setSubmenu(item); return; }
    close(true);
    if (item.role) clipboardAction(item.role, editor.current).catch(error => notify(error.message));
    else item.click?.();
  }
  function keyDown(event) {
    const buttons = [...surface.current.querySelectorAll('button:not(:disabled)')];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      event.preventDefault(); event.stopPropagation();
      if (submenu) setSubmenu(null);
      else close(true);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'ArrowRight' && document.activeElement?.hasAttribute('aria-haspopup')) {
      event.preventDefault(); document.activeElement.click();
    } else if (buttons.length) {
      const offsets = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 };
      if (Object.hasOwn(offsets, event.key)) {
        event.preventDefault(); buttons[(offsets[event.key] + buttons.length) % buttons.length].focus();
      }
    }
  }
  return createPortal(<div ref={surface} className="browser-editor-menu" role="menu" aria-label={submenu?.label || 'Manuscript commands'} onKeyDown={keyDown}>
    {submenu && <button type="button" role="menuitem" onClick={() => setSubmenu(null)}><ChevronLeft size={14}/>Back</button>}
    {(submenu?.submenu || menu.items).map((item, index) => {
      if (item.type === 'separator') return <div key={index} role="separator"/>;
      const label = (item.label || roleLabels[item.role] || item.role).replaceAll('&&', '&');
      return <button type="button" key={item.id || item.role || index} role={item.type === 'checkbox' ? 'menuitemcheckbox' : 'menuitem'}
        aria-label={label} aria-checked={item.type === 'checkbox' ? item.checked : undefined} aria-haspopup={item.submenu ? 'menu' : undefined}
        disabled={item.enabled === false} onClick={() => choose(item)}>
        {item.checked && <Check size={13}/>}<span>{label}</span>
        {item.accelerator && <kbd>{formatShortcut(item.accelerator.replace('Command', 'Meta'))}</kbd>}
        {item.submenu && <ChevronRight className="menu-forward" size={14}/>}
      </button>;
    })}
  </div>, document.body);
}
