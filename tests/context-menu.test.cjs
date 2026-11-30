const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { contextMenuTemplate, editorMenuContext, installContextMenu } = require('../electron/context-menu.cjs');
const params = { x: 20, y: 40, menuSourceType: 'mouse', isEditable: true, dictionarySuggestions: [], editFlags: {} };
const selected = { editor: true, hasSelection: true, hasTextSelection: true, canUndo: true, canRedo: true, canCopyFormatting: true, canPasteFormatting: true, aiEnabled: true };
const callbacks = () => { const calls = []; return { calls, command: value => calls.push(['command', value]), replaceMisspelling: value => calls.push(['spelling', value]), addToDictionary: value => calls.push(['dictionary', value]) }; };
const byId = (menu, id) => menu.find(item => item.id === id);
const settled = () => new Promise(resolve => setImmediate(resolve));
test('Multitask routes both sides and removal, respecting busy and current-tab states', () => {
  const handlers = callbacks(), context = { tab: true, tabId: '12345678-1234-1234-1234-123456789abc', canMultitask: true, inMultitask: true };
  const menu = byId(contextMenuTemplate(params, context, handlers), 'tab-multitask');
  for (const command of ['tab-multitask-left', 'tab-multitask-right', 'tab-multitask-remove']) { assert.equal(byId(menu.submenu, command).enabled, true); byId(menu.submenu, command).click(); }
  assert.deepEqual(handlers.calls.map(call => call[1]), ['tab-multitask-left', 'tab-multitask-right', 'tab-multitask-remove']);
  assert.equal(byId(contextMenuTemplate(params, { ...context, blocked: true }, handlers), 'tab-multitask').enabled, false);
  const active = byId(contextMenuTemplate(params, { ...context, canMultitask: false }, handlers), 'tab-multitask');
  assert.equal(byId(active.submenu, 'tab-multitask-left').enabled, false);
  assert.equal(byId(active.submenu, 'tab-multitask-remove').enabled, true);
});
test('object menus expose image properties and link actions with appropriate busy states', () => {
  const handlers = callbacks(), menu = contextMenuTemplate(params, { ...selected, hasLink: true, hasImage: true, blocked: true }, handlers, { insertLink: 'Ctrl+K' });
  assert.equal(byId(menu, 'open-link').enabled, true); assert.equal(byId(menu, 'edit-link').enabled, false); assert.equal(byId(menu, 'remove-link').enabled, false); assert.equal(byId(menu, 'image-properties').enabled, false);
  byId(menu, 'open-link').click(); assert.deepEqual(handlers.calls, [['command', 'open-link']]);
});
test('tab file actions require a saved file and respect blocked transitions', () => {
  const context = { tab: true, tabId: '12345678-1234-1234-1234-123456789abc', hasFile: true };
  const handlers = callbacks();
  for (const update of [{}, { hasFile: false }, { hasFile: 'true' }, { blocked: true }]) {
    const menu = contextMenuTemplate(params, { ...context, ...update }, handlers);
    for (const id of ['tab-reveal', 'tab-copy-path', 'tab-copy-name']) {
      assert.equal(byId(menu, id).enabled, !Object.keys(update).length);
      if (byId(menu, id).enabled) byId(menu, id).click();
    }
  }
  assert.deepEqual(handlers.calls.map(call => call[1]), ['tab-reveal', 'tab-copy-path', 'tab-copy-name']);
});

test('document actions also work for unnamed tabs but not during transitions', () => {
  const context = { tab: true, tabId: '12345678-1234-1234-1234-123456789abc' }, handlers = callbacks();
  const commands = ['tab-save', 'tab-save-as', 'tab-export', 'tab-print', 'tab-history'];
  for (const hasFile of [false, true]) for (const blocked of [false, true]) {
    const menu = contextMenuTemplate(params, { ...context, hasFile, blocked }, handlers);
    for (const command of commands) {
      assert.equal(byId(menu, command).enabled, !blocked);
      if (!blocked) byId(menu, command).click();
    }
  }
  assert.deepEqual(handlers.calls.map(call => call[1]), [...commands, ...commands]);
});

