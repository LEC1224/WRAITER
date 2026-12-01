const { randomUUID } = require('node:crypto');

const { editorMenuContext, contextMenuTemplate } = require('../src/editor-context-menu.js');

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
    Menu.buildFromTemplate(contextMenuTemplate({ ...params, platform: process.platform }, context, {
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
