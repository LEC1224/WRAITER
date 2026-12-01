const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const FALLBACK_FONTS = ['Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Palatino Linotype', 'Segoe UI', 'Times New Roman', 'Verdana'];
function normalizeFonts(values) {
  return [...new Set(values.map(value => String(value).trim()).filter(value => value && value.length < 200 && !value.startsWith('@') && !/[\x00-\x1f]/.test(value)))].sort((a, b) => a.localeCompare(b));
}
async function listFonts() {
  try {
    if (process.platform === 'win32') {
      const script = "Add-Type -AssemblyName System.Drawing; $wraiterFonts = New-Object System.Drawing.Text.InstalledFontCollection; @($wraiterFonts.Families | ForEach-Object { $_.Name }) | ConvertTo-Json -Compress; $wraiterFonts.Dispose()";
      const result = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 20000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
      const parsed = JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
      return normalizeFonts(Array.isArray(parsed) ? parsed : [parsed]);
    }
    if (process.platform === 'darwin') {
      const script = "ObjC.import('AppKit'); JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))";
      const { stdout } = await execute('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { timeout: 10000, maxBuffer: 2 * 1024 * 1024 });
      return normalizeFonts(JSON.parse(stdout));
    }
    const result = await execute('fc-list', ['--format', '%{family}\n'], { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
    return normalizeFonts(result.stdout.split(/[\r\n,]+/));
  } catch { return FALLBACK_FONTS; }
}
function spellLanguage(language, available) {
  if (typeof language !== 'string' || !/^[a-z]{2,3}(?:-[a-zA-Z]{2,8}){0,2}$/.test(language)) throw new Error('Choose a valid document language.');
  const exact = available.find(value => value.toLowerCase() === language.toLowerCase());
  if (exact) return exact;
  const base = language.split('-')[0];
  return available.find(value => value.toLowerCase() === base) || null;
}
const { insertGroups } = require('../src/document-commands.js');
const { settingsSections } = require('../src/settings-catalog.js');

function menuTemplate(send, close, shortcuts = {}, recent = [], prefs = {}, reviewState = {}, platform = process.platform) {
  const mac = platform === 'darwin';
  // Native document commands own their accelerators. Editor/AI shortcuts stay in the renderer.
  const nativeKeys = { 'writing-menu': 'commands', new: 'new', open: 'open', save: 'save', 'save-copy': 'saveCopy', find: 'find', replace: 'replace', 'find-next': 'findNext', 'find-previous': 'findPrevious', 'go-paragraph': 'goParagraph', 'edit-link': 'insertLink', 'zoom-in': 'zoomIn', 'zoom-out': 'zoomOut', 'zoom-reset': 'zoomReset', focus: 'focus', snapshot: 'snapshot', 'settings-general': 'preferences', 'close-tab': 'closeTab', 'next-tab': 'nextTab', 'previous-tab': 'previousTab' };
  const item = (label, command) => ({ label, accelerator: nativeKeys[command] ? shortcuts[nativeKeys[command]]?.replace(/\bMeta\b/g, mac ? 'Command' : 'Super') || undefined : undefined, registerAccelerator: true, click: () => send(command) });
  const documentTool = (label, command) => ({ ...item(label, command), enabled: !reviewState.blocked });
  const separator = { type: 'separator' };
  const numberingMenu = { label: 'Text numbering', submenu: ['Row', 'Page', 'Paragraph'].map(label => ({
    label: `${label} numbers`, type: 'checkbox', checked: Boolean(prefs[`show${label}Numbers`]), click: () => send(`toggle-${label.toLowerCase()}-numbers`)
  })) };
  const spellingMenu = { label: 'Spelling and grammar', submenu: [
    item('Spelling and grammar settings…', 'settings-grammar'),
    item('Dictionary…', 'personal-dictionary'),
    { label: 'Highlight spelling mistakes', type: 'checkbox', checked: prefs.spellcheck !== false, click: () => send('toggle-spellcheck') },
    separator,
    item('&Proofread…', 'proofread'), item('Local grammar review…', 'local-grammar'), item('Correct selected text', 'correct'),
    separator, item('Language and dictionaries…', 'settings-language'),
    { ...item('Proofreading connection and model…', 'proofreading-connection') }
  ] };
  const recentMenu = { label: 'Open &recent', submenu: [
    ...(recent.length ? recent.map(target => ({ label: target.replace(/&/g, '&&'), click: () => send(`open-recent:${target}`) })) : [{ label: 'No recent projects', enabled: false }]),
    separator, item('Browse recent projects…', 'recent'), { ...item('Clear recent list', 'clear-recents'), enabled: recent.length > 0 }
  ] };
  const insertMenu = [];
  for (const group of insertGroups) {
    if (insertMenu.length) insertMenu.push(separator);
    const entries = group.items.map(([label, command]) => documentTool(label, command));
    if (group.label) insertMenu.push({ label: group.label, submenu: entries });
    else insertMenu.push(...entries);
  }
  const settingsMenu = [];
  let previousGroup;
  for (const { id, label, group } of settingsSections) {
    if (previousGroup && previousGroup !== group) settingsMenu.push(separator);
    const entry = item(label + '…', 'settings-' + id);
    if (mac && id === 'general') entry.accelerator = undefined;
    settingsMenu.push(entry);
    previousGroup = group;
  }
  const assistanceMenu = { label: 'Writing assistance', submenu: [
    item('Suggest / rephrase selection', 'complete'), item('Rephrase selected text', 'rewrite'),
    item('Accept suggestion', 'accept'), item('Dismiss suggestion', 'dismiss'), separator,
    { ...item('Enable AI', 'toggle-ai'), type: 'checkbox', checked: !!prefs.enabled },
    { ...item('Automatic suggestions', 'toggle-continuous'), type: 'checkbox', checked: !!prefs.continuous }
  ] };
  const menu = [
    ...(mac ? [{ label: 'WRAITER', submenu: [item('About WRAITER', 'about'), separator,
      item('Settings…', 'settings-general'), separator, { role: 'services' }, separator,
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, separator, { role: 'quit' }] }] : []),
    { label: '&File', submenu: [item('&New manuscript', 'new'), item('&Open…', 'open'), recentMenu, separator, item('&Save', 'save'), item('Save &as…', 'save-copy'), item('Refresh from disk', 'refresh-file'), item('Locate file…', 'locate-file'), item('&Export…', 'export'), item('Page setup…', 'page-setup'), { label: '&Print preview…', accelerator: 'CommandOrControl+P', click: () => send('print') }, separator, item('Close project tab', 'close-tab'), item(mac ? 'Show in Finder' : platform === 'win32' ? 'Show in File Explorer' : 'Show in file manager', 'reveal'), ...(mac ? [] : [separator, { label: 'E&xit', click: close }])] },
    { label: '&Edit', submenu: [
      item('&Undo', 'undo'), item('&Redo', 'redo'), separator,
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, item('Select &all', 'select-all'), separator,
      item('Copy formatting', 'copy-format'), item('Paste formatting', 'paste-format'), separator,
      item('&Find…', 'find'), item('&Replace…', 'replace'), item('Find next', 'find-next'),
      item('Find previous', 'find-previous'), item('&Go to paragraph…', 'go-paragraph')
    ] },
    { label: '&Insert', submenu: insertMenu },
    { label: '&View', submenu: [item('Focus mode', 'focus', 'F11'), item('Chapter outline', 'toggle-outline'), item('Writing assistant', 'toggle-assistant'), item('Comments', 'comments'), item('Continuous / divided pages', 'page-view'), numberingMenu, separator, item('Next project tab', 'next-tab'), item('Previous project tab', 'previous-tab'), separator, item('Revision history', 'history'), item('Create version checkpoint', 'snapshot'), separator, item('Actual document size', 'zoom-reset'), item('Zoom document in', 'zoom-in'), item('Zoom document out', 'zoom-out'), separator, { role: 'togglefullscreen', accelerator: '' }] },
    { label: '&Tools', submenu: [spellingMenu, assistanceMenu,
      { label: 'Track changes', submenu: [{ label: 'Record text edits', type: 'checkbox', checked: !!reviewState.tracking, enabled: !reviewState.blocked, click: () => send('toggle-tracking') }, documentTool('Review recorded edits…', 'review-changes')] },
      documentTool('Paragraph layout…', 'paragraph-layout'), separator,
      item('&Thesaurus…', 'thesaurus'), item('&Word count and statistics…', 'statistics')
    ] },
    { label: '&Settings', submenu: settingsMenu },
    { label: '&Help', submenu: [item('Find a command…', 'writing-menu'), separator, item('Set up AI…', 'setup'), item('Writing tutorial…', 'tutorial'), item('Privacy and AI data…', 'privacy'), item('Report an AI concern…', 'report-ai'), ...(mac ? [] : [item('About WRAITER', 'about')])] }
  ];
  if (mac) {
    // Ampersands mark menu mnemonics on Windows and Linux. Preserve a literal
    // ampersand in recent filenames, where it is escaped as a doubled one.
    function macItem(entry) {
      return { ...entry,
        ...(entry.label && { label: entry.label.replace(/&&|&/g, match => match === '&&' ? '&' : '') }),
        ...(entry.submenu && { submenu: entry.submenu.map(macItem) }) };
    }
    return menu.map(macItem);
  }
  return menu;
}
module.exports = { listFonts, normalizeFonts, spellLanguage, menuTemplate };
