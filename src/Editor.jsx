import { documentExtensions } from '../electron/editor-schema.mjs';
import { withoutAIGrammarIgnore } from '../electron/ai-grammar-ignore.mjs';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Fragment, Slice, Mark } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

import Placeholder from '@tiptap/extension-placeholder';
import { GhostText, SearchHighlight, FormattingMarks, formattingMarksKey, ghostKey } from './extensions.js';
import { textSubstitution, typingReplacement } from './typing.js';
import { LocalGrammar, grammarKey } from './local-grammar.js';
import { AIGrammar } from './ai-grammar.js';
import { DEFAULT_HOTKEYS, shortcutFromEvent } from './hotkeys.js';
import { associateHistoryContent, HISTORY_GROUP_BREAK_META, HISTORY_SELECTION_META } from './history.js';
import { documentSnapshot } from './document-snapshot.js';
import { Pagination, paginationKey, removePageBreakAtCursor } from './pagination.js';
import { WordCount, wordCountKey } from './word-count.js';
import { imageImportExtension } from './image-import.js';
import { imageControls } from './images.js';
import { trackedEditor, trackModeKey, suggestText } from './tracked-editor.js';

export const extensions = [...documentExtensions, Placeholder.configure({ placeholder: 'Start writing…' }), GhostText, SearchHighlight, FormattingMarks, LocalGrammar, AIGrammar, WordCount, Pagination];
// Ordinary text copying does not duplicate a note or expose its internal ID.
function withoutCommentAnchors(slice) {
  const clean = node => {
    if (node.isText && node.marks.some(mark => mark.type.name === 'trackedChange' && mark.attrs.kind === 'delete')) return null;
    const marks = node.marks.filter(mark => !['commentAnchor', 'trackedChange', 'aiGrammarIgnore'].includes(mark.type.name));
    return (node.isLeaf ? node : node.copy(Fragment.fromArray(Array.from({ length: node.childCount }, (_, index) => clean(node.child(index))).filter(Boolean)))).mark(marks);
  };
  return new Slice(Fragment.fromArray(Array.from({ length: slice.content.childCount }, (_, index) => clean(slice.content.child(index))).filter(Boolean)), slice.openStart, slice.openEnd);
}
function syncNativeTextSelection(view) {
  // A click or a native caret shortcut can move the DOM selection before
  // Chromium delivers selectionchange. Typing and Tab can arrive in that gap.
  const previous = view.state.selection;
  if (view.composing || !(previous instanceof TextSelection) || !view.hasFocus()) return;
  const native = view.dom.ownerDocument.getSelection();
  if (native?.rangeCount !== 1 || !view.dom.contains(native.anchorNode) || !view.dom.contains(native.focusNode)) return;
  const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset);
  const head = native.isCollapsed ? anchor : view.posAtDOM(native.focusNode, native.focusOffset);
  if (anchor === previous.anchor && head === previous.head) return;
  const doc = view.state.doc;
  if (anchor < 0 || head < 0 || anchor > doc.content.size || head > doc.content.size) return;
  if (!doc.resolve(anchor).parent.inlineContent || !doc.resolve(head).parent.inlineContent) return;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, anchor, head)));
}

