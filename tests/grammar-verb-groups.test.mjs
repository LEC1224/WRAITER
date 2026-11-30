import assert from 'node:assert/strict';
import test from 'node:test';
import { grammarHints } from '../src/local-grammar-rules.js';
import { grammarVoiceFilter } from '../src/grammar-voice.js';
import { protectedHaveEdit } from '../src/grammar-verb-groups.js';

test('duplicated auxiliaries in a single verb group differ from two clauses', () => {
  for (const text of ['They have have finished.', 'She has has already gone.', 'I know that they have have left.',
    'The lamps have have gone out.', 'The bells were were ringing.']) {
    const h = grammarHints(text).find(h => h.rule === 'wraiter:repeated-auxiliary');
    assert.ok(h, text);
    assert.equal(h.replacement, '');
    assert.match(text.slice(h.evidence.from, h.evidence.to), /have have|has has|were were/u);
    assert.ok(!protectedHaveEdit(text, h));
  }
  for (const text of ['The tools I have have served me well.', 'The books which we still have have survived.',
    'The only friends that Maya and I have have gone.', 'All the notes that the editors have have vanished.',
    'The notes my friends have have survived.']) {
    const at = text.lastIndexOf('have');
    const hint = { from: at, to: at + 4, original: 'have', replacement: '', category: 'grammar', rule: 'another' };
    assert.ok(protectedHaveEdit(text, hint), text);
    assert.equal(grammarVoiceFilter(text)(hint), false);
    assert.ok(!grammarHints(text).some(h => h.rule === 'wraiter:repeated-auxiliary'));
  }
});

test('agreement can be certain while the timeline remains a choice', () => {
  const text = '🙂 By morning, dread have already started to set in.';
  const [hint] = grammarHints(text);
  assert.equal(text.slice(hint.from, hint.to), 'have already started');
  assert.equal(hint.replacement, null);
  assert.equal(hint.requiresChoice, true);
  assert.deepEqual(hint.alternatives, ['has already started', 'had already started', 'already started']);
  assert.deepEqual(grammarHints('Dread have grown.')[0].alternatives, ['has grown', 'had grown']);
  assert.deepEqual(grammarHints('Dread have not faded.')[0].alternatives, ['has not faded', 'had not faded']);
  for (const valid of ['Both fear and dread have grown.', 'The first signs of dread have faded.',
    'I demand that dread have vanished before I return.', 'The rain has stopped.', 'Dread. Have started again.',
    'The doubts, concerns, dread have all faded.']) {
    assert.ok(!grammarHints(valid).some(h => h.requiresChoice), valid);
  }
  const quoted = '“Dread have grown,” the ferryman said.';
  assert.equal(grammarVoiceFilter(quoted)(grammarHints(quoted)[0]), false);
});

test('the two auxiliary problems in the same sentence remain independently actionable', () => {
  const text = 'That morning, dread have started have to cloud his thoughts.';
  const hints = grammarHints(text);
  assert.deepEqual(hints.map(h => [text.slice(h.from, h.to), h.replacement]), [['have started', null], ['have ', '']]);
  assert.notEqual(hints[0].pattern, hints[1].pattern);
  for (const valid of ['The projects we have started have to succeed.', 'The fires I started have to be contained.']) {
    assert.ok(!grammarHints(valid).some(h => h.rule === 'wraiter:interrupted-infinitive'), valid);
  }
});
