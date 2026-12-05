import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import { editorialSchema as schema } from '../electron/editor-schema.mjs';
import { AIGrammar, aiGrammarKey, aiHintKind, inlineGrammarPassage, inlineGrammarPassages, inlineGrammarFindings, grammarContext, mapGrammarHint, grammarHintForMenu, grammarMenuPreview, aiGrammarTransaction, grammarCorrectionTransaction, ignoreAIGrammarTransaction, withoutDismissedAIHints, outsideCheckedPassages } from '../src/ai-grammar.js';
import { stripPrivateAnchors } from '../electron/private-anchors.mjs';
import { blockMarkup } from '../src/document.js';
import documentFiles from '../electron/document-files.cjs';
import core from '../electron/core.cjs';
import { trackedEditor, trackModeKey } from '../src/tracked-editor.js';
import inline from '../electron/inline-grammar.cjs';

const plugins = () => [...AIGrammar.config.addProseMirrorPlugins(), ...trackedEditor(() => {}).config.addProseMirrorPlugins(), history()];
const stateFor = content => EditorState.create({ schema, doc: schema.nodeFromJSON({ type: 'doc', content }), plugins: plugins() });
const paragraph = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const finding = (original = 'walkd', replacement = 'walked') => ({ passageId: 'active-paragraph', start: 4, end: 4 + original.length, original, replacement, category: 'grammar', severity: 'definite', reason: 'Check the verb.' });

test('checked-passage filtering keeps exactly the hints outside their original passages', () => {
  const passages = [{ from: 3, to: 8 }, { from: 8, to: 15 }, { from: 20, to: 30 }];
  const hints = [{ from: 0, to: 2 }, { from: 3, to: 8 }, { from: 7, to: 9 }, { from: 8, to: 9 }, { from: 15, to: 20 }, { from: 21, to: 29 }, { from: 29, to: 31 }];
  assert.deepEqual(outsideCheckedPassages(hints, passages), [hints[0], hints[2], hints[4], hints[6]]);
  const manyPassages = Array.from({ length: 1000 }, (_, index) => ({ from: index * 12, to: index * 12 + 8 }));
  const manyHints = Array.from({ length: 3000 }, (_, index) => ({ from: index * 4, to: index * 4 + 3 }));
  assert.deepEqual(outsideCheckedPassages(manyHints, manyPassages), manyHints.filter(hint => !manyPassages.some(passage => hint.from >= passage.from && hint.to <= passage.to)));
});

test('inline AI collects only the caret paragraph, excluding atoms, code and pending revisions', () => {
  let state = stateFor([paragraph('She walkd home.'), paragraph('Secret other paragraph.')]);
  assert.deepEqual(inlineGrammarPassage(state), { id: 'active-paragraph', chapterTitle: '', paragraph: 1, text: 'She walkd home.', from: 1, to: 16 });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 5)));
  assert.equal(inlineGrammarPassage(state), null);
  assert.equal(inlineGrammarPassage(state, { forCache: true }).text, 'She walkd home.');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 5, 20)));
  assert.equal(inlineGrammarPassage(state, { forCache: true }), null, 'A selection spanning paragraphs cannot reuse either paragraph');
  for (const block of [
    paragraph('She walkd home.', [{ type: 'trackedChange', attrs: { id: 'pending', kind: 'delete' } }]),
    { type: 'codeBlock', content: [{ type: 'text', text: 'She walkd home.' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'She walkd home.' }, { type: 'note', attrs: { kind: 'footnote', text: 'Private note' } }] },
    paragraph('a'.repeat(4001))
  ]) assert.equal(inlineGrammarPassage(stateFor([block])), null);
});

test('AI hints validate UTF-16 ranges, exact originals, overlap and grammar confidence', () => {
  const passage = { id: 'active-paragraph', from: 10, text: '🙂 She walkd home.' };
  const item = { ...finding(), start: 7, end: 12 };
  const result = inlineGrammarFindings({ findings: [item, item, { ...item, original: 'stale' }, { ...item, severity: 'optional' }, { ...item, category: 'phrasing' }, { ...item, replacement: 'walked\nhome' }] }, passage);
  assert.equal(result.length, 1); assert.equal(result[0].from, 17); assert.equal(result[0].to, 22);
});

test('AI decorations preserve the manuscript and follow the target while the writer punctuates its sentence', () => {
  let state = stateFor([paragraph('She walkd home.')]);
  const hints = inlineGrammarFindings({ findings: [finding()] }, inlineGrammarPassage(state)), before = state.doc.toJSON();
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  assert.deepEqual(state.doc.toJSON(), before); assert.equal(aiGrammarKey.getState(state).decorations.find().length, 1);
  state = state.apply(state.tr.insertText('!', 16));
  assert.equal(aiGrammarKey.getState(state).hints[0].id, hints[0].id);
  state = state.apply(state.tr.insertText('walked', hints[0].from, hints[0].to));
  assert.equal(aiGrammarKey.getState(state).hints.length, 0);
  assert.throws(() => aiGrammarTransaction(state, hints[0]), /changed/);
});

