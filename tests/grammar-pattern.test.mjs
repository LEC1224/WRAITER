import test from 'node:test';
import assert from 'node:assert/strict';
import { grammarHints } from '../src/local-grammar-rules.js';
import { generateGrammarCandidates, learnedConstruction } from '../src/grammar-model.js';
import { grammarPatternId, grammarScope, recoverPattern } from '../src/grammar-pattern.js';

function deletion(text, target = 'have', at = text.indexOf(target)) {
  return { from: at, to: at + target.length, category: 'grammar', original: target, replacement: '', rule: 'neural:$DELETE', reason: '' };
}

test('one named exception spans verbs, subjects, modifiers and inflections of the same construction', () => {
  const id = text => grammarScope(text, grammarHints(text)[0]).id;
  for (const subject of ['I', 'She', 'They']) {
    for (const past of ['went', 'saw', 'ate', 'took']) {
      for (const modifier of ['', 'not ']) assert.equal(id(subject + ' did ' + modifier + past + ' home.'), 'did-base');
    }
  }
  assert.equal(id('They have have finished.'), id('She is is working.'));
  assert.equal(id('I started have to wonder.'), id('They continued have to worry.'));
  assert.equal(id('Dread have started to grow.'), id('Grief have already begun to fade.'));
  assert.equal(id('This is a apple.'), id('It was a umbrella.'));
  assert.notEqual(id('This is a apple.'), id('It was an book.'));
  assert.notEqual(id('They is here.'), id('I is here.'));
  assert.notEqual(id('They have have finished.'), id('I started have to wonder.'));
});

test('a model deletion matches grammatical roles across wording and stops at a different construction', () => {
  const original = 'We looked have at the painting.';
  const keep = grammarPatternId(original, deletion(original));
  assert.equal(keep, 'context/delete/have/past-verb/preposition');
  for (const text of ['She waited have by a doorway.', 'I stopped have near him.',
    'They glanced have toward the orchard.', '“Mara looked carefully have across the valley.”']) {
    assert.equal(grammarPatternId(text, deletion(text)), keep, text);
  }
  for (const text of ['They have have finished.', 'I started have to wonder.', 'We might have arrived.',
    'We looked. have at the painting.', 'We looked, have at the painting.', 'We looked\uFFFC have at the painting.']) {
    assert.notEqual(grammarPatternId(text, deletion(text)), keep, text);
  }
  assert.equal(grammarPatternId('have', deletion('have')), null);
  assert.equal(grammarPatternId('Zarn have glirv.', deletion('Zarn have glirv.')), null);
  const relative = 'The tools I have have served me well.';
  assert.equal(grammarPatternId(relative, deletion(relative, 'have', relative.lastIndexOf('have'))), null);
  assert.equal(grammarPatternId(original, deletion(original), 'sv-SE'), null);
});

test('named checkers preserve individual rules, homophones and LanguageTool subrules', () => {
  const hint = { ...deletion('went', 'went'), replacement: 'go', rule: 'harper:DidPast' };
  assert.equal(grammarPatternId('went', hint), 'did-base');
  const walked = { ...hint, from: 13, to: 19, original: 'walked', replacement: 'walk',
    rule: 'lt:AUXILIARY_DO_WITH_INCORRECT_VERB_FORM', pattern: 'lt6.8/AUXILIARY_DO_WITH_INCORRECT_VERB_FORM[1]' };
  assert.equal(grammarPatternId('They did not walked here.', walked), 'did-base');
  for (const prefix of ['We could ', 'He can’t ', "They won't ", 'She should never ']) {
    const text = prefix + 'went.';
    const candidate = { ...hint, rule: 'learned:base-form', from: prefix.length, to: prefix.length + 4 };
    assert.equal(grammarPatternId(text, candidate), 'base-after-modal', text);
  }
  const lt = { ...hint, rule: 'lt:AGR', pattern: 'lt6.8/AGR[1]' };
  assert.notEqual(grammarPatternId('went', lt, 'sv'), grammarPatternId('went', { ...lt, pattern: 'lt6.8/AGR[2]' }, 'sv'));
  const patternOf = (sentence, category) => learnedConstruction(generateGrammarCandidates(sentence).find(item => item.category === category));
  assert.equal(patternOf('The gate stand open.', 'local-number-agreement'), 'noun-agreement/singular');
  assert.equal(patternOf('The gates stands open.', 'local-number-agreement'), 'noun-agreement/plural');
  const rather = patternOf('I would rather wait then run.', 'contextual-homophone');
  assert.notEqual(rather, patternOf('He waited over their.', 'contextual-homophone'));
});

test('examples are for display and old examples recover rules from the flagged UTF-16 occurrence', () => {
  const text = '🙂 Outside. We looked have at the painting\uFFFCdifferent words.';
  const scope = grammarScope(text, deletion(text));
  assert.equal(scope.example, 'We looked have at the painting');
  assert.equal(scope.example.slice(scope.offset, scope.offset + 4), 'have');
  const example = 'They is here. I is tired.';
  const previous = { language: 'en', original: 'is', replacement: 'am', reason: '', rule: 'personal' };
  assert.equal(recoverPattern(previous, { kind: 'phrase', example, offset: example.lastIndexOf('is') }), 'pronoun-agreement/first');
  assert.equal(recoverPattern(previous, { kind: 'phrase', example, offset: example.indexOf('is') }), null);
});