export default function ManuscriptEditor({ chapter, prefs, tracking, layoutSignature, onReady, onChange, onSelection, onAction, onNotice, canImportImages }) {
  const callbacks = useRef({ onReady, onChange, onSelection, onAction, onNotice, canImportImages, prefs });
  const toolbarFrame = useRef(0);
  const selectionBoundary = useRef(true);
  const pointerFocus = useRef(false);
  const typedEnDashEnd = useRef(null);
  const initialContent = useRef(chapter.content), editorInstance = useRef(null);
  callbacks.current = { onReady, onChange, onSelection, onAction, onNotice, canImportImages, prefs };
  // The editor owns its live document. Parent snapshots change on every edit;
  // rebuilding options for each snapshot needlessly updates the entire view.
  // Chapter/project/history replacement remounts this component with a new key.
  const options = useMemo(() => ({
    extensions: [...extensions.map(extension => extension.name === 'image' ? imageControls(extension, current => callbacks.current.canImportImages?.(current) !== false) : extension), imageImportExtension({ onNotice: message => callbacks.current.onNotice?.(message), canInsert: () => callbacks.current.canImportImages?.(editorInstance.current) !== false }), trackedEditor(() => callbacks.current.onAction('tracking-blocked'), !!tracking)], content: initialContent.current,
    editorProps: {
      attributes: { class: 'manuscript', 'aria-label': 'Manuscript editor', role: 'textbox', 'aria-multiline': 'true', spellcheck: String(!!prefs.spellcheck && !/^en(?:-|$)/i.test(prefs.language)), 'data-wraiter-spellcheck': String(!!prefs.spellcheck), lang: prefs.language },
      transformCopied: withoutCommentAnchors,
      transformPasted: withoutCommentAnchors,
      handleClick(_view, _position, event) {
        if (event.button !== 0) return false;
        const note = event.target.closest?.('.note-marker');
        if (note) { callbacks.current.onAction('edit-note:' + _view.posAtDOM(note, 0)); return true; }
        const revision = event.target.closest?.('[data-tracked-id]');
        if (revision) { callbacks.current.onAction('review-change:' + revision.getAttribute('data-tracked-id')); return true; }
        const grammar = event.target.closest?.('[data-ai-grammar-id]');
        if (grammar && !event.ctrlKey && !event.metaKey) { callbacks.current.onAction('ai-grammar:' + grammar.getAttribute('data-ai-grammar-id')); return true; }
        const link = event.target.closest?.('a[href]');
        if (link && (event.ctrlKey || event.metaKey)) { event.preventDefault(); callbacks.current.onAction('open-link:' + link.getAttribute('href')); return true; }
        const anchor = event.target.closest?.('[data-comment-id]');
        if (anchor) callbacks.current.onAction('comment:' + anchor.getAttribute('data-comment-id'));
        return false;
      },
      // ProseMirror classifies repeated clicks by editor coordinates/time,
      // even when a separate popover was opened and closed between clicks.
      // Keep a second click on a grammar hint as actionable as the first.
      handleDoubleClick(_view, _position, event) {
        if (event.button !== 0 || event.ctrlKey || event.metaKey) return false;
        const grammar = event.target.closest?.('[data-ai-grammar-id]');
        if (!grammar) return false;
        callbacks.current.onAction('ai-grammar:' + grammar.getAttribute('data-ai-grammar-id'));
        return true;
      },
      handleTripleClick(_view, _position, event) {
        if (event.button !== 0 || event.ctrlKey || event.metaKey) return false;
        const grammar = event.target.closest?.('[data-ai-grammar-id]');
        if (!grammar) return false;
        callbacks.current.onAction('ai-grammar:' + grammar.getAttribute('data-ai-grammar-id'));
        return true;
      },
      handleKeyDown(view, event) {
        if (event.key === 'Tab' || event.key === 'Escape' || event.ctrlKey || event.metaKey) syncNativeTextSelection(view);
        if (event.key === 'Enter' && view.state.selection.node?.type.name === 'note') { event.preventDefault(); callbacks.current.onAction('edit-note:' + view.state.selection.from); return true; }
        const ghost = ghostKey.getState(view.state);
        const keys = { ...DEFAULT_HOTKEYS, ...callbacks.current.prefs.hotkeys }, pressed = shortcutFromEvent(event);
        if (!pressed) return false;
        if (pressed === 'Backspace' && removePageBreakAtCursor(view)) { event.preventDefault(); return true; }
        let action;
        if (['Ctrl+Z', 'Meta+Z'].includes(pressed)) action = 'undo';
        else if (['Ctrl+Y', 'Ctrl+Shift+Z', 'Shift+Meta+Z'].includes(pressed)) action = 'redo';
        else if (ghost?.alternatives && ['ArrowDown', 'ArrowUp'].includes(pressed)) action = pressed === 'ArrowDown' ? 'option-next' : 'option-previous';
        else if (ghost?.alternatives && ['Enter', 'Tab'].includes(pressed)) action = 'accept';
        else if (ghost?.text && pressed === keys.accept) action = 'accept';
        else if (ghost?.text && ghost.kind !== 'revision' && pressed === keys.acceptCharacter) action = 'accept-character';
        else if (ghost?.text && ghost.kind !== 'revision' && pressed === keys.acceptWord) action = 'accept-word';
        else if (ghost && pressed === keys.dismiss) action = 'dismiss';
        else if (callbacks.current.prefs.enabled && pressed === keys.complete) action = view.state.selection.empty ? 'continue' : 'rewrite';
        else if (callbacks.current.prefs.enabled && pressed === keys.correct) action = 'correct';
        else if (callbacks.current.prefs.enabled && pressed === keys.rewrite) action = 'rewrite';
        else if (pressed === keys.pageBreak) action = 'page-break';
        if (action) { event.preventDefault(); callbacks.current.onAction(action); return true; }
        return false;
      },
      handleDOMEvents: {
        blur() { typedEnDashEnd.current = null; return false; },
        pointerdown(view) { pointerFocus.current = !view.hasFocus(); return false; },
        pointerup() { pointerFocus.current = false; return false; },
        pointercancel() { pointerFocus.current = false; return false; },
        focus(view) {
          // Keyboard and programmatic focus can place the DOM caret at the start
          // until ProseMirror's delayed focus check. Pointer focus selects its own position.
          if (!pointerFocus.current && !view.composing) view.focus();
          pointerFocus.current = false;
          return false;
        },
        beforeinput(view, event) {
          if (!event.isComposing && ['insertText', 'deleteContentBackward', 'deleteContentForward'].includes(event.inputType)) syncNativeTextSelection(view);
          if (!['historyUndo', 'historyRedo'].includes(event.inputType)) return false;
          event.preventDefault();
          callbacks.current.onAction(event.inputType === 'historyUndo' ? 'undo' : 'redo');
          return true;
        }
      },
      handleTextInput(view, from, to, text) {
        if (trackModeKey.getState(view.state)) { const tr = view.composing ? null : suggestText(view.state, from, to, text); if (tr) view.dispatch(tr); else callbacks.current.onAction('tracking-blocked'); return true; }
        const item = ghostKey.getState(view.state);
        // A revision is only a preview. Typing resumes after the untouched selection.
        if (item?.kind === 'revision') {
          view.dispatch(view.state.tr.insertText(text, item.to, item.to).setMeta(ghostKey, null));
          return true;
        }
        if (view.composing || from !== to || text.length !== 1) return false;
        const position = view.state.doc.resolve(from);
        if (!position.parent.isTextblock || position.parent.type.spec.code) return false;
        const before = position.parent.textBetween(Math.max(0, position.parentOffset - 81), position.parentOffset, '', '\ufffc');
        const typingPrefs = callbacks.current.prefs;
        const change = textSubstitution(before, text, typingPrefs.substitutions) || typingReplacement(before, text, typingPrefs, typedEnDashEnd.current === from);
        if (!change) return false;
        // A replacement must not erase mixed formatting or comment anchors.
        let firstMarks = null, uniform = true;
        if (change.remove) view.state.doc.nodesBetween(from - change.remove, from, node => {
          if (!node.isText) return;
          const marks = withoutAIGrammarIgnore(node.marks);
          if (firstMarks === null) firstMarks = marks;
          else if (!Mark.sameSet(firstMarks, marks)) uniform = false;
        });
        if (!uniform) return false;
        const tr = view.state.tr.insertText(change.text, from - change.remove, to);
        view.dispatch(tr);
        // Only a freshly converted pair of hyphens can take a third hyphen.
        if (change.text === '–') typedEnDashEnd.current = tr.selection.from;
        return true;
      }
    },
    onUpdate: ({ editor, transaction, appendedTransactions }) => {
      // The content callback publishes the UI state in this transaction.
      // Selection, stored-mark and metadata-only transactions retain the frame.
      cancelAnimationFrame(toolbarFrame.current); toolbarFrame.current = 0;
      transaction.setMeta(HISTORY_GROUP_BREAK_META, selectionBoundary.current);
      selectionBoundary.current = false;
      const content = associateHistoryContent(documentSnapshot(editor.state.doc), editor.state.doc);
      callbacks.current.onChange(content, editor, transaction, { appendedTransactions, wordCount: wordCountKey.getState(editor.state) });
    },
    onSelectionUpdate: ({ editor, transaction }) => {
      if (!transaction?.docChanged) selectionBoundary.current = true;
      callbacks.current.onSelection(editor.state.selection);
    },
    onTransaction: ({ transaction }) => {
      if (transaction.docChanged || transaction.selectionSet || transaction.storedMarksSet) typedEnDashEnd.current = null;
      if (!toolbarFrame.current) toolbarFrame.current = requestAnimationFrame(() => { toolbarFrame.current = 0; callbacks.current.onAction('toolbar-refresh'); });
    }
  }), [prefs.spellcheck, prefs.language]);
  const editor = useEditor(options);
  editorInstance.current = editor;
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(trackModeKey, !!tracking)); }, [editor, tracking]);
  useLayoutEffect(() => {
    if (!editor) return;
    const captureSelection = ({ transaction }) => transaction.setMeta(HISTORY_SELECTION_META, editor.state.selection.toJSON());
    editor.on('beforeTransaction', captureSelection);
    callbacks.current.onReady(editor);
    return () => { editor.off('beforeTransaction', captureSelection); callbacks.current.onReady(null); };
  }, [editor]);
  useEffect(() => () => cancelAnimationFrame(toolbarFrame.current), []);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(paginationKey, { enabled: prefs.pageMode === 'pages', numbering: { row: prefs.showRowNumbers, page: prefs.showPageNumbers, paragraph: prefs.showParagraphNumbers }, revision: JSON.stringify([prefs.zoom, prefs.measure, prefs.showRowNumbers, prefs.showPageNumbers, prefs.showParagraphNumbers, layoutSignature]) }).setMeta('addToHistory', false)); }, [editor, prefs.pageMode, prefs.zoom, prefs.measure, prefs.showRowNumbers, prefs.showPageNumbers, prefs.showParagraphNumbers, layoutSignature]);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(formattingMarksKey, !!prefs.showFormattingMarks).setMeta('addToHistory', false)); }, [editor, prefs.showFormattingMarks]);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(grammarKey, { enabled: !!prefs.localGrammar, spelling: !!prefs.spellcheck, language: prefs.language }).setMeta('addToHistory', false)); }, [editor, prefs.localGrammar, prefs.spellcheck, prefs.language]);
  return <EditorContent editor={editor} />;
}