test('AI spelling and real-word typos share the spelling color and contextual issues use the grammar color', () => {
  for (const category of ['spelling', 'wrong-word-typo']) assert.equal(aiHintKind(category), 'spelling');
  for (const category of ['grammar', 'agreement-tense', 'punctuation', 'capitalization', 'wrong-word-meaning']) assert.equal(aiHintKind(category), 'grammar');
});

function publishFinding(state, paragraphIndex = 0, original = 'walkd', replacement = 'walked', category = 'grammar') {
  const passage = inlineGrammarPassages(state)[paragraphIndex], start = passage.text.indexOf(original);
  const [hint] = inlineGrammarFindings({ findings: [{ ...finding(original, replacement), category, passageId: passage.id, start, end: start + original.length }] }, passage);
  return { state: state.apply(state.tr.setMeta(aiGrammarKey, [hint])), hint, passage };
}

test('a saved Ignore follows only the corrected words across edits, a fresh check and a document reload', () => {
  const phrase = 'They was here.';
  let state = stateFor([paragraph(phrase), paragraph(phrase)]);
  const first = publishFinding(state, 0, phrase, 'They were here.');
  state = first.state.apply(ignoreAIGrammarTransaction(first.state, first.hint, 'en-US'));
  assert.equal(state.doc.firstChild.textContent, phrase);
  assert.deepEqual(state.doc.firstChild.content.content.filter(node => node.marks.length).map(node => node.text), ['was']);
  const target = (index, original, replacement) => publishFinding(state, index, original, replacement).hint;
  const visible = hints => withoutDismissedAIHints(state.doc, hints, 'en-US');
  const independent = target(0, 'here', 'there'), duplicate = target(1, 'was', 'were');
  assert.deepEqual(visible([target(0, 'was', 'are'), independent, duplicate]), [independent, duplicate]);
  assert.equal(undo(state, tr => { state = state.apply(tr); }), true);
  assert.equal(visible([target(0, 'was', 'were')]).length, 1);
  assert.equal(redo(state, tr => { state = state.apply(tr); }), true);
  state = state.apply(state.tr.insertText('Yesterday ', 1).insertText(' still', 19));
  state = stateFor(state.doc.toJSON().content);
  assert.deepEqual(visible([target(0, 'was still', 'were still')]), []);
  const edited = target(0, 'was', 'were');
  state = state.apply(state.tr.insertText('waz', edited.from, edited.to));
  assert.equal(visible([target(0, 'waz', 'were')]).length, 1);
});

test('independent insertions remain available beside ignored wording and a correction can cross the private mark', () => {
  const marked = publishFinding(stateFor([paragraph('She walk fast.')]), 0, 'walk', 'walks');
  let state = marked.state.apply(ignoreAIGrammarTransaction(marked.state, marked.hint, 'en-US'));
  const comma = publishFinding(state, 0, 'walk fast', 'walk, fast');
  assert.deepEqual(withoutDismissedAIHints(state.doc, [comma.hint], 'en-US'), [comma.hint]);
  state = comma.state.apply(ignoreAIGrammarTransaction(comma.state, comma.hint, 'en-US'));
  assert.deepEqual(withoutDismissedAIHints(state.doc, [comma.hint, marked.hint], 'en-US'), []);
  const replacement = publishFinding(state, 0, 'walk fast', 'ran');
  assert.equal(replacement.state.apply(aiGrammarTransaction(replacement.state, replacement.hint)).doc.textContent, 'She ran.');
});

test('ignoring a missing subject follows its occurrence when the proofreader changes its quote or proposed subject', () => {
  const line = 'Despite having suspected a trick with her camoflague, Ben waited.';
  let state = stateFor([paragraph(line), paragraph(line)]);
  const ignored = publishFinding(state, 0, 'having suspected', 'Ben having suspected');
  state = ignored.state.apply(ignoreAIGrammarTransaction(ignored.state, ignored.hint, 'en-US'));
  const typo = publishFinding(state, 0, 'camoflague', 'camouflage', 'spelling');
  state = typo.state.apply(aiGrammarTransaction(typo.state, typo.hint));
  state = stateFor(state.doc.toJSON().content);

  const visible = (original, replacement, index = 0, category = 'grammar') => {
    const { hint } = publishFinding(state, index, original, replacement, category);
    return withoutDismissedAIHints(state.doc, [hint], 'en-US').length > 0;
  };
  for (const [original, replacement] of [
    ['having suspected', 'Ben having suspected'], ['having suspected', 'him having suspected'],
    ['having suspected', 'Ben had suspected'], ['Despite', 'Despite Ben'],
    ['Despite having', 'Despite the man having']
  ]) assert.equal(visible(original, replacement), false, replacement);
  assert.equal(visible('having suspected', 'having suspects'), true, 'An independent change to the other word in the same quote');
  assert.equal(visible('having suspected', 'having already suspected'), true, 'An insertion at a different gap in the same quote');
  assert.equal(visible('having suspected', 'having, suspected'), true, 'Punctuation remains reviewable');
  assert.equal(visible('having', 'halving', 0, 'spelling'), true, 'Spelling at the anchor remains reviewable');
  assert.equal(visible('having suspected', 'Ben having suspected', 1), true, 'The same wording at another occurrence');

  const lastWord = publishFinding(state, 0, 'waited', 'had waited');
  state = lastWord.state.apply(ignoreAIGrammarTransaction(lastWord.state, lastWord.hint, 'en-US'));
  assert.equal(visible('waited', 'waited up'), true, 'An addition after the same word is a different gap');

  const spelling = publishFinding(state, 1, 'having', 'halving', 'spelling');
  state = spelling.state.apply(ignoreAIGrammarTransaction(spelling.state, spelling.hint, 'en-US'));
  assert.equal(visible('having suspected', 'him having suspected', 1), true, 'Ignoring spelling still allows a missing subject');
});

