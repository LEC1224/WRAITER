import test from 'node:test';
import assert from 'node:assert/strict';
import { grammarHints } from '../src/local-grammar-rules.js';
import { generateGrammarCandidates, learnedConstruction } from '../src/grammar-model.js';
import { grammarExceptionKey, grammarPatternId, grammarPatternIds, grammarScope, recoverPattern } from '../src/grammar-pattern.js';

function deletion(text, target = 'have', at = text.indexOf(target)) {
  return { from: at, to: at + target.length, category: 'grammar', original: target, replacement: '', rule: 'neural:$DELETE', reason: '' };
}

test('dictionary entries keep the defining words while subjects, modifiers and surroundings vary', () => {
  const scope = text => grammarScope(text, grammarHints(text)[0]);
  const key = text => grammarExceptionKey(scope(text));
  for (const subject of ['I', 'She', 'They']) {
    for (const past of ['went', 'saw', 'ate', 'took']) {
      for (const modifier of ['', 'not ']) {
        const sentence = subject + ' did ' + modifier + past + ' home.';
        assert.equal(scope(sentence).words, 'did ' + past);
        assert.equal(key(sentence) === key('I did went away.'), past === 'went');
      }
    }
  }
  assert.equal(key('“I DID WENT!”'), key('They did not went into the woods.'));
  const pairs = [
    ['They have have finished.', 'We have have returned.', 'She is is working.'],
    ['I started have to wonder.', 'They started have to worry.', 'I continued have to wonder.'],
    ['Dread have started to grow.', 'That morning, dread have already begun to fade.', 'Grief have started to grow.'],
    ['This is a apple.', 'She picked a apple.', 'It was a umbrella.'],
    ['They is here.', 'They is tired.', 'We is here.'],
    ['He might of worked.', 'They might of finished.', 'They should of worked.']
  ];
  for (const [saved, same, other] of pairs) {
    assert.ok(key(saved), saved);
    assert.equal(key(saved), key(same), same);
    assert.notEqual(key(saved), key(other), other);
  }
});

test('the same incorrect verb is shared across checkers, underline widths and questions', () => {
  const check = (text, original, replacement, rule, pattern) => {
    const from = text.indexOf(original);
    return grammarScope(text, { from, to: from + original.length, original, replacement, rule, pattern, category: 'grammar' });
  };
  const saved = grammarExceptionKey(check('They did went home.', 'went', 'go', 'wraiter:did-base', 'did-base'));
  for (const hint of [
    check('🙂 Did the boy went home?', 'went', 'go', 'lt:DID_PAST', 'lt6.8/DID_PAST[1]'),
    check('Where did she went?', 'went', 'go', 'harper:DidPast'),
    check('Why didn’t she WENT?', 'WENT', 'GO', 'neural:$TRANSFORM_VERB_VBD_VB'),
    check('I did not went.', 'did not went', 'did not go', 'wraiter:did-base', 'did-base'),
    check('I really did not went.', 'went', 'go', 'learned:base-form')
  ]) assert.equal(grammarExceptionKey(hint), saved);
  for (const hint of [
    check('I did walked.', 'walked', 'walk', 'lt:AUXILIARY_DO_WITH_INCORRECT_VERB_FORM'),
    check('I have went.', 'went', 'gone', 'lt:HAVE_PART_AGREEMENT'),
    check('I could went.', 'went', 'go', 'learned:base-form')
  ]) { assert.ok(hint); assert.notEqual(grammarExceptionKey(hint), saved); }
  const modal = text => grammarExceptionKey(check(text, 'went', 'go', 'lt:MD_BASEFORM'));
  assert.equal(modal('I could went.'), modal('They couldn’t really went.'));
  assert.notEqual(modal('I could went.'), modal('I should went.'));
});

test('competing verb corrections share the diagnosed construction only at the same word occurrence', () => {
  const text = 'Did the boy went home? I have went too.';
  const at = text.indexOf('went'), later = text.lastIndexOf('went');
  const hint = { from: at, to: at + 4, original: 'went', category: 'grammar' };
  const model = { ...hint, replacement: 'gone', rule: 'neural:$TRANSFORM_VERB_VBD_VBN' };
  const question = { ...hint, from: 0, original: text.slice(0, hint.to), replacement: 'Did the boy go', rule: 'lt:DID_PAST' };
  const other = { ...model, from: later, to: later + 4 };
  const unrelated = { ...hint, replacement: 'Went', rule: 'lt:CASE' };
  const ids = grammarPatternIds(text, [model, question, other, unrelated], 'en-US');
  const words = item => grammarScope(text, item, 'en-US', ids.get(item)).words;
  assert.equal(words(model), 'did went');
  assert.equal(words(question), words(model));
  assert.equal(words(other), 'have went');
  assert.notEqual(ids.get(unrelated), ids.get(model));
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
  const words = text => grammarScope(text, deletion(text))?.words;
  assert.equal(words(original), 'looked have');
  assert.equal(words('Mara looked carefully have across the valley.'), words(original));
  assert.notEqual(words('She waited have by a doorway.'), words(original));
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