test('tab menus describe the clicked tab with close and keyboard accessible reorder actions', () => {
  const context = { tab: true, tabId: '12345678-1234-1234-1234-123456789abc', canMoveRight: true, canCloseOthers: true }, menu = contextMenuTemplate(params, context, callbacks());
  assert.equal(byId(menu, 'tab-close').enabled, true); assert.equal(byId(menu, 'tab-left').enabled, false); assert.equal(byId(menu, 'tab-close-right').enabled, true);
  assert.equal(menu.some(item => item.role === 'paste'), false);
});

test('selected-passage menu routes formatting, comments and AI without registering global shortcuts', () => {
  const handlers = callbacks(), menu = contextMenuTemplate(params, selected, handlers, { rewrite: 'Ctrl+Alt+R', correct: 'Ctrl+Alt+G' });
  for (const id of ['undo', 'redo', 'copy-format', 'paste-format', 'clear-format', 'add-comment', 'rewrite', 'correct', 'context-assistant']) {
    assert.equal(byId(menu, id).enabled, true, id); byId(menu, id).click();
  }
  assert.deepEqual(handlers.calls.map(call => call[1]), ['undo', 'redo', 'copy-format', 'paste-format', 'clear-format', 'add-comment', 'rewrite', 'correct', 'context-assistant']);
  assert.equal(byId(menu, 'complete'), undefined);
  assert.equal(byId(menu, 'rewrite').accelerator, 'Ctrl+Alt+R');
  assert.equal(byId(menu, 'correct').registerAccelerator, false);
  assert.equal(byId(menu, 'undo').accelerator, 'Ctrl+Z');
  assert.equal(byId(menu, 'undo').registerAccelerator, false);
  assert.equal(byId(menu, 'select-all').accelerator, 'Ctrl+A');
  assert.match(byId(menu, 'context-assistant').label, /selection/);
});

test('caret, empty format buffer, disabled AI, pending requests and previews change available actions', () => {
  const handlers = callbacks(), caret = contextMenuTemplate(params, { ...selected, hasSelection: false, hasTextSelection: false, canPasteFormatting: false }, handlers);
  assert.equal(byId(caret, 'complete').enabled, true);
  for (const id of ['rewrite', 'correct', 'add-comment', 'paste-format']) assert.equal(byId(caret, id).enabled, false, id);
  assert.equal(caret.find(item => item.role === 'copy').enabled, false);
  const off = contextMenuTemplate(params, { ...selected, aiEnabled: false }, handlers);
  assert.equal(byId(off, 'rewrite').enabled, false); assert.equal(byId(off, 'toggle-ai').checked, false);
  assert.equal(byId(off, 'copy-format').enabled, true);
  const waiting = contextMenuTemplate(params, { ...selected, blocked: true }, handlers);
  for (const id of ['rewrite', 'correct', 'paste-format', 'clear-format', 'undo']) assert.equal(byId(waiting, id).enabled, false, id);
  assert.equal(byId(waiting, 'stop-ai').enabled, true);
  const preview = contextMenuTemplate(params, { ...selected, hasSuggestion: true }, handlers);
  assert.equal(byId(preview, 'accept').enabled, true); assert.equal(byId(preview, 'dismiss').enabled, true);
});

test('ordinary inputs use native text undo and clipboard permissions without manuscript actions', () => {
  const menu = contextMenuTemplate({ ...params, editFlags: { canUndo: false, canCopy: false, canPaste: false } }, null, callbacks());
  assert.equal(menu.find(item => item.role === 'undo').enabled, false);
  assert.equal(menu.find(item => item.role === 'copy').enabled, false);
  assert.equal(menu.find(item => item.role === 'paste').enabled, false);
  assert.equal(menu.some(item => item.id), false);
  assert.equal(contextMenuTemplate({ ...params, isEditable: false }, null, callbacks()).find(item => item.role === 'paste').enabled, false);
  assert.deepEqual(editorMenuContext({ ...selected, privateBody: 'never forward', canRedo: 'yes' }), { editor: true, hasSelection: true, hasTextSelection: true, blocked: false, canUndo: true, canRedo: false, canCopyFormatting: true, canPasteFormatting: true, canSplitChapter: false, aiEnabled: true, hasSuggestion: false, hasImage: false, hasLink: false });
  assert.equal(editorMenuContext([]), null);
});