test('a subject insertion ignored in 0.23.0 is still dismissed when the manuscript is reopened', () => {
  // Saved keys for "Ben having suspected" and "him having suspected" respectively.
  for (const key of ['731366323a5de7fbf11e6e9e923624dc22107ca93da60b61be3d05d72abfe81f', '6f145a5127d7919da2aaef5cbb31f50bff3e815726e34dd3f60385d3a76b4181']) {
    const mark = { type: 'aiGrammarIgnore', attrs: { key } };
    const state = stateFor([{ type: 'paragraph', content: [
      { type: 'text', text: 'Despite ' }, { type: 'text', text: 'having', marks: [mark] }, { type: 'text', text: ' suspected a trick.' }
    ] }]);
    const { hint } = publishFinding(state, 0, 'having suspected', 'Ben having suspected');
    assert.deepEqual(withoutDismissedAIHints(state.doc, [hint], 'en-US'), []);
    assert.deepEqual(withoutDismissedAIHints(state.doc, [hint], 'sv-SE'), [hint]);
  }
});

test('Ignore saves under track changes, validates as editable data, and leaves publication content and native fingerprints intact', () => {
  let state = stateFor([paragraph('She walkd home.', [{ type: 'italic' }, { type: 'commentAnchor', attrs: { id: 'existing' } }])]);
  const project = { format: 'wraiter', version: 1, id: 'example', title: 'Draft', chapters: [{ id: 'one', title: '', content: state.doc.toJSON() }] };
  state = state.apply(state.tr.setMeta(trackModeKey, true));
  const { hint, state: checked } = publishFinding(state);
  state = checked.apply(ignoreAIGrammarTransaction(checked, hint, 'en-US'));
  const content = state.doc.toJSON(), saved = { ...project, chapters: [{ ...project.chapters[0], content }] };
  assert.ok(JSON.stringify(content).includes('aiGrammarIgnore'));
  assert.equal(JSON.stringify(content).includes('trackedChange'), false);
  core.validateProject(saved);
  assert.equal(documentFiles.contentHash(saved), documentFiles.contentHash(project));
  assert.deepEqual(stripPrivateAnchors(content, true), project.chapters[0].content);
  assert.equal(blockMarkup(stripPrivateAnchors(content), 'md'), '*She walkd home.*\n\n');
  assert.equal(JSON.stringify(stripPrivateAnchors(content)).includes('commentAnchor'), false);
  const invalid = structuredClone(saved);
  invalid.chapters[0].content.content[0].content[1].marks.find(mark => mark.type === 'aiGrammarIgnore').attrs.key = 'invalid';
  assert.throws(() => core.validateProject(invalid), /dismissal/);
});

test('chapter collection checks existing short paragraphs and sentence chunks without moving the selection', () => {
  const long = 'A useful sentence in a long paragraph. '.repeat(180), giant = 'x'.repeat(4100) + '. A short valid sentence.';
  const state = stateFor([paragraph('He go.'), paragraph(long), paragraph(giant), { type: 'codeBlock', content: [{ type: 'text', text: 'She walkd home.' }] }, paragraph('She walkd home.', [{ type: 'trackedChange', attrs: { id: 'pending', kind: 'delete' } }]), { type: 'paragraph', content: [{ type: 'text', text: 'Has a footnote ' }, { type: 'note', attrs: { kind: 'footnote', text: 'Private note body' } }] }]);
  const selection = state.selection, passages = inlineGrammarPassages({ doc: state.doc });
  assert.equal(inlineGrammarPassages({ doc: state.doc }), passages, 'Unchanged chapters reuse their collected passage list');
  assert.equal(passages[0].text, 'He go.'); assert.equal(state.selection, selection);
  assert.equal(passages.filter(passage => passage.paragraph === 2).map(passage => passage.text).join(''), long);
  assert.equal(passages.at(-1).text, 'A short valid sentence.');
  assert.equal(new Set(passages.map(passage => passage.id)).size, passages.length);
  for (const passage of passages) {
    assert.ok(passage.text.length <= 4000); assert.equal(state.doc.textBetween(passage.from, passage.to, '', '\n'), passage.text);
    assert.ok(!passage.text.includes('Private') && !passage.text.includes('walkd'));
  }
});

