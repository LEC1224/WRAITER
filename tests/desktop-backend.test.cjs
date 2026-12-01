const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { GitHistory, contentFingerprint, gitEnvironment } = require('../electron/git-history.cjs');
const { defaults, DEFAULT_HOTKEYS, validateSettings, resolveTask, keySlot, mergeSettings } = require('../electron/preferences.cjs');
const { spellLanguage, normalizeFonts, menuTemplate } = require('../electron/desktop.cjs');

function draft(id = 'alpha', text = 'An author’s beginning. Åäö.') {
  return { format: 'wraiter', version: 1, id, title: 'Test manuscript', language: 'en-GB', chapters: [{ id: 'chapter', title: 'First chapter', status: 'Draft', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { fontFamily: 'Cambria', fontSize: '20px' } }] }] }] } }], references: [], notes: 'Author notes', snapshots: [], updatedAt: '2026-09-12T00:00:00Z' };
}
async function temporary(t) {
  const parent = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(parent, 'wraiter-desktop-test-'));
  t.after(async () => {
    const resolved = await fs.realpath(directory);
    assert.equal(path.dirname(resolved), parent); assert.ok(path.basename(resolved).startsWith('wraiter-desktop-test-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return directory;
}
test('task model profiles, credentials, and hotkeys persist independently', () => {
  const first = mergeSettings(defaults, { taskProfiles: { continue: { provider: 'codex', model: 'author-model' }, correct: { provider: 'compatible', baseUrl: 'https://one.example/v1', model: 'small' } }, hotkeys: { complete: 'Ctrl+Space', save: 'Ctrl+Alt+S' } });
  const second = mergeSettings(first, { taskProfiles: { correct: { model: 'cheaper' } }, hotkeys: { acceptWord: 'Ctrl+ArrowRight' } });
  assert.equal(resolveTask(second, 'continue').model, 'author-model');
  assert.equal(resolveTask(second, 'correct').model, 'cheaper');
  assert.equal(resolveTask(second, 'correct').provider, 'compatible');
  assert.equal(second.hotkeys.complete, 'Ctrl+Space');
  assert.equal(second.hotkeys.save, 'Ctrl+Alt+S');
  assert.equal(second.hotkeys.new, DEFAULT_HOTKEYS.new);
  const key = keySlot(resolveTask(second, 'correct'));
  assert.notEqual(key, keySlot({ ...resolveTask(second, 'correct'), baseUrl: 'https://two.example/v1' }));
  assert.equal(key, keySlot({ ...resolveTask(second, 'correct'), baseUrl: ' https://one.example/v1/ ' }));
  assert.throws(() => resolveTask(second, 'unknown'), /Unknown/);
});
test('native Insert and Tools route inserts and preserve current recording state', () => {
  const sent = [], menu = menuTemplate(command => sent.push(command), () => {}, {}, [], {}, { tracking: true, blocked: false }, 'win32');
  const tools = menu.find(item => item.label === '&Tools').submenu;
  const tracking = tools.find(item => item.label === 'Track changes').submenu;
  assert.equal(tracking[0].type, 'checkbox'); assert.equal(tracking[0].checked, true);
  tracking[0].click(); tracking[1].click();
  const insert = menu.find(item => item.label === '&Insert').submenu;
  const notes = insert.find(item => item.label === 'Footnotes and endnotes').submenu;
  for (const note of notes) note.click();
  tools.find(item => item.label === 'Paragraph layout…').click(); insert.find(item => item.label === 'Tab character').click();
  assert.deepEqual(sent, ['toggle-tracking', 'review-changes', 'insert-footnote', 'insert-endnote', 'document-notes', 'paragraph-layout', 'insert-tab']);
});
test('settings reject malformed task profiles, languages, and out-of-range AI knobs', () => {
  for (const settings of [{ taskProfiles: [] }, { taskProfiles: { __bad: {} } }, { taskProfiles: { correct: { provider: 'other' } } }, { hotkeys: { badAction: 'Q' } }, { fontSize: Infinity }, { nativeLanguage: '<script>' }, { contextWords: 0 }, { tokenCap: 100000 }, { allowReasoning: 'yes' }]) assert.throws(() => validateSettings(settings), /invalid|unknown/i);
  assert.equal(validateSettings({ nativeLanguage: '', predictionWords: 500, ollamaMode: 'guided' }).predictionWords, 500);
});

test('the Go to paragraph default preserves an existing Ctrl+G assignment', () => {
  const migrated = mergeSettings(defaults, { hotkeys: { complete: 'Ctrl+G' } });
  assert.equal(migrated.hotkeys.complete, 'Ctrl+G');
  assert.equal(migrated.hotkeys.goParagraph, '');
  assert.equal(mergeSettings(migrated, { theme: 'dark' }).hotkeys.goParagraph, '');
  const assigned = mergeSettings(migrated, { hotkeys: { goParagraph: 'Ctrl+Alt+J' } });
  assert.equal(assigned.hotkeys.complete, 'Ctrl+G');
  assert.equal(assigned.hotkeys.goParagraph, 'Ctrl+Alt+J');
});
test('suggestion targets have independent defaults and survive partial settings updates', () => {
  const migrated = mergeSettings(defaults, { predictionWords: 60 });
  assert.equal(migrated.translationSuggestions, 3);
  assert.equal(migrated.correctionSuggestions, 1);
  assert.equal(migrated.rephraseSuggestions, 3);
  const first = mergeSettings(migrated, { translationSuggestions: 4, correctionSuggestions: 2, rephraseSuggestions: 5 });
  const second = mergeSettings(first, { translationSuggestions: 8, theme: 'dark' });
  assert.equal(second.translationSuggestions, 8);
  assert.equal(second.correctionSuggestions, 2);
  assert.equal(second.rephraseSuggestions, 5);
  assert.equal(second.predictionWords, 60);
  assert.equal(resolveTask(second, 'correct').correctionSuggestions, 2);
  assert.equal(resolveTask(second, 'rewrite').rephraseSuggestions, 5);
});
test('suggestion settings accept only whole targets from one through eight', () => {
  for (const field of ['translationSuggestions', 'correctionSuggestions', 'rephraseSuggestions']) {
    for (const value of [1, 3, 8]) assert.equal(validateSettings({ [field]: value })[field], value);
    for (const value of [0, 9, -1, 1.5, '3', '', null, true, NaN, Infinity]) assert.throws(() => validateSettings({ [field]: value }), /invalid|whole numbers/i);
  }
});
test('native menu owns document hotkeys and leaves editor AI shortcuts to renderer', () => {
  const sent = []; let closed = false;
  const menu = menuTemplate(command => sent.push(command), () => { closed = true; }, { ...require('../src/keyboard-defaults.js').defaultHotkeys(false), save: 'Ctrl+Alt+W' }, [], {}, {}, 'win32');
  assert.deepEqual(menu.map(item => item.label), ['&File', '&Edit', '&Insert', '&View', '&Tools', '&Settings', '&Help']);
  const items = menu.flatMap(item => item.submenu);
  const save = items.find(item => item.label === '&Save');
  assert.equal(save.accelerator, 'Ctrl+Alt+W'); save.click(); assert.deepEqual(sent, ['save']);
  const ai = items.find(item => item.label === 'Writing assistance').submenu;
  assert.equal(ai.find(item => item.label === 'Suggest / rephrase selection').accelerator, undefined);
  const drawer = items.find(item => item.label === 'Find a command…');
  assert.equal(drawer.accelerator, 'Ctrl+Shift+P');
  const tools = menu.find(item => item.label === '&Tools').submenu;
  const grammar = tools.find(item => item.label === 'Spelling and grammar').submenu;
  grammar.find(item => item.label === '&Proofread…').click(); assert.deepEqual(sent, ['save', 'proofread']);
  const spelling = grammar.find(item => item.label === 'Highlight spelling mistakes'); assert.equal(spelling.checked, true); spelling.click(); assert.equal(sent.at(-1), 'toggle-spellcheck');
  grammar.find(item => item.label === 'Spelling and grammar settings…').click(); assert.equal(sent.at(-1), 'settings-grammar');
  items.find(item => item.label === 'E&xit').click(); assert.equal(closed, true);
});
test('spell dictionaries use exact regional matches and safe base fallback', () => {
  assert.equal(spellLanguage('en-GB', ['en-US', 'en-GB', 'sv']), 'en-GB');
  assert.equal(spellLanguage('sv-SE', ['en-US', 'sv']), 'sv');
  assert.equal(spellLanguage('fr-FR', ['en-US', 'sv']), null);
  assert.throws(() => spellLanguage('../evil', []), /language/);
  assert.deepEqual(normalizeFonts([' Georgia ', 'Georgia', '@Vertical', 'Arial', 'Bad\nFont']), ['Arial', 'Georgia']);
});
test('Git history preserves meaningful versions and formatting without touching manuscript directories', async t => {
  const directory = await temporary(t); const history = new GitHistory(path.join(directory, 'app-data'));
  const manuscript = path.join(directory, 'author'); await fs.mkdir(manuscript);
  const first = draft(); const actualFile = path.join(manuscript, 'Book.wraiter'); await fs.writeFile(actualFile, JSON.stringify(first));
  await history.record(first, 'First save');
  const timestampOnly = { ...first, updatedAt: '2026-09-12T01:00:00Z' };
  assert.equal(contentFingerprint(first), contentFingerprint(timestampOnly));
  assert.equal((await history.record(timestampOnly, 'Autosave')).committed, false);
  const second = draft('alpha', 'A corrected sentence.'); await history.record(second, 'Second save');
  await history.record(second, 'Before a major rewrite', true);
  const listing = await history.list(first.id);
  assert.equal(listing.available, true); assert.equal(listing.entries.length, 3);
  assert.equal(listing.entries[0].message, 'Before a major rewrite');
  assert.deepEqual(await history.revision(first.id, listing.entries.at(-1).revision), first);
  assert.deepEqual(JSON.parse(await fs.readFile(actualFile, 'utf8')), first);
  await assert.rejects(fs.stat(path.join(manuscript, '.git')), { code: 'ENOENT' });
  const restarted = new GitHistory(path.join(directory, 'app-data'));
  assert.equal((await restarted.record(second, 'Reopened')).committed, false);
  await assert.rejects(history.revision(first.id, 'HEAD; echo unsafe'), /Invalid Git revision/);
});
test('Git checkpoints flush the latest edit and isolate manuscript identifiers', async t => {
  const directory = await temporary(t); const history = new GitHistory(directory, { debounce: 60000 });
  history.schedule(draft('one', 'old')); history.schedule(draft('one', 'latest'));
  const listing = await history.list('one');
  assert.equal(listing.entries.length, 1);
  assert.deepEqual(await history.revision('one', listing.entries[0].revision), draft('one', 'latest'));
  await history.record(draft('two', 'different'), 'Another manuscript');
  assert.notEqual(history.repository('one'), history.repository('two'));
  assert.equal((await history.list('two')).entries.length, 1);
  await assert.rejects(history.revision('two', listing.entries[0].revision));
});
test('checkpoint flushes keep the captured document and preserve edits arriving for another tab', async t => {
  const directory = await temporary(t), history = new GitHistory(directory, { debounce: 60000 });
  const first = draft('one'), second = draft('two'), { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: paused, resolve: resume } = Promise.withResolvers();
  const initialize = history.initialize.bind(history);
  t.mock.method(history, 'initialize', async id => {
    if (id === first.id) { start(); await paused; }
    return initialize(id);
  });
  history.schedule(first); history.schedule(second);
  const flushing = history.flush();
  await started;
  first.notes = 'Changed after the checkpoint was queued.';
  second.notes = 'New notes while the other tab is flushing.';
  history.schedule(second);
  resume(); await flushing;
  const firstList = await history.list(first.id), secondList = await history.list(second.id);
  assert.equal(firstList.entries.length, 1);
  assert.equal((await history.revision(first.id, firstList.headRevision)).notes, 'Author notes');
  assert.equal(secondList.entries.length, 2);
  assert.equal((await history.revision(second.id, secondList.headRevision)).notes, second.notes);
});
test('missing Git reports a useful status without changing source or recovery', async t => {
  const directory = await temporary(t); const history = new GitHistory(directory, { executable: 'wraiter-nonexistent-git-test' });
  const result = await history.list('new'); assert.equal(result.available, false); assert.match(result.error, /Git is not installed/);
  const environment = gitEnvironment(directory); assert.equal(environment.GIT_TERMINAL_PROMPT, '0'); assert.equal(environment.GIT_CONFIG_NOSYSTEM, '1'); assert.equal(environment.GIT_DIR, undefined);
});

test('the Mac application menu owns Settings and preserves literal ampersands in recent filenames', () => {
  const { defaultHotkeys } = require('../src/keyboard-defaults.js');
  const sent = [];
  const menu = menuTemplate(command => sent.push(command), () => {}, defaultHotkeys(true), ['/Users/test/Sun & Moon.wraiter'], {}, {}, 'darwin');
  assert.equal(menu[0].label, 'WRAITER');
  assert.ok(menu[0].submenu.some(item => item.role === 'quit'));
  const commands = menu.flatMap(group => group.submenu);
  const settings = commands.filter(item => item.accelerator === 'Command+,');
  assert.equal(settings.length, 1);
  settings[0].click();
  assert.equal(sent.pop(), 'settings-general');
  const recent = menu.find(group => group.label === 'File').submenu.find(item => item.label === 'Open recent');
  assert.equal(recent.submenu[0].label, '/Users/test/Sun & Moon.wraiter');
});
