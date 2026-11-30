const { randomUUID } = require('node:crypto');

const CONTEXT_FLAGS = ['hasSelection', 'hasTextSelection', 'blocked', 'canUndo', 'canRedo', 'canCopyFormatting', 'canPasteFormatting', 'canSplitChapter', 'aiEnabled', 'hasSuggestion', 'hasImage', 'hasLink'];
function editorMenuContext(value) {
  if (value?.chapter === true) return { chapter: true, blocked: value.blocked === true, canDelete: value.canDelete === true, canDuplicate: value.canDuplicate === true };
  if (value?.tab === true && typeof value.tabId === 'string' && /^[a-f0-9-]{36}$/.test(value.tabId)) return { tab: true, tabId: value.tabId, hasFile: value.hasFile === true, canMoveLeft: value.canMoveLeft === true, canMoveRight: value.canMoveRight === true, canCloseOthers: value.canCloseOthers === true, canMultitask: value.canMultitask === true, inMultitask: value.inMultitask === true, blocked: value.blocked === true };
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.editor !== true) return null;
  const context = { editor: true, ...Object.fromEntries(CONTEXT_FLAGS.map(key => [key, value[key] === true])) };
  const hint = value.grammarHint;
  if (context.aiEnabled && !context.blocked && typeof hint?.preview === 'string' && hint.preview.length <= 104 &&
      typeof hint.reviewOnly === 'boolean' && (hint.preview.length || hint.reviewOnly) && !/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(hint.preview)) {
    context.grammarHint = { preview: hint.preview, reviewOnly: hint.reviewOnly, kind: hint.kind === 'spelling' ? 'spelling' : 'grammar' };
  }
  const local = value.localHint;
  if (!context.blocked && ['spelling', 'grammar'].includes(local?.category) && Array.isArray(local.previews) && local.previews.length <= 5 &&
      local.previews.every(preview => typeof preview?.preview === 'string' && preview.preview.length <= 104 && typeof preview.reviewOnly === 'boolean' && !/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(preview.preview))) {
    context.localHint = { category: local.category, previews: local.previews, canAdd: local.canAdd === true,
      ...(local.requiresChoice === true && { requiresChoice: true }),
      ...(local.scopeKind === 'pattern' && { scopeKind: 'pattern' }) };
  }
  return context;
}