test('editing another paragraph preserves hints and moving their positions retains their original identity', () => {
  let { state, hint } = publishFinding(stateFor([paragraph('She walkd home.'), paragraph('A quiet morning.')]));
  const untouched = state.tr.insertText('Very ', 18); state = state.apply(untouched);
  assert.equal(aiGrammarKey.getState(state).hints[0], hint, 'Unshifted hint object stays usable by an open review');
  ({ state, hint } = publishFinding(stateFor([paragraph('A quiet morning.'), paragraph('She walkd home.')]), 1));
  const moved = state.tr.insertText('Very ', 1); state = state.apply(moved);
  const next = aiGrammarKey.getState(state).hints[0]; assert.equal(next.id, hint.id); assert.equal(next.from, hint.from + 5);
  assert.equal(next.context.from, hint.context.from + 5); assert.equal(next.context.text, hint.context.text);
  state = state.apply(aiGrammarTransaction(state, next)); assert.match(state.doc.textContent, /She walked home/);
});

test('incoming results can survive another sentence changing but require their original grammatical context', () => {
  const original = publishFinding(stateFor([paragraph('She walkd home. The sun shone.')]));
  const other = original.state.tr.insertText('bright ', 25);
  assert.equal(mapGrammarHint(original.hint, other), original.hint);
  for (const tr of [original.state.tr.insertText('They', 1, 4), original.state.tr.insertText('x', original.hint.from), original.state.tr.insertText('x', original.hint.to), original.state.tr.delete(15, 17)]) {
    assert.equal(mapGrammarHint(original.hint, tr), null, 'Changes to sentence grammar or its boundary must be rechecked');
  }
  const moved = publishFinding(stateFor([paragraph('The sun shone. She walkd home.')]));
  const next = mapGrammarHint(moved.hint, moved.state.tr.insertText('bright ', 5));
  assert.equal(next.from, moved.hint.from + 7); assert.equal(next.context.text, 'She walkd home.');
});

test('continuing an unfinished sentence retains its detected error through typing, backspace, and a paragraph break', () => {
  const found = publishFinding(stateFor([paragraph('They was outside')]), 0, 'was', 'were', 'agreement-tense');
  let state = found.state;
  for (const suffix of [' in', ' the rain', '.', ' More writing']) {
    state = state.apply(state.tr.insertText(suffix, state.doc.content.size - 1));
    const [kept] = aiGrammarKey.getState(state).hints;
    assert.equal(kept.id, found.hint.id);
    assert.equal(kept.needsConfirmation, false);
  }
  const end = state.doc.content.size - 1;
  state = state.apply(state.tr.delete(end - ' More writing'.length, end));
  state = state.apply(state.tr.split(state.doc.content.size - 1));
  const [kept] = aiGrammarKey.getState(state).hints;
  state = state.apply(aiGrammarTransaction(state, kept));
  assert.equal(state.doc.firstChild.textContent, 'They were outside in the rain.');
});

test('typing on either side keeps a live contextual hint actionable until the edited sentence is checked', () => {
  const { state: checked, hint } = publishFinding(stateFor([paragraph('Their boots was wet.')]), 0, 'was', 'were', 'agreement-tense');
  const typing = checked.tr.insertText('still ', hint.from);
  assert.equal(mapGrammarHint(hint, typing), null, 'A late reply cannot add a new finding based on the old wording');
  let state = checked.apply(typing);
  let [kept] = aiGrammarKey.getState(state).hints;
  assert.equal(kept.id, hint.id); assert.equal(kept.from, hint.from + 6); assert.equal(kept.needsConfirmation, true);
  state = state.apply(state.tr.insertText(' soaking', kept.to));
  [kept] = aiGrammarKey.getState(state).hints;
  assert.equal(kept.id, hint.id);
  state = state.apply(aiGrammarTransaction(state, kept));
  assert.equal(state.doc.textContent, 'Their boots still were soaking wet.');
  assert.deepEqual(aiGrammarKey.getState(state).hints, []);
});

test('drafting on either side of the supporting quote keeps the confirmed error at its own occurrence', () => {
  let state = stateFor([paragraph('By morning her boots was wet, and his coat was wet too.')]);
  const passage = inlineGrammarPassage(state), start = passage.text.indexOf('was');
  const [hint] = inlineGrammarFindings({ findings: [{ ...finding('was', 'were'), start, end: start + 3,
    category: 'agreement-tense', evidenceStart: -'her boots '.length, evidenceEnd: 3 }] }, passage);
  state = state.apply(state.tr.setMeta(aiGrammarKey, [hint]));
  state = state.apply(state.tr.insertText('early ', 1 + passage.text.indexOf('morning')));
  const [shifted] = aiGrammarKey.getState(state).hints;
  assert.equal(shifted.id, hint.id);
  assert.equal(shifted.needsConfirmation, false);
  state = state.apply(state.tr.insertText(' still', shifted.to));
  const [kept] = aiGrammarKey.getState(state).hints;
  assert.equal(kept.id, hint.id);
  assert.equal(kept.needsConfirmation, false);
  assert.equal(state.apply(aiGrammarTransaction(state, kept)).doc.textContent, 'By early morning her boots were still wet, and his coat was wet too.');
});