test('chapter division is available without AI only at a valid cursor and is blocked during requests', () => {
  const handlers = callbacks();
  const context = { ...selected, hasSelection: false, hasTextSelection: false, canSplitChapter: true, aiEnabled: false };
  const item = byId(contextMenuTemplate(params, context, handlers), 'split-chapter');
  assert.equal(item.label, 'Divide to new chapter here'); assert.equal(item.enabled, true);
  item.click(); assert.deepEqual(handlers.calls, [['command', 'split-chapter']]);
  for (const update of [{ canSplitChapter: false }, { blocked: true }]) {
    assert.equal(byId(contextMenuTemplate(params, { ...context, ...update }, handlers), 'split-chapter').enabled, false);
  }
});

test('spelling suggestions retain their original word and dictionary action before the new groups', () => {
  const handlers = callbacks(), menu = contextMenuTemplate({ ...params, misspelledWord: 'wrod', dictionarySuggestions: ['word', 'R&D', 'ward', 'wood', 'world', 'ignored'] }, selected, handlers);
  assert.deepEqual(menu.slice(0, 6).map(item => item.label), ['word', 'R&&D', 'ward', 'wood', 'world', 'Add to dictionary']);
  menu[1].click(); menu[5].click(); assert.deepEqual(handlers.calls, [['spelling', 'R&D'], ['dictionary', 'wrod']]);
  assert.equal(menu[6].type, 'separator'); assert.equal(menu[7].label, 'Undo');
});

test('an existing AI hint has its own actions after dictionary suggestions and before undo', () => {
  const handlers = callbacks(), grammarHint = { preview: 'R&D are → R&D is', reviewOnly: false };
  const menu = contextMenuTemplate({ ...params, misspelledWord: 'wrod', dictionarySuggestions: ['word'] }, { ...selected, grammarHint }, handlers);
  assert.deepEqual(menu.slice(0, 7).map(item => item.label || item.type), ['word', 'Add to dictionary', 'separator', 'AI grammar: R&&D are → R&&D is', 'Explain suggestion…', 'separator', 'Undo']);
  menu[0].click(); menu[3].click(); menu[4].click();
  assert.deepEqual(handlers.calls, [['spelling', 'word'], ['command', 'apply-grammar-hint'], ['command', 'review-grammar-hint']]);
  const review = contextMenuTemplate(params, { ...selected, grammarHint: { preview: 'A longer change…', reviewOnly: true } }, handlers);
  assert.match(review[0].label, /^Review AI grammar/); assert.equal(review[0].id, 'review-grammar-hint'); assert.equal(byId(review, 'apply-grammar-hint'), undefined);
  for (const context of [{ editor: false, grammarHint }, { ...selected, aiEnabled: false, grammarHint }, { ...selected, blocked: true, grammarHint }, { ...selected, grammarHint: { ...grammarHint, preview: 'fake\taction' } }]) {
    assert.ok(!contextMenuTemplate(params, context, handlers).some(item => item.id?.endsWith('grammar-hint')));
  }
});

test('local suggestions work with AI disabled and sanitize menu text', () => {
  const handlers = callbacks();
  const localHint = { category: 'spelling', previews: [{ preview: 'freind → friend', reviewOnly: false }, { preview: 'freind → fiend', reviewOnly: false }], canAdd: true };
  const menu = contextMenuTemplate(params, { ...selected, aiEnabled: false, localHint }, handlers);
  assert.equal(byId(menu, 'apply-local-hint-0').label, 'Local spelling: freind → friend');
  byId(menu, 'apply-local-hint-1').click(); byId(menu, 'add-local-word').click(); byId(menu, 'review-local-hint').click();
  assert.deepEqual(handlers.calls.map(call => call[1]), ['apply-local-hint-1', 'add-local-word', 'review-local-hint']);
  for (const context of [
    { ...selected, blocked: true, localHint },
    { ...selected, localHint: { ...localHint, category: 'other' } },
    { ...selected, localHint: { ...localHint, previews: [{ preview: 'unsafe\tmenu', reviewOnly: false }] } },
    { ...selected, localHint: { ...localHint, previews: Array(6).fill({ preview: 'x', reviewOnly: false }) } }
  ]) assert.equal(byId(contextMenuTemplate(params, context, handlers), 'add-local-word'), undefined);
});

