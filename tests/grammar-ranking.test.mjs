import assert from 'node:assert/strict';
import test from 'node:test';
import { rankedGrammarHints } from '../src/grammar-ranking.js';

test('groups equivalent fixes and ranks competing English proposals using measured edit quality', () => {
  const text = 'She walk away.';
  const hint = { from: 4, to: 8, original: 'walk', category: 'grammar', confidence: .95 };
  const lt = { ...hint, replacement: 'walked', rule: 'lt:OTHER' };
  const neural = { ...hint, replacement: 'walks', rule: 'neural:$TRANSFORM_VERB_VB_VBZ' };
  const [best] = rankedGrammarHints([lt, neural], text, 'en-US');
  assert.equal(best.hint.replacement, 'walks');
  const house = { ...neural, rule: 'wraiter:subject', pattern: 'singular-subject', from: 0, original: 'She walk', replacement: 'She walks' };
  const [group] = rankedGrammarHints([lt, neural, house], text, 'en-GB');
  assert.equal(group.hint, house);
  assert.equal(group.sources.size, 2);
});

test('unsupported auxiliary deletions stay in review, independent confirmation upgrades an edit', () => {
  const text = 'It has a handle.';
  const hint = { from: 3, to: 7, original: 'has ', replacement: '', category: 'grammar', confidence: .99, rule: 'neural:$DELETE' };
  assert.ok(rankedGrammarHints([hint], text, 'en-US')[0].reviewOnly);
  assert.ok(!rankedGrammarHints([hint, { ...hint, rule: 'lt:SPECIFIC' }], text, 'en-US')[0].reviewOnly);
  const neutral = { ...hint, rule: 'wraiter:perfect-agreement', requiresChoice: true, replacement: null };
  assert.equal(rankedGrammarHints([hint, neutral], text, 'en-US')[0].hint, neutral);
});