test('typing a suggested prefix or suffix by hand immediately retires the finding, including a late reply', () => {
  for (const [line, original, replacement, category, added, side] of [
    ['On Tues we leave.', 'Tues', 'Tues.', 'spelling', '.', 'to'],
    ['Despite having suspected a trick.', 'having suspected', 'Ben having suspected', 'grammar', 'Ben ', 'from']
  ]) {
    const { state, hint } = publishFinding(stateFor([paragraph(line)]), 0, original, replacement, category);
    const typing = state.tr.insertText(added, hint[side]);
    assert.deepEqual(aiGrammarKey.getState(state.apply(typing)).hints, []);
    assert.equal(mapGrammarHint(hint, typing), null);
  }
  const end = publishFinding(stateFor([paragraph('She walked home')]), 0, 'home', 'home.', 'punctuation');
  const continued = end.state.apply(end.state.tr.insertText(' slowly', end.hint.to));
  assert.deepEqual(aiGrammarKey.getState(continued).hints, [], 'Continuing moves the sentence end past the suggested period');
});

test('typing a correction at a linked word boundary clears both alternatives and preserves an independent hint', async () => {
  let state = stateFor([paragraph("Let's eat Grandma on the night.")]);
  const [p] = inlineGrammarPassages(state);
  const findings = [['eat', 'eat,', 1], ['Grandma', 'with Grandma', 1], ['on', 'in', 2]].map(([original, replacement, issue]) => ({
    passageId: p.id, start: p.text.indexOf(original), original, replacement, issue, category: 'grammar', severity: 'definite'
  }));
  const result = await inline.runInlineProofread({ generateStructured: async () => JSON.stringify({ findings }) }, {}, '',
    { id: 'check-1', projectId: 'test', scope: 'selection', language: 'en-US', passages: [p] });
  const hints = inlineGrammarFindings(result, p);
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  state = state.apply(state.tr.insertText(',', hints[0].to));
  assert.deepEqual(aiGrammarKey.getState(state).hints.map(hint => hint.id), [hints[2].id]);
});

test('consecutive AI corrections keep the other underlines actionable at their new positions', () => {
  let state = stateFor([paragraph('The lamps is lit,, but the doors was shut. The roof leak.')]);
  const [passage] = inlineGrammarPassages(state);
  const findings = [['is', 'are'], [',,', ','], ['was', 'were'], ['leak', 'leaks']].map(([original, replacement]) => {
    const start = passage.text.indexOf(original);
    return { ...finding(original, replacement), passageId: passage.id, start, end: start + original.length };
  });
  const hints = inlineGrammarFindings({ findings }, passage);
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  for (const [index, shift] of [[0, 1], [1, 0]]) {
    state = state.apply(aiGrammarTransaction(state, aiGrammarKey.getState(state).hints[0]));
    const { hints: remaining, decorations } = aiGrammarKey.getState(state);
    assert.deepEqual(remaining.map(h => h.id), hints.slice(index + 1).map(h => h.id));
    for (const [i, hint] of remaining.entries()) {
      assert.equal(hint.from, hints[index + 1 + i].from + shift);
      assert.equal(state.doc.textBetween(hint.from, hint.to), hint.original);
      assert.equal(decorations.find(hint.from, hint.to, spec => spec.hint.id === hint.id).length, 1);
    }
  }
  const [verb] = aiGrammarKey.getState(state).hints;
  assert.equal(verb.context.text, 'The lamps are lit, but the doors was shut.');
  const start = state.doc.textContent.indexOf('doors') + 1;
  const typed = state.apply(state.tr.insertText('door', start, start + 5));
  assert.deepEqual(aiGrammarKey.getState(typed).hints.map(h => h.id), [hints[3].id]);
  state = state.apply(aiGrammarTransaction(state, verb));
  assert.equal(state.doc.textContent, 'The lamps are lit, but the doors were shut. The roof leak.');
});

test('a correction that joins words invalidates a hint on the newly joined fragment', () => {
  let state = stateFor([paragraph('Some how it worked.')]);
  const findings = [{ ...finding('Some ', 'Some'), start: 0, end: 5 }, { ...finding('how', 'who'), start: 5, end: 8 }];
  const hints = inlineGrammarFindings({ findings }, inlineGrammarPassage(state));
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  state = state.apply(aiGrammarTransaction(state, hints[0]));
  assert.equal(state.doc.textContent, 'Somehow it worked.');
  assert.deepEqual(aiGrammarKey.getState(state).hints, []);
});

