import test from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from '@tiptap/pm/model';
import { findTextMatches, findManuscriptMatches, replaceManuscriptMatches, matchesTextRange } from '../src/search.js';
import { textSubstitution, typingReplacement } from '../src/typing.js';
import { searchSettings } from '../src/settings-catalog.js';
import preferences from '../electron/preferences.cjs';

const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} }, marks: { bold: {}, italic: {} } });
const bold = schema.marks.bold.create();
const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('cat ', [bold]), schema.text('cot cat')])]);

test('optional wildcard and formatting searches agree with range validation', () => {
  const options = { wildcard: true, format: 'bold' };
  const matches = findTextMatches(doc, 'c?t', Infinity, options);
  assert.deepEqual(matches, [{ from: 1, to: 4 }]);
  assert.equal(matchesTextRange(doc, 1, 4, 'c?t', options), true);
  assert.equal(matchesTextRange(doc, 5, 8, 'c?t', options), false);
  assert.equal(findTextMatches(doc, 'c?t').length, 0);
  assert.equal(findTextMatches(doc, 'c?t', Infinity, { wildcard: true }).length, 3);
  const project = { chapters: [{ id: 'one', title: 'One', content: doc.toJSON() }] };
  const result = findManuscriptMatches(project, 'c?t', { ...options, schema });
  const changed = replaceManuscriptMatches(project, result, 'fox', { schema });
  assert.equal(schema.nodeFromJSON(changed.project.chapters[0].content).textContent, 'fox cot cat');
  assert.equal(findManuscriptMatches(project, 'c?t', { wildcard: true, schema }).length, 3, 'cache respects changed search options');
});

test('local text substitutions match boundaries and only fire on typed spaces', () => {
  const rules = [{ from: 'brb', to: 'be right back' }, { from: 'b', to: 'bee' }];
  assert.deepEqual(textSubstitution('say brb', ' ', rules), { remove: 3, text: 'be right back ' });
  assert.equal(textSubstitution('cyberbrb', ' ', rules), null);
  assert.equal(textSubstitution('say brb', '.', rules), null);
  assert.equal(textSubstitution('say BRB', ' ', rules), null);
  assert.equal(textSubstitution('\ufffc', ' ', [{ from: '\ufffc', to: 'oops' }]), null);
  assert.deepEqual(preferences.validateSettings({ substitutions: rules }).substitutions, rules);
  assert.throws(() => preferences.validateSettings({ substitutions: [{ from: 'two words', to: 'x' }] }));
  assert.throws(() => preferences.validateSettings({ substitutions: [rules[0], rules[0]] }));
});

test('each typing replacement can be enabled and found independently', () => {
  const cases = [
    ['smartQuotes', 'apostrophes', 'don', "'", { remove: 0, text: '’' }],
    ['smartEllipses', '...', 'Wait..', '.', { remove: 2, text: '…' }],
    ['smartEmDashes', '---', 'word--', '-', { remove: 2, text: '—' }],
    ['smartEnDashes', 'en dash', '10-', '-', { remove: 1, text: '–' }],
    ['smartFractions', '1/2', 'Add 1/2', ' ', { remove: 3, text: '½ ' }]
  ];
  for (const [id, query, before, key, expected] of cases) {
    assert.equal(preferences.defaults[id], false);
    assert.equal(typingReplacement(before, key, preferences.defaults), null);
    assert.deepEqual(typingReplacement(before, key, { [id]: true }), expected);
    assert.equal(searchSettings(query)[0].id, id);
    assert.deepEqual(preferences.validateSettings({ [id]: true }), { [id]: true });
    assert.throws(() => preferences.validateSettings({ [id]: 'yes' }));
  }
  const quotes = { smartQuotes: true };
  assert.deepEqual(typingReplacement(' ', '"', quotes), { remove: 0, text: '“' });
  assert.deepEqual(typingReplacement('said', '"', quotes), { remove: 0, text: '”' });
  assert.deepEqual(typingReplacement('(', "'", quotes), { remove: 0, text: '‘' });
  assert.equal(typingReplacement('Wait..', '.', quotes), null);
  assert.equal(typingReplacement('word-', '-', { smartEmDashes: true }), null);
  const dashes = { smartEmDashes: true, smartEnDashes: true };
  assert.deepEqual(typingReplacement('10–', '-', dashes, true), { remove: 1, text: '—' });
  assert.equal(typingReplacement('10–', '-', dashes), null);
  assert.equal(typingReplacement('10–', '-', { smartEnDashes: true }, true), null);
});

test('common fractions require a standalone shortcut followed by a space', () => {
  const prefs = { smartFractions: true };
  assert.deepEqual(typingReplacement('1/4', ' ', prefs), { remove: 3, text: '¼ ' });
  assert.deepEqual(typingReplacement('Add (3/4', ' ', prefs), { remove: 3, text: '¾ ' });
  for (const text of ['11/2', 'item1/4', '2026/1/2', '1/2/3', '1/20', '5/4']) {
    assert.equal(typingReplacement(text, ' ', prefs), null);
  }
  assert.equal(typingReplacement('1/', '2', prefs), null);
});

test('the legacy switch supplies only missing choices for its original three rules', () => {
  const { defaults, mergeSettings, validateSettings } = preferences;
  for (const enabled of [true, false]) {
    const saved = mergeSettings(defaults, { smartPunctuation: enabled, showFormattingMarks: true });
    assert.equal(saved.smartQuotes, enabled);
    assert.equal(saved.smartEllipses, enabled);
    assert.equal(saved.smartEmDashes, enabled);
    assert.equal(saved.smartEnDashes, false);
    assert.equal(saved.smartFractions, false);
    assert.equal(saved.showFormattingMarks, true);
    assert.ok(!Object.hasOwn(saved, 'smartPunctuation'));
  }
  const mixed = mergeSettings(defaults, { smartPunctuation: true, smartEmDashes: false });
  const restored = mergeSettings(defaults, mergeSettings(mixed, { smartQuotes: false }));
  assert.deepEqual([restored.smartQuotes, restored.smartEmDashes, restored.smartEllipses], [false, false, true]);
  assert.throws(() => validateSettings({ smartPunctuation: 'yes' }));
});
