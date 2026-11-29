import test from 'node:test';
import assert from 'node:assert/strict';
import { grammarHints, documentGrammar } from '../src/local-grammar.js';
import { grammarScope, matchesGrammarException } from '../src/grammar-pattern.js';
import { grammarDismissal } from '../src/grammar-dismissal.js';
import { editorialSchema } from '../electron/editor-schema.mjs';

function deletion(text, at, rule = 'neural:$DELETE') {
  return { from: at, to: at + 5, category: 'grammar', original: text.slice(at, at + 5), replacement: '', rule, reason: '' };
}

test('identical deletion predictions only match their saved wording and occurrence', () => {
  const text = 'They have have finished. We have started.';
  const first = deletion(text, 10);
  const scope = grammarScope(text, first);
  assert.deepEqual(scope, { kind: 'phrase', example: 'They have have finished', offset: 10 });
  const index = new Map([[grammarDismissal(first).key, [scope]]]);
  assert.ok(matchesGrammarException(index, first, text));
  assert.ok(!matchesGrammarException(index, deletion(text, 5), text));
  assert.ok(!matchesGrammarException(index, deletion(text, text.lastIndexOf('have')), text));
  assert.ok(matchesGrammarException(index, { ...first, rule: 'other' }, text));
  const extended = 'They have have finishedness.';
  assert.ok(!matchesGrammarException(index, deletion(extended, 10), extended));
});

test('pattern IDs and triggering words distinguish identical edits with different grammar', () => {
  const text = 'They is ready. We is waiting. There is many ways.';
  const [they, we, there] = grammarHints(text);
  const scope = grammarScope(text, they);
  assert.equal(scope.example, 'They is');
  const index = new Map([[grammarDismissal(they).key, [scope]]]);
  assert.ok(matchesGrammarException(index, we, text));
  assert.ok(!matchesGrammarException(index, there, text));
  const wrapped = editorialSchema.node('doc', null, editorialSchema.node('paragraph', null, editorialSchema.text(text)));
  assert.equal(documentGrammar(wrapped)[2].scope.example, 'There is many');
});

test('phrase fallback respects sentence boundaries, punctuation, inline objects and UTF-16', () => {
  const text = 'First word. 🙂 I have already waited\uFFFCother text.';
  const hint = deletion(text, text.indexOf('have'));
  const scope = grammarScope(text, hint);
  assert.equal(scope.example, 'I have already waited');
  assert.equal(scope.offset, 2);
  assert.equal(grammarScope('have ', deletion('have ', 0)), null);
});