test('alternative fixes target the same occurrence even after an independent edit between them', async () => {
  let state = stateFor([paragraph('The keys near smal doors is missing.')]);
  const [p] = inlineGrammarPassages(state);
  const findings = [['keys', 'key', 1], ['smal', 'small', 2], ['is', 'are', 1]].map(([original, replacement, issue]) => ({
    passageId: p.id, start: p.text.indexOf(original), original, replacement, issue, category: 'grammar', severity: 'definite'
  }));
  const result = await inline.runInlineProofread({ generateStructured: async () => JSON.stringify({ findings }) }, {}, '',
    { id: 'check-1', projectId: 'test', scope: 'selection', language: 'en-US', passages: [p] });
  const hints = inlineGrammarFindings(result, p);
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  const localFix = ({ from, to, original, replacement }) => ({ from, to, original, replacement });
  const afterLocalSpelling = state.apply(grammarCorrectionTransaction(state, localFix(hints[1])));
  const remaining = aiGrammarKey.getState(afterLocalSpelling).hints;
  assert.deepEqual(remaining.map(h => h.id), [hints[0].id, hints[2].id]);
  assert.ok(remaining.every(h => h.needsConfirmation));
  const afterLocalGrammar = afterLocalSpelling.apply(grammarCorrectionTransaction(afterLocalSpelling, localFix(remaining[1])));
  assert.deepEqual(aiGrammarKey.getState(afterLocalGrammar).hints, [], 'A local correction also clears a separated AI alternative');
  state = state.apply(aiGrammarTransaction(state, hints[1]));
  const [noun, verb] = aiGrammarKey.getState(state).hints;
  assert.deepEqual([noun.id, verb.id], [hints[0].id, hints[2].id]);
  assert.equal(verb.from, hints[2].from + 1);
  for (const alternative of [noun, verb]) {
    const corrected = state.apply(aiGrammarTransaction(state, alternative));
    assert.deepEqual(aiGrammarKey.getState(corrected).hints, []);
  }
});

test('spelling follows the complete word as the same sentence changes, including in a late response', () => {
  const { state, hint } = publishFinding(stateFor([paragraph('She saw “hinjt” here.')]), 0, 'hinjt', 'hint', 'spelling');
  const tr = state.tr.insertText('They', 1, 4);
  const moved = mapGrammarHint(hint, tr);
  assert.equal(moved.id, hint.id); assert.equal(moved.from, hint.from + 1);
  assert.equal(mapGrammarHint(hint, state.tr.insertText(' today', hint.to + 1)), hint);
  for (const edit of [
    state.tr.delete(hint.to - 2, hint.to - 1), state.tr.insertText('x', hint.from), state.tr.insertText('s', hint.to),
    state.tr.insertText('’s', hint.to), state.tr.insertText('pre-', hint.from), state.tr.insertText('\u0301', hint.to),
    state.tr.insertText('𐐀', hint.to), state.tr.addMark(hint.from, hint.to, schema.marks.trackedChange.create({ id: 'change', kind: 'delete' }))
  ]) assert.equal(mapGrammarHint(hint, edit), null);
  const contextual = publishFinding(stateFor([paragraph('She came form home.')]), 0, 'form', 'from', 'wrong-word-typo');
  assert.equal(mapGrammarHint(contextual.hint, contextual.state.tr.insertText('likes', 5, 9)), null, 'Real-word mix-ups still depend on their sentence');
});

test('an incoming finding for an older sentence is accepted only when its supporting sentence is unchanged', () => {
  const complete = publishFinding(stateFor([paragraph('She walkd home.')]));
  assert.equal(mapGrammarHint(complete.hint, complete.state.tr.insertText(' The sun shone.', 16)), complete.hint);
  assert.equal(mapGrammarHint(complete.hint, complete.state.tr.insertText('!', 16)), null);
  const unfinished = publishFinding(stateFor([paragraph('She walkd home')]));
  assert.equal(mapGrammarHint(unfinished.hint, unfinished.state.tr.insertText(' today', 15)), null);
});

test('late findings map through edits but never jump to a duplicate passage after deletion', () => {
  let state = stateFor([paragraph('A quiet morning.'), paragraph('She walkd home.'), paragraph('She walkd home.')]);
  const passage = inlineGrammarPassages(state)[1], input = { findings: [{ ...finding(), passageId: passage.id }] };
  const tr = state.tr.insertText('Very ', 1); state = state.apply(tr);
  const [late] = inlineGrammarFindings(input, passage), mapped = mapGrammarHint(late, tr);
  assert.equal(state.doc.textBetween(mapped.from, mapped.to), 'walkd'); assert.equal(mapped.from, late.from + 5);
  const deletion = state.tr.delete(state.doc.child(0).nodeSize, state.doc.child(0).nodeSize + state.doc.child(1).nodeSize);
  assert.equal(mapGrammarHint(mapped, deletion), null, 'An identical surviving paragraph is a different occurrence');
  assert.equal(mapGrammarHint(mapped, state.tr.insertText('We', mapped.context.from, mapped.context.from + 3)), null);
  assert.notEqual(inlineGrammarFindings(input, passage)[0].id, late.id, 'A fresh finding at a reused position cannot steal a moved finding’s identity');
});