function contextMenuTemplate(params, context, handlers, shortcuts = {}) {
  const editor = editorMenuContext(context), flags = params.editFlags || {}, separator = { type: 'separator' };
  const action = (label, command, enabled = true, shortcut) => ({
    id: command, label, enabled, click: () => handlers.command(command),
    ...(shortcut ? { accelerator: shortcut, registerAccelerator: false } : {})
  });
  if (editor?.chapter) return [
    action('Rename', 'chapter-rename', !editor.blocked, 'F2'),
    action('Duplicate', 'chapter-duplicate', !editor.blocked && editor.canDuplicate),
    separator,
    action('Delete…', 'chapter-delete', !editor.blocked && editor.canDelete)
  ];
  if (editor?.tab) return [
    { id: 'tab-multitask', label: 'Multitask', enabled: !editor.blocked && (editor.canMultitask || editor.inMultitask), submenu: [
      action('Open to the left', 'tab-multitask-left', !editor.blocked && editor.canMultitask),
      action('Open to the right', 'tab-multitask-right', !editor.blocked && editor.canMultitask),
      ...(editor.inMultitask ? [separator, action('Remove from multitask', 'tab-multitask-remove', !editor.blocked)] : [])
    ] }, separator,
    action('Save', 'tab-save', !editor.blocked),
    action('Save As…', 'tab-save-as', !editor.blocked),
    action('Export…', 'tab-export', !editor.blocked),
    action('Print Preview…', 'tab-print', !editor.blocked),
    action('Revision History', 'tab-history', !editor.blocked), separator,
    action('Open in Explorer', 'tab-reveal', editor.hasFile && !editor.blocked),
    action('Copy File Path', 'tab-copy-path', editor.hasFile && !editor.blocked),
    action('Copy File Name', 'tab-copy-name', editor.hasFile && !editor.blocked), separator,
    action('Close tab', 'tab-close', !editor.blocked, shortcuts.closeTab), action('Close other tabs', 'tab-close-others', !editor.blocked && editor.canCloseOthers), action('Close tabs to the right', 'tab-close-right', !editor.blocked && editor.canMoveRight), separator, action('Move tab left', 'tab-left', !editor.blocked && editor.canMoveLeft), action('Move tab right', 'tab-right', !editor.blocked && editor.canMoveRight)
  ];
  const items = (params.dictionarySuggestions || []).slice(0, 5).map(word => ({ label: word.replace(/&/g, '&&'), click: () => handlers.replaceMisspelling(word) }));
  const local = params.isEditable && editor?.localHint;
  const dictionaryAction = local?.category === 'spelling' && local.canAdd ? 'add-local-word' :
    local?.category === 'grammar' && local.scopeKind ? 'add-grammar-exception' : null;
  if (params.misspelledWord && !dictionaryAction) items.push({ label: 'Add to dictionary', click: () => handlers.addToDictionary(params.misspelledWord) });
  if (items.length) items.push(separator);
  if (params.isEditable && editor?.localHint) {
    const { category, previews } = editor.localHint;
    previews.forEach(({ preview, reviewOnly }, index) => {
      const label = preview.replace(/&/g, '&&');
      items.push(action(reviewOnly ? 'Review local suggestion: ' + label : `Local ${category}: ` + label,
        reviewOnly ? 'review-local-hint' : `apply-local-hint-${index}`));
    });
    if (dictionaryAction) items.push(action('Add to dictionary', dictionaryAction));
    items.push(action('Ignore this suggestion', 'ignore-local-hint'));
    if (category === 'spelling' || editor.localHint.scopeKind) items.push(action('Ignore matching suggestions in this chapter', 'ignore-local-matching'));
    items.push(action(editor.localHint.requiresChoice ? 'Choose verb tense in grammar review…' : 'Review local spelling and grammar…', 'review-local-hint'), separator);
  }
  if (params.isEditable && editor?.grammarHint) {
    const { preview, reviewOnly, kind } = editor.grammarHint, label = preview.replace(/&/g, '&&');
    if (reviewOnly) items.push(action(label ? `Review AI ${kind}: ${label}` : `Review AI ${kind} suggestion…`, 'review-grammar-hint'));
    else items.push(action(`AI ${kind}: ${label}`, 'apply-grammar-hint'), action('Explain suggestion…', 'review-grammar-hint'));
    items.push(separator);
  }
  items.push(...(editor ? [action('Undo', 'undo', editor.canUndo && !editor.blocked, 'Ctrl+Z'), action('Redo', 'redo', editor.canRedo && !editor.blocked, 'Ctrl+Y')] : [{ role: 'undo', enabled: flags.canUndo !== false }, { role: 'redo', enabled: flags.canRedo !== false }]), separator,
    { role: 'cut', enabled: editor ? editor.hasSelection && !editor.blocked : flags.canCut !== false },
    { role: 'copy', enabled: editor ? editor.hasSelection : flags.canCopy !== false },
    { role: 'paste', enabled: Boolean(params.isEditable) && (!editor || !editor.blocked) && flags.canPaste !== false },
    editor ? action('Select all', 'select-all', true, 'Ctrl+A') : { role: 'selectAll', enabled: flags.canSelectAll !== false });
  if (!editor) return items;
  if (editor.hasImage) items.push(separator, action('Image properties…', 'image-properties', !editor.blocked));
  if (editor.hasLink) items.push(separator, action('Open link', 'open-link'), action('Edit link…', 'edit-link', !editor.blocked, shortcuts.insertLink), action('Remove link', 'remove-link', !editor.blocked));
  items.push(separator,
    action('Copy formatting', 'copy-format', editor.canCopyFormatting && !editor.blocked),
    action('Paste formatting', 'paste-format', editor.canPasteFormatting && !editor.blocked),
    action('Clear formatting', 'clear-format', !editor.blocked),
    action('Add comment…', 'add-comment', editor.hasTextSelection && !editor.blocked), separator,
    action('Divide to new chapter here', 'split-chapter', editor.canSplitChapter && !editor.blocked), separator);
  const aiAvailable = editor.aiEnabled && !editor.blocked;
  if (!editor.hasSelection) items.push(action('Continue writing here', 'complete', aiAvailable, shortcuts.complete));
  items.push(action('Rephrase / translate selection', 'rewrite', aiAvailable && editor.hasTextSelection, shortcuts.rewrite),
    action('Correct spelling and grammar', 'correct', aiAvailable && editor.hasTextSelection, shortcuts.correct),
    action(editor.hasTextSelection ? 'Ask assistant about selection…' : 'Ask writing assistant…', 'context-assistant', !editor.blocked));
  if (editor.hasSuggestion) items.push(action('Accept suggestion', 'accept', !editor.blocked, shortcuts.accept), action('Dismiss suggestion', 'dismiss', !editor.blocked, shortcuts.dismiss));
  if (editor.blocked) items.push(action('Stop generating', 'stop-ai'));
  items.push(separator, { ...action('Enable AI', 'toggle-ai', !editor.blocked), type: 'checkbox', checked: editor.aiEnabled }, action('AI settings…', 'settings-connections'));
  return items;
}

// The renderer owns the current passage, formatting buffer and persistent undo.
// Ask for capabilities at the gesture, rather than caching a stale focused field.
function installContextMenu(window, { Menu, ipcMain, getPreferences = () => ({}), timeout = 700 }) {
  const contents = window.webContents;
  let pending = null, currentId = null, disposed = false;
  function finish(context) {
    if (!pending) return;
    const request = pending; pending = null; clearTimeout(request.timer); request.resolve(context);
  }
  function reply(event, message) {
    if (event.sender !== contents || event.senderFrame?.parent || !pending || message?.id !== pending.id) return;
    finish(editorMenuContext(message.context));
  }
  async function open(_event, params) {
    finish(null);
    const id = randomUUID(); currentId = id;
    const context = await new Promise(resolve => {
      pending = { id, resolve, timer: setTimeout(() => finish(null), timeout) };
      contents.send('editor-menu:request', { id, x: params.x, y: params.y, source: params.menuSourceType });
    });
    if (disposed || currentId !== id || window.isDestroyed()) return;
    Menu.buildFromTemplate(contextMenuTemplate(params, context, {
      command: command => contents.send('editor-menu:action', { id, command }),
      replaceMisspelling: word => contents.replaceMisspelling(word),
      addToDictionary: word => {
        if (contents.session.addWordToSpellCheckerDictionary(word)) contents.send('offline-dictionary:changed');
      }
    }, getPreferences().hotkeys)).popup({ window });
  }
  function dispose() {
    disposed = true; finish(null);
    ipcMain.removeListener('editor-menu:reply', reply); contents.removeListener('context-menu', open);
  }
  ipcMain.on('editor-menu:reply', reply); contents.on('context-menu', open); contents.once('destroyed', dispose);
  return dispose;
}

module.exports = { editorMenuContext, contextMenuTemplate, installContextMenu };