test('Add to dictionary appears once and handles the selected grammar or spelling hint', () => {
  const native = { ...params, misspelledWord: 'freind' };
  for (const [localHint, expected] of [
    [{ category: 'spelling', canAdd: true, previews: [] }, 'add-local-word'],
    [{ category: 'grammar', scopeKind: 'pattern', previews: [] }, 'add-grammar-exception']
  ]) {
    const handlers = callbacks();
    const menu = contextMenuTemplate(native, { ...selected, localHint }, handlers);
    const actions = menu.filter(item => item.label === 'Add to dictionary');
    assert.equal(actions.length, 1);
    actions[0].click();
    assert.deepEqual(handlers.calls, [['command', expected]]);
  }
  const localHint = { category: 'grammar', previews: [] };
  assert.ok(!byId(contextMenuTemplate(params, { ...selected, localHint }, callbacks()), 'add-grammar-exception'));
});

function bridge(t, timeout = 1000) {
  const contents = new EventEmitter(), ipc = new EventEmitter(), sends = [], menus = [];
  contents.send = (channel, value) => sends.push({ channel, value });
  contents.session = { addWordToSpellCheckerDictionary() {} }; contents.replaceMisspelling = () => {};
  const window = { webContents: contents, isDestroyed: () => false };
  const dispose = installContextMenu(window, { ipcMain: ipc, Menu: { buildFromTemplate: template => ({ popup: options => menus.push({ template, options }) }) }, getPreferences: () => ({ hotkeys: { correct: 'Ctrl+Alt+G' } }), timeout });
  t.after(dispose);
  return { contents, ipc, sends, menus, window, dispose };
}

test('native gesture obtains fresh capabilities and replies/actions are tied to that window and request', async t => {
  const app = bridge(t); app.contents.emit('context-menu', {}, { ...params, selectionText: 'private text must stay in renderer' });
  const request = app.sends[0]; assert.equal(request.channel, 'editor-menu:request');
  assert.deepEqual(Object.keys(request.value).sort(), ['id', 'source', 'x', 'y']);
  app.ipc.emit('editor-menu:reply', { sender: new EventEmitter() }, { id: request.value.id, context: selected }); await settled(); assert.equal(app.menus.length, 0);
  app.ipc.emit('editor-menu:reply', { sender: app.contents }, { id: request.value.id, context: selected }); await settled();
  assert.equal(app.menus.length, 1); assert.equal(app.menus[0].options.window, app.window);
  byId(app.menus[0].template, 'paste-format').click();
  assert.deepEqual(app.sends.at(-1), { channel: 'editor-menu:action', value: { id: request.value.id, command: 'paste-format' } });
});

test('a newer gesture supersedes an unanswered one and rejects its late reply', async t => {
  const app = bridge(t); app.contents.emit('context-menu', {}, params); const first = app.sends[0].value.id;
  app.contents.emit('context-menu', {}, params); const second = app.sends[1].value.id;
  app.ipc.emit('editor-menu:reply', { sender: app.contents }, { id: first, context: selected }); await settled(); assert.equal(app.menus.length, 0);
  app.ipc.emit('editor-menu:reply', { sender: app.contents }, { id: second, context: null }); await settled();
  assert.equal(app.menus.length, 1); assert.equal(app.menus[0].template.some(item => item.id), false);
});

test('an unavailable renderer falls back to standard editing and a closed window cancels pending menus', async t => {
  const app = bridge(t, 15); app.contents.emit('context-menu', {}, params);
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(app.menus.length, 1);
  assert.equal(app.menus[0].template.some(item => item.id), false);
  app.contents.emit('context-menu', {}, params); app.contents.emit('destroyed'); await settled();
  assert.equal(app.menus.length, 1); assert.equal(app.ipc.listenerCount('editor-menu:reply'), 0);
});