test('sentence context keeps abbreviations and hard line breaks together', () => {
  const title = publishFinding(stateFor([paragraph('Dr. Smith walkd home. The sun shone.')]));
  assert.equal(title.hint.context.text, 'Dr. Smith walkd home.');
  assert.equal(mapGrammarHint(title.hint, title.state.tr.insertText('Mrs.', 1, 4)), null);
  const state = stateFor([{ type: 'paragraph', content: [{ type: 'text', text: 'She' }, { type: 'hardBreak' }, { type: 'text', text: 'walkd home. The sun shone.' }] }]);
  const { hint } = publishFinding(state);
  assert.equal(hint.context.text, 'She\nwalkd home.');
  assert.deepEqual(grammarContext(state.doc, hint.from, hint.to), hint.context);
  assert.equal(mapGrammarHint(hint, state.tr.insertText('They', 1, 4)), null);
});

test('paragraph splits, joins and unsupported nodes discard only grammatically affected hints', () => {
  const original = publishFinding(stateFor([paragraph('She walkd home. The sun shone.')]));
  assert.equal(mapGrammarHint(original.hint, original.state.tr.split(10)), null, 'Splitting its sentence needs another check');
  assert.equal(mapGrammarHint(original.hint, original.state.tr.split(17)), original.hint, 'Splitting after the complete sentence is harmless');
  const fragments = publishFinding(stateFor([paragraph('She walkd'), paragraph('home yesterday.')]));
  assert.equal(mapGrammarHint(fragments.hint, fragments.state.tr.join(fragments.state.doc.child(0).nodeSize)), null);
  assert.equal(mapGrammarHint(original.hint, original.state.tr.setBlockType(1, 1, schema.nodes.codeBlock)), null);
  assert.equal(mapGrammarHint(original.hint, original.state.tr.addMark(original.hint.from, original.hint.to, schema.marks.trackedChange.create({ id: 'new', kind: 'delete' }))), null);
  assert.equal(mapGrammarHint(original.hint, original.state.tr.addMark(1, 4, schema.marks.trackedChange.create({ id: 'subject', kind: 'delete' }))), null);
  assert.equal(mapGrammarHint(original.hint, original.state.tr.addMark(original.hint.from, original.hint.to, schema.marks.italic.create())), original.hint, 'Formatting alone does not change grammar');
});

test('the pointer targets only the clicked underline; the keyboard targets a single hint at the selection', () => {
  let state = stateFor([paragraph('She walkd home..')]);
  const hints = inlineGrammarFindings({ findings: [finding(), { ...finding('.', ''), start: 15, end: 16 }] }, inlineGrammarPassage(state));
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  const select = (from, to) => { state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to))); };
  select(6);
  assert.equal(grammarHintForMenu(state, hints[1].id, false), hints[1]);
  assert.equal(grammarHintForMenu(state, undefined, false), undefined);
  assert.equal(grammarHintForMenu(state, undefined, true), hints[0]);
  select(hints[1].from, hints[1].to); assert.equal(grammarHintForMenu(state, undefined, true), hints[1]);
  select(3, hints[1].to); assert.equal(grammarHintForMenu(state, undefined, true), undefined);
});

test('menu previews show complete short corrections and clearly identify deletions, spaces and longer edits', () => {
  const preview = (original, replacement) => grammarMenuPreview({ original, replacement });
  assert.deepEqual(preview('the slightest', 'the slightest bit'), { preview: 'the slightest → the slightest bit', reviewOnly: false });
  assert.deepEqual(preview('.', ''), { preview: 'Remove “.”', reviewOnly: false });
  assert.equal(preview('  ', ' ').preview, '2 spaces → 1 space');
  const context = 'Neither the handwritten notes in the blue folder nor the letter on the desk ';
  assert.deepEqual(preview(context + 'were legible.', context + 'was legible.'), { preview: 'were → was', reviewOnly: true });
  const long = preview('🙂'.repeat(100), '🙃'.repeat(100));
  assert.deepEqual(long, { preview: '🙂'.repeat(22) + '… → ' + '🙃'.repeat(22) + '…', reviewOnly: true });
  assert.deepEqual(preview('go', 'go\u202E'), { preview: '', reviewOnly: true });
});

test('accepting a hint retains formatting and comments and is a separate undo step', () => {
  let state = stateFor([paragraph('She walkd home.', [{ type: 'italic' }, { type: 'commentAnchor', attrs: { id: 'comment_one' } }])]);
  const hints = inlineGrammarFindings({ findings: [finding()] }, inlineGrammarPassage(state));
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints));
  state = state.apply(aiGrammarTransaction(state, hints[0]));
  assert.equal(state.doc.textContent, 'She walked home.');
  assert.deepEqual(state.doc.nodeAt(5).marks.map(mark => mark.type.name), ['italic', 'commentAnchor']);
  assert(undo(state, tr => { state = state.apply(tr); })); assert.equal(state.doc.textContent, 'She walkd home.');
});

test('tracked AI corrections leave unmarked neighbors actionable without sending pending revisions', () => {
  let state = stateFor([paragraph('She walkd home and her boots was wet.')]);
  const passage = inlineGrammarPassage(state), start = passage.text.indexOf('was');
  const hints = inlineGrammarFindings({ findings: [finding(), { ...finding('was', 'were'), start, end: start + 3 }] }, passage);
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints).setMeta(trackModeKey, true));
  state = state.apply(aiGrammarTransaction(state, hints[0]));
  const [neighbor] = aiGrammarKey.getState(state).hints;
  assert.equal(neighbor.id, hints[1].id);
  assert.deepEqual(inlineGrammarPassages(state), []);
  state = state.apply(aiGrammarTransaction(state, neighbor));
  assert.deepEqual(aiGrammarKey.getState(state).hints, []);
  const changes = []; state.doc.descendants(node => { if (node.isText) for (const mark of node.marks) if (mark.type.name === 'trackedChange') changes.push([node.text, mark.attrs.kind]); });
  assert.deepEqual(changes, [['walkd', 'delete'], ['walked', 'insert'], ['was', 'delete'], ['were', 'insert']]);
});

test('sentence-wide corrections retain unchanged mixed formatting and exact comment boundaries', () => {
  let state = stateFor([{ type: 'paragraph', content: [{ type: 'text', text: 'She ' }, { type: 'text', text: 'walkd', marks: [{ type: 'italic' }, { type: 'commentAnchor', attrs: { id: 'comment_one' } }] }, { type: 'text', text: ' home.', marks: [{ type: 'bold' }] }] }]);
  const item = { ...finding('She walkd home.', 'She walked home.'), start: 0, end: 15 };
  const hints = inlineGrammarFindings({ findings: [item] }, inlineGrammarPassage(state));
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints)); state = state.apply(aiGrammarTransaction(state, hints[0]));
  assert.deepEqual(state.doc.toJSON().content[0].content.map(run => [run.text, run.marks?.map(mark => mark.type) || []]), [['She ', []], ['walked', ['italic', 'commentAnchor']], [' home.', ['bold']]]);
});

test('ambiguous changed formatting spans are refused, including with Track changes enabled', () => {
  for (const tracked of [false, true]) {
    let state = stateFor([{ type: 'paragraph', content: [{ type: 'text', text: 'She ' }, { type: 'text', text: 'xx', marks: [{ type: 'italic' }] }, { type: 'text', text: 'yy home.' }] }]);
    const hints = inlineGrammarFindings({ findings: [{ ...finding('xxyy', 'ZZ'), start: 4, end: 8 }] }, inlineGrammarPassage(state));
    state = state.apply(state.tr.setMeta(aiGrammarKey, hints).setMeta(trackModeKey, tracked));
    assert.throws(() => aiGrammarTransaction(state, hints[0]), /boundaries/); assert.equal(state.doc.textContent, 'She xxyy home.');
  }
});

test('an appended character stays in the corrected word comment and style', () => {
  let state = stateFor([{ type: 'paragraph', content: [{ type: 'text', text: 'She ' }, { type: 'text', text: 'walk', marks: [{ type: 'italic' }, { type: 'commentAnchor', attrs: { id: 'comment_one' } }] }, { type: 'text', text: ' home.' }] }]);
  const hints = inlineGrammarFindings({ findings: [finding('walk', 'walks')] }, inlineGrammarPassage(state));
  state = state.apply(state.tr.setMeta(aiGrammarKey, hints)); state = state.apply(aiGrammarTransaction(state, hints[0]));
  assert.equal(state.doc.child(0).child(1).text, 'walks'); assert.deepEqual(state.doc.child(0).child(1).marks.map(mark => mark.type.name), ['italic', 'commentAnchor']);
});

test('many active AI hints map identically through nested blocks, mark-only edits and whole-document replacements', () => {
  const items = Array.from({ length: 100 }, (_, i) => paragraph('She walkd home. The house was quiet ' + i + '.'));
  let state = stateFor([{ type: 'blockquote', content: items.slice(0, 50) }, ...items.slice(50)]);
  const initial = inlineGrammarPassages(state).flatMap(passage =>
    inlineGrammarFindings({ findings: [{ ...finding(), passageId: passage.id }] }, passage));
  state = state.apply(state.tr.setMeta(aiGrammarKey, initial));
  function apply(tr) {
    const expected = aiGrammarKey.getState(state).hints.map(hint => mapGrammarHint(hint, tr)).filter(Boolean);
    state = state.apply(tr);
    const current = aiGrammarKey.getState(state);
    assert.deepEqual(current.hints, expected);
    const marks = current.decorations.find().map(mark => [mark.spec.hint.id, mark.from, mark.to]).sort((a, b) => a[1] - b[1]);
    assert.deepEqual(marks, expected.map(hint => [hint.id, hint.from, hint.to]));
  }
  apply(state.tr.insertText('The wind blew. ', 2));
  const marked = aiGrammarKey.getState(state).hints[38];
  apply(state.tr.addMark(marked.from, marked.to, schema.marks.trackedChange.create({ id: 'pending-correction', kind: 'delete' })));
  assert.equal(aiGrammarKey.getState(state).hints.length, 99);
  const split = aiGrammarKey.getState(state).hints[60];
  apply(state.tr.split(split.from + 1));
  assert.equal(aiGrammarKey.getState(state).hints.length, 98);
  apply(state.tr.replaceWith(0, state.doc.content.size, state.doc.content));
});
