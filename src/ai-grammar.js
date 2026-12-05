import { paragraphPositions, paragraphCovering } from './grammar-positions.js';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Mark } from '@tiptap/pm/model';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { diffChars } from 'diff';
import { suggestText, trackModeKey, trackedReviewTransaction } from './tracked-editor.js';
import { updateHintDecorations } from './grammar-decorations.js';
import { grammarEditFamily } from './grammar-edit-family.js';
import { acceptsInlineFinding, defaultInlineGrammarLevel, protectsInlineNames, unchangedAffixes } from './inline-grammar-levels.js';
import { withoutAIGrammarIgnore } from '../electron/ai-grammar-ignore.mjs';

export const aiGrammarKey = new PluginKey('aiGrammar');
export const appliedGrammarHint = new PluginKey('appliedGrammarHint');
export const ignoredAIGrammarHint = new PluginKey('ignoredAIGrammarHint');

// Passages are non-overlapping and ordered by document position. Keep only
// hints outside checked passages without comparing every hint with every block.
export function outsideCheckedPassages(hints, passages) {
  return hints.filter(hint => {
    let low = 0, high = passages.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (passages[middle].from <= hint.from) low = middle + 1; else high = middle;
    }
    const passage = passages[low - 1];
    return !(passage && hint.from >= passage.from && hint.to <= passage.to);
  });
}
export function aiHintKind(category) {
  return category === 'spelling' || category === 'wrong-word-typo' ? 'spelling' : 'grammar';
}

function hintDecoration(hint) {
  const kind = aiHintKind(hint.category);
  return Decoration.inline(hint.from, hint.to, {
    nodeName: 'span', class: 'ai-grammar-hint', 'data-ai-grammar-id': hint.id, 'data-ai-hint-kind': kind,
    'aria-description': [`AI ${kind} suggestion.`, hint.reason, hint.replacement ? `Suggested wording: ${hint.replacement}` : 'Remove the underlined text.'].filter(Boolean).join(' ')
  }, { hint });
}

export const AIGrammar = Extension.create({
  name: 'aiGrammar',
  addProseMirrorPlugins() {
    return [new Plugin({ key: aiGrammarKey, state: {
      init: () => ({ hints: [], decorations: DecorationSet.empty }),
      apply(tr, previous) {
        const update = tr.getMeta(aiGrammarKey);
        if (!update && (!tr.docChanged || !previous.hints.length)) return previous;
        // Resolving thousands of absolute positions separately walks the same
        // top-level siblings repeatedly. Index this transaction once.
        const blocks = !update && previous.hints.length >= 32 ? paragraphPositions(tr.doc) : null;
        const hints = update ?? previous.hints.map(hint => mapGrammarHint(hint, tr, blocks, true)).filter(Boolean);
        return { hints, decorations: updateHintDecorations(tr, previous.decorations, previous.hints, hints, hintDecoration) };
      }
    }, props: { decorations: state => aiGrammarKey.getState(state).decorations } })];
  }
});

const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const paragraphCache = new WeakMap();
const passageCache = new WeakMap();
function sentenceRanges(text) {
  const ranges = [];
  for (const part of sentenceSegmenter.segment(text)) {
    const previous = ranges.at(-1), before = previous && text.slice(previous.from, previous.to).trimEnd();
    // ICU treats some titles and hard line breaks as sentence endings. Keep
    // these together so changing a subject cannot leave a stale verb hint.
    const abbreviation = before && /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)|(?:^|\s)\p{Lu})\.$/iu.test(before);
    if (previous && (abbreviation || !/[.!?…。！？]["'”’\])}]*$/u.test(before))) previous.to = part.index + part.segment.length;
    else ranges.push({ from: part.index, to: part.index + part.segment.length });
  }
  return ranges;
}
function paragraphData(node) {
  let data = paragraphCache.get(node);
  if (!data) {
    const text = node.textBetween(0, node.content.size, '', '\n');
    const revisions = [];
    let supported = !node.type.spec.code, hasDismissals = false;
    node.forEach((child, from) => {
      if (!child.isText && child.type.name !== 'hardBreak') supported = false;
      const mark = child.marks.find(mark => mark.type.name === 'trackedChange');
      if (mark) revisions.push({ from, to: from + child.nodeSize, kind: mark.attrs.kind });
      if (child.marks.some(mark => mark.type.name === 'aiGrammarIgnore')) hasDismissals = true;
    });
    data = { text, supported, revisions, hasDismissals, sentences: null }; paragraphCache.set(node, data);
  }
  return data;
}
function sentencesFor(data) {
  // A short paragraph is already a complete request passage. Only segment
  // its sentences when a returned hint needs grammatical context.
  return data.sentences ??= sentenceRanges(data.text);
}
function contextInText(text, ranges, from, to, offset) {
  let low = 0, high = ranges.length;
  while (low < high) { const middle = (low + high) >>> 1; if (ranges[middle].to <= from) low = middle + 1; else high = middle; }
  const first = ranges[low];
  high = ranges.length;
  while (low < high) { const middle = (low + high) >>> 1; if (ranges[middle].from < to) low = middle + 1; else high = middle; }
  const last = ranges[low - 1];
  if (!first || !last) return null;
  const raw = text.slice(first.from, last.to), leading = raw.length - raw.trimStart().length, trailing = raw.length - raw.trimEnd().length;
  const start = Math.min(first.from + leading, from), end = Math.max(last.to - trailing, to);
  return { from: offset + start, to: offset + end, text: text.slice(start, end) };
}

function insideWord(text, offset) {
  return /[\p{L}\p{M}\p{N}\p{Pc}\u200c\u200d][-'’‐‑]?$/u.test(text.slice(0, offset)) &&
    /^[-'’‐‑]?[\p{L}\p{M}\p{N}\p{Pc}\u200c\u200d]/u.test(text.slice(offset));
}

// A standalone misspelling depends on the word and its boundaries. Real-word
// mix-ups and phrase-level spelling fixes still need their sentence.
function spellingWord(text, from, to, offset) {
  const original = text.slice(from, to);
  if (!/^[\p{L}\p{M}]+(?:[-'’‐‑][\p{L}\p{M}]+)*$/u.test(original)) return null;
  if (insideWord(text, from) || insideWord(text, to)) return null;
  return { from: offset + from, to: offset + to, text: original, word: true };
}

function hintBlock(doc, from, to, blocks) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > doc.content.size) return null;
  if (blocks) return paragraphCovering(blocks, from, to);
  const $from = doc.resolve(from), $to = doc.resolve(to);
  return $from.depth && $from.sameParent($to) && $from.parent.isTextblock ? { node: $from.parent, start: $from.start() } : null;
}

export function grammarContext(doc, from, to, blocks, word = false) {
  const block = hintBlock(doc, from, to, blocks);
  if (!block) return null;
  const { node, start } = block;
  const data = paragraphData(node);
  if (!data.supported) return null;
  const context = word ? spellingWord(data.text, from - start, to - start, start)
    : contextInText(data.text, sentencesFor(data), from - start, to - start, start);
  if (!context || !data.revisions.length) return context;
  // An existing underline can survive a tracked correction elsewhere. The
  // target must be unmarked, and a mark-only edit can still change its meaning.
  const revisions = [];
  for (const range of data.revisions) {
    const left = start + range.from, right = start + range.to;
    if (left >= context.to) break;
    if (right <= context.from) continue;
    if (left < to && from < right) return null;
    revisions.push([Math.max(left, context.from) - context.from, Math.min(right, context.to) - context.from, range.kind]);
  }
  if (revisions.length) context.revisions = JSON.stringify(revisions);
  return context;
}

const dismissalWords = /[\p{L}\p{M}\p{N}\p{Pc}]+(?:[-'’‐‑][\p{L}\p{M}\p{N}\p{Pc}]+)*/gu;
const horizontalSpace = /^[\t\p{Zs}]*$/u;

// "Despite → Despite Ben" and "having → Ben having" insert a subject in the
// same gap. Compare whole tokens so "him having" cannot split the h in having.
function wordInsertionAnchor(text, offset, original, replacement) {
  const tokens = value => value.match(/[\p{L}\p{M}\p{N}\p{Pc}]+|\s+|./gsu) || [];
  const before = tokens(original), after = tokens(replacement);
  const { prefix, suffix } = unchangedAffixes(before, after);
  if (prefix + suffix !== before.length) return null;
  const gap = offset + before.slice(0, prefix).join('').length;
  let left;
  for (const word of text.matchAll(dismissalWords)) {
    const from = word.index, to = from + word[0].length;
    if (to <= gap) { left = { from, to }; continue; }
    if (from < gap) return null;
    if (horizontalSpace.test(text.slice(gap, from))) return { from, to, kind: 'insert-words-before' };
    break;
  }
  return left && horizontalSpace.test(text.slice(left.to, gap)) ? { ...left, kind: 'insert-words-after' } : null;
}

// Use the words actually being corrected. A model may underline a verb on
// one check and quote its entire sentence or propose a different verb next time.
function dismissalAnchor(block, hint, language) {
  const { text } = paragraphData(block.node);
  const { original, replacement } = hint;
  const offset = hint.from - block.start;
  if (!original.length || original === replacement || text.slice(offset, hint.to - block.start) !== original) return null;
  const { prefix, suffix } = unchangedAffixes(original, replacement);
  const removed = original.slice(prefix, original.length - suffix);
  const inserted = replacement.slice(prefix, replacement.length - suffix);
  let from = offset + prefix, to = from + removed.length;
  if (removed.trim()) {
    from += removed.length - removed.trimStart().length;
    to -= removed.length - removed.trimEnd().length;
  }
  const insertion = from === to, change = from;
  const extendsWord = insertion && /^[\p{L}\p{M}\p{N}]+$/u.test(inserted);
  let kind = 'wording';
  for (const word of text.matchAll(dismissalWords)) {
    const start = word.index, end = start + word[0].length;
    if (start > to) break;
    if (insertion) {
      if (start <= change && change <= end) {
        from = start; to = end;
        if (!extendsWord && (change === start || change === end)) kind = (change === start ? 'before:' : 'after:') + inserted;
        break;
      }
    } else if (start < to && end > from) {
      from = Math.min(from, start); to = Math.max(to, end);
    }
  }
  if (from === to) {
    // At a gap with no word on either side, use one whole Unicode character.
    const before = text.slice(0, from).match(/.$/su)?.[0];
    if (before && (before.trim() || from === text.length)) {
      from -= before.length;
      kind = 'after:' + inserted;
    } else {
      to += String.fromCodePoint(text.codePointAt(to)).length;
      kind = 'before:' + inserted;
    }
  }
  const markFor = (kind, source) => {
    const key = bytesToHex(sha256(utf8ToBytes(JSON.stringify([language, kind, source]))));
    return block.node.type.schema.marks.aiGrammarIgnore.create({ key });
  };
  const anchorFor = (from, to, kind) => ({ from, to, mark: markFor(kind, text.slice(from, to)) });
  const legacy = anchorFor(from, to, kind);
  let anchor = legacy;
  let quotePosition = from;
  const gap = insertion && /\s/u.test(inserted) && /[\p{L}\p{N}]/u.test(inserted) &&
    wordInsertionAnchor(text, offset, original, replacement);
  if (gap) {
    anchor = anchorFor(gap.from, gap.to, gap.kind);
    // 0.23.0 saved either the literal insertion or (for "him having") a
    // wording change inside the adjacent word. Read both old mark shapes.
    anchor.legacy = [legacy, anchorFor(gap.from, gap.to, 'wording')];
    quotePosition = gap.kind === 'insert-words-before' ? gap.from : gap.to;
  } else if (kind === 'wording') {
    anchor = anchorFor(from, to, 'replace-wording');
    anchor.legacy = [legacy];
  }
  // A recheck may rewrite the rejected subject instead of inserting it.
  // Match that quote at the same edit position so another gap stays actionable.
  if (/[\p{L}\p{N}]/u.test(removed + inserted))
    anchor.quoteMark = markFor('quote:' + aiHintKind(hint.category), [original, quotePosition - offset]);
  return anchor;
}

function hasDismissal(block, anchor) {
  let covered = true, sameQuote = !!anchor.quoteMark;
  block.node.nodesBetween(anchor.from, anchor.to, child => {
    if (!child.isInline) return;
    if (!anchor.mark.isInSet(child.marks)) covered = false;
    if (sameQuote && !anchor.quoteMark.isInSet(child.marks)) sameQuote = false;
  });
  return covered || sameQuote;
}

export function withoutDismissedAIHints(doc, hints, language) {
  const blocks = hints.length >= 32 ? paragraphPositions(doc) : null;
  return hints.filter(hint => {
    const block = hintBlock(doc, hint.from, hint.to, blocks);
    if (!block || !paragraphData(block.node).hasDismissals) return true;
    const anchor = dismissalAnchor(block, hint, language);
    return !anchor || !(hasDismissal(block, anchor) || anchor.legacy?.some(old => hasDismissal(block, old)));
  });
}

export function ignoreAIGrammarTransaction(state, hint, language) {
  const hints = aiGrammarKey.getState(state)?.hints;
  const block = hint && hints?.includes(hint) && hintBlock(state.doc, hint.from, hint.to);
  const anchor = block && dismissalAnchor(block, hint, language);
  if (!anchor) throw new Error('This passage changed. Wait for a fresh grammar check.');
  const marks = anchor.quoteMark ? [anchor.mark, anchor.quoteMark] : [anchor.mark];
  block.node.nodesBetween(anchor.from, anchor.to, child => {
    if (child.isInline && child.marks.length + marks.filter(mark => !mark.isInSet(child.marks)).length > 64)
      throw new Error('This passage has reached the limit for overlapping annotations.');
  });
  const tr = state.tr;
  for (const mark of marks) tr.addMark(block.start + anchor.from, block.start + anchor.to, mark);
  return trackedReviewTransaction(closeHistory(tr)).setMeta(aiGrammarKey, hints.filter(item => item !== hint))
    .setMeta(ignoredAIGrammarHint, true).setMeta('historyLabel', 'Ignore AI grammar suggestion');
}

function issueRanges(hint) {
  const ranges = [{ from: hint.from, to: hint.to }];
  for (const peer of hint.related || []) {
    const from = hint.from + peer.offset;
    ranges.push({ from, to: from + peer.original.length });
  }
  return ranges;
}

export function touchesGrammarIssue(hint, ranges) {
  if (!ranges.length) return false;
  const intersects = (from, to) => ranges.some(range => from < range.to && range.from < to);
  return intersects(hint.from, hint.to) || !!hint.related?.some(peer => {
    const from = hint.from + peer.offset;
    return intersects(from, from + peer.original.length);
  });
}

function mapRelated(hint, tr, mappedStart, blocks) {
  let related = hint.related;
  if (!related?.length) return related;
  for (const [index, peer] of hint.related.entries()) {
    const start = hint.from + peer.offset;
    const from = tr.mapping.mapResult(start, 1), to = tr.mapping.mapResult(start + peer.original.length, -1);
    if (from.deletedAcross || to.deletedAcross || to.pos - from.pos !== peer.original.length) return null;
    const context = grammarContext(tr.doc, from.pos, to.pos, blocks);
    if (!context || context.text.slice(from.pos - context.from, to.pos - context.from) !== peer.original) return null;
    if (completedEdgeCorrection(peer, start, tr, from.pos, to.pos, blocks)) return null;
    const previous = hint.context && start >= hint.context.from && start + peer.original.length <= hint.context.to
      ? hint.context : grammarContext(tr.before, start, start + peer.original.length);
    if (!previous || changedWordBoundaries(previous, start, start + peer.original.length, context, from.pos, to.pos)) return null;
    const offset = from.pos - mappedStart;
    if (offset !== peer.offset) {
      if (related === hint.related) related = related.slice();
      related[index] = { ...peer, offset };
    }
  }
  return related;
}

// A manual prefix or suffix can complete the suggestion without touching its
// quote, e.g. typing the period after "Tues". Only inspect this occurrence.
function containsEdgeCorrection(doc, from, to, replacement, blocks) {
  const block = hintBlock(doc, from, to, blocks);
  if (!block) return false;
  const text = paragraphData(block.node).text;
  return text.slice(Math.max(0, to - block.start - replacement.length), from - block.start + replacement.length).includes(replacement);
}

function completedEdgeCorrection({ original, replacement }, start, tr, from, to, blocks) {
  return typeof replacement === 'string' && replacement.length > original.length && replacement.includes(original) &&
    containsEdgeCorrection(tr.doc, from, to, replacement, blocks) &&
    !containsEdgeCorrection(tr.before, start, start + original.length, replacement);
}

function changedWordBoundaries(before, start, end, next, from, to) {
  return insideWord(before.text, start - before.from) !== insideWord(next.text, from - next.from) ||
    insideWord(before.text, end - before.from) !== insideWord(next.text, to - next.from);
}

// Follow the supporting quote through edits on either side. Without one,
// keep the words of the original sentence while the writer extends its end.
function continuedContext(hint, context, next, mapping) {
  const quoted = hint.evidenceStart !== undefined;
  const includesLeftContext = quoted && hint.evidenceStart < 0;
  const start = includesLeftContext ? hint.from + hint.evidenceStart : context.from;
  const end = quoted ? hint.from + hint.evidenceEnd :
    Math.max(hint.to, context.from + context.text.replace(/[\s.!?…。！？"'”’\])}]+$/u, '').length);
  if (start < context.from || end > context.to || context.revisions) return null;
  const from = mapping.map(start, 1), to = mapping.map(end, -1);
  const left = from - next.from, right = to - next.from;
  const text = context.text.slice(start - context.from, end - context.from);
  if (left < 0 || (!includesLeftContext && left !== 0) || right > next.text.length ||
      to - from !== text.length || next.text.slice(left, right) !== text ||
      insideWord(next.text, left) || insideWord(next.text, right) ||
      (next.revisions && JSON.parse(next.revisions).some(([revisionStart, revisionEnd]) => revisionStart < right && left < revisionEnd))) return null;
  return from === context.from && to === context.to ? context : { from, to, text };
}

function changedAgreementSubject(hint, context, next, mapping) {
  const offset = hint.from - context.from;
  if (hint.category !== 'agreement-tense' && grammarEditFamily({ ...hint, from: offset, to: hint.to - context.from }, context.text) !== 'agreement') return false;
  const word = /([\p{L}\p{M}’'-]+)[ \t]+$/u.exec(context.text.slice(0, offset));
  if (!word) return false;
  const start = context.from + word.index;
  const from = mapping.map(start, 1) - next.from, to = mapping.map(start + word[1].length, -1) - next.from;
  return from < 0 || next.text.slice(from, to) !== word[1] || insideWord(next.text, from) || insideWord(next.text, to);
}

// Visible hints can await confirmation in place. A late reply for an older
// sentence must still establish its original context before adding a hint.
export function mapGrammarHint(hint, tr, blocks, alreadyShown = false) {
  if (!hint || !tr.docChanged) return hint;
  const applied = tr.getMeta?.(appliedGrammarHint);
  if (applied && touchesGrammarIssue(hint, applied.ranges)) return null;
  const context = hint.context || grammarContext(tr.before, hint.from, hint.to);
  if (!context) return null;
  const from = tr.mapping.mapResult(hint.from, 1), to = tr.mapping.mapResult(hint.to, -1);
  if (from.deletedAcross || to.deletedAcross || from.pos >= to.pos) return null;
  const next = grammarContext(tr.doc, from.pos, to.pos, blocks, context.word);
  if (!next || next.text.slice(from.pos - next.from, to.pos - next.from) !== hint.original) return null;
  if (completedEdgeCorrection(hint, hint.from, tr, from.pos, to.pos, blocks)) return null;
  const related = mapRelated(hint, tr, from.pos, blocks);
  if (related === null) return null;
  const start = tr.mapping.mapResult(context.from, 1), end = tr.mapping.mapResult(context.to, -1);
  if (start.deletedAcross || end.deletedAcross || next.from !== start.pos || next.to !== end.pos || next.text !== context.text || next.revisions !== context.revisions) {
    if ((!applied && !alreadyShown) || context.word || changedWordBoundaries(context, hint.from, hint.to, next, from.pos, to.pos)) return null;
    if (!applied) {
      // A suggested full stop belongs at the sentence end. Continuing past
      // that point must not offer to insert it in the middle of the new text.
      if (hint.category === 'punctuation' && hint.to === context.to && to.pos < next.to &&
          hint.replacement.startsWith(hint.original) && /^[.!?…。！？]+$/u.test(hint.replacement.slice(hint.original.length))) return null;
      const continued = continuedContext(hint, context, next, tr.mapping);
      if (continued) return hint.from === from.pos && hint.to === to.pos && continued === context && related === hint.related
        ? hint : { ...hint, from: from.pos, to: to.pos, context: continued, related };
      if (context.revisions !== next.revisions || changedAgreementSubject(hint, context, next, tr.mapping)) return null;
    }
    const checkedTogether = applied?.issueCheck && applied.issueCheck === hint.issueCheck && (hint.related !== undefined || applied.ranges.length > 1);
    return { ...hint, from: from.pos, to: to.pos, context: next, related, needsConfirmation: hint.needsConfirmation || !checkedTogether };
  }
  return from.pos === hint.from && to.pos === hint.to && next.from === context.from && next.to === context.to && related === hint.related
    ? hint : { ...hint, from: from.pos, to: to.pos, context: next, related };
}

// Collect without moving the caret. Long paragraphs are split only at sentence
// boundaries; an individual sentence over the request limit is left for review.
export function inlineGrammarPassages({ doc }) {
  const cached = passageCache.get(doc);
  if (cached) return cached;
  const passages = []; let paragraph = 0;
  doc.descendants((node, pos) => {
    if (node.type.spec.code || node.type.name === 'note') return false;
    if (!node.isTextblock) return;
    paragraph++;
    const data = paragraphData(node);
    if (!data.supported || data.revisions.length) return false;
    const add = (start, end) => {
      const text = data.text.slice(start, end);
      if (text.trim().length < 3) return;
      passages.push({ id: `paragraph-${pos + 1}-${start}`, chapterTitle: '', paragraph, text, from: pos + 1 + start, to: pos + 1 + end });
    };
    if (data.text.length <= 4000) add(0, data.text.length);
    else {
      let start = null, end = 0;
      for (const sentence of sentencesFor(data)) {
        if (start !== null && sentence.to - start > 4000) { add(start, end); start = null; }
        if (sentence.to - sentence.from > 4000) continue;
        if (start === null) start = sentence.from;
        end = sentence.to;
      }
      if (start !== null) add(start, end);
    }
    return false;
  });
  passageCache.set(doc, passages); return passages;
}

// Only the paragraph at the caret is sent. Notes, image captions, code and
// paragraphs with pending revisions are excluded, rather than flattening them.
export function inlineGrammarPassage(state, { forCache = false } = {}) {
  const { empty, $from, $to } = state.selection, block = $from.parent;
  if (!empty && !(forCache && $from.sameParent($to))) return null;
  if (!$from.depth || !block.isTextblock || block.type.spec.code || block.content.size > 4000) return null;
  let supported = true;
  block.forEach(child => {
    if (!child.isText && child.type.name !== 'hardBreak' || child.marks.some(mark => mark.type.name === 'trackedChange')) supported = false;
  });
  if (!supported) return null;
  const text = block.textBetween(0, block.content.size, '', '\n');
  if (!text.trim() || text.length < 8) return null;
  return { id: 'active-paragraph', chapterTitle: '', paragraph: 1, text, from: $from.start(), to: $from.end() };
}

let findingSequence = 0;
export function inlineGrammarFindings(result, passage, level = defaultInlineGrammarLevel) {
  if (!result?.findings?.length) return [];
  const hints = [];
  let sentences;
  for (const item of result?.findings || []) {
    if (item.passageId !== passage.id) continue;
    if (!Number.isInteger(item.start) || !Number.isInteger(item.end) || item.start < 0 || item.end <= item.start || item.end > passage.text.length) continue;
    if (typeof item.original !== 'string' || passage.text.slice(item.start, item.end) !== item.original || typeof item.replacement !== 'string' || item.replacement.length > 4000 || /[\r\n\0]/.test(item.replacement) || item.original === item.replacement) continue;
    if (!acceptsInlineFinding(level, item, passage.text) || hints.some(hint => passage.from + item.start < hint.to && passage.from + item.end > hint.from)) continue;
    // At the two gentlest levels, surrounding punctuation can turn a typo into an abbreviation.
    const word = item.category === 'spelling' && !protectsInlineNames(level) && spellingWord(passage.text, item.start, item.end, passage.from);
    const related = Array.isArray(item.related) && item.related.length < 48 && item.related.every(peer => {
      if (!Number.isInteger(peer?.offset) || typeof peer.original !== 'string' || !peer.original) return false;
      const start = item.start + peer.offset;
      return start >= 0 && (start >= item.end || start + peer.original.length <= item.start) && passage.text.startsWith(peer.original, start);
    }) ? item.related : undefined;
    const context = word || contextInText(passage.text, sentences ??= sentenceRanges(passage.text), item.start, item.end, passage.from);
    const hasEvidence = context && !word && Number.isInteger(item.evidenceStart) && item.evidenceStart <= 0 &&
      Number.isInteger(item.evidenceEnd) && item.evidenceEnd >= item.original.length &&
      passage.from + item.start + item.evidenceStart >= context.from && passage.from + item.start + item.evidenceEnd <= context.to;
    // A moved finding must not collide with a new finding at its old position.
    hints.push({ id: `ai-${++findingSequence}`, from: passage.from + item.start, to: passage.from + item.end,
      original: item.original, replacement: item.replacement, reason: typeof item.reason === 'string' ? item.reason.trim().slice(0, 800) : '', category: item.category, severity: item.severity,
      context, ...(hasEvidence && { evidenceStart: item.evidenceStart, evidenceEnd: item.evidenceEnd }),
      needsConfirmation: !!item.needsConfirmation, related, issueCheck: item.issueCheck });
  }
  return hints;
}

export function grammarHintForMenu(state, targetId, keyboard) {
  const hints = aiGrammarKey.getState(state)?.hints || [];
  if (!keyboard) return hints.find(hint => hint.id === targetId);
  const { from, to, empty } = state.selection;
  return hints.find(hint => hint.from <= from && from < hint.to && to <= hint.to)
    || (empty ? hints.find(hint => hint.to === from) : undefined);
}

// Send only a short display preview to the native menu. The editor retains
// the complete finding; a change too long to show in full opens review first.
export function grammarMenuPreview({ original, replacement }) {
  const wording = value => /^ +$/.test(value) ? (value.length === 1 ? '1 space' : value.length + ' spaces')
    : value.replace(/\n/g, '↵').replace(/\t/g, '⇥').replace(/^ +| +$/g, spaces => '␣'.repeat(spaces.length));
  const before = wording(original), after = wording(replacement);
  if (/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(before + after)) return { preview: '', reviewOnly: true };
  const change = replacement === '' ? 'Remove “' + before + '”' : before + ' → ' + after;
  if ([...change].length <= 52) return { preview: change, reviewOnly: false };
  // Dropping shared whole words keeps a change at the end of a long phrase
  // visible. This is display-only; review still shows the entire finding.
  const words = text => text.match(/\s+|\S+/gu) || [], a = words(original), b = words(replacement);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (start < endA && start < endB && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const removed = wording(a.slice(start, endA).join('')), added = wording(b.slice(start, endB).join(''));
  const clip = (value, limit) => { const chars = Array.from(value); return chars.length <= limit ? value : chars.slice(0, limit - 1).join('') + '…'; };
  const preview = !added ? 'Remove “' + clip(removed, 36) + '”' : !removed ? 'Insert “' + clip(added, 36) + '”' : clip(removed, 23) + ' → ' + clip(added, 23);
  return { preview, reviewOnly: true };
}

export function aiGrammarTransaction(state, hint) {
  if (!hint || !aiGrammarKey.getState(state)?.hints.includes(hint) || hint.to > state.doc.content.size || state.doc.textBetween(hint.from, hint.to, '', '\n') !== hint.original) throw new Error('This passage changed. Wait for a fresh grammar check.');
  return grammarCorrectionTransaction(state, hint, `Apply AI ${aiHintKind(hint.category)} hint`);
}

// Both local and AI suggestions must preserve marks, comments, tracked edits
// and exact source positions. Neither checker may replace stale text.
export function grammarCorrectionTransaction(state, hint, label = 'Apply local grammar hint') {
  if (!hint || typeof hint.original !== 'string' || typeof hint.replacement !== 'string' || hint.from < 0 || hint.to <= hint.from || hint.to > state.doc.content.size || state.doc.textBetween(hint.from, hint.to, '', '\n') !== hint.original) throw new Error('This passage changed. Wait for a fresh grammar check.');
  const finish = tr => closeHistory(tr).setMeta('historyLabel', label).setMeta(appliedGrammarHint,
    { ranges: issueRanges(hint), issueCheck: hint.related && hint.issueCheck });
  const uniformMarks = (from, to) => {
    let marks;
    state.doc.nodesBetween(from, to, node => {
      if (!node.isInline) return;
      if (!node.isText) throw new Error('Review changes to line breaks in the proofreading dialog.');
      const current = withoutAIGrammarIgnore(node.marks);
      if (marks && !Mark.sameSet(marks, current)) throw new Error('This correction crosses formatting or comment boundaries. Review it manually to preserve them.');
      marks = current;
    });
    return marks || [];
  };
  if (trackModeKey.getState(state)) {
    const marks = uniformMarks(hint.from, hint.to);
    const transaction = suggestText(state, hint.from, hint.to, hint.replacement);
    if (!transaction) throw new Error('Review the existing tracked change before correcting this passage.');
    if (hint.replacement) {
      const insertion = transaction.doc.nodeAt(hint.to), revision = insertion?.marks.find(mark => mark.type.name === 'trackedChange');
      if (!revision) throw new Error('This tracked correction is no longer valid.');
      transaction.removeMark(hint.to, hint.to + hint.replacement.length);
      for (const mark of [...marks, revision]) transaction.addMark(hint.to, hint.to + hint.replacement.length, mark);
    }
    return finish(transaction);
  }
  // Keep unchanged characters in their original runs. Refuse an individual
  // changed span that crosses a formatting/comment boundary instead of moving
  // that boundary or flattening the whole suggested phrase.
  const edits = []; let offset = 0, pending;
  const flush = () => { if (pending) edits.push(pending); pending = null; };
  for (const part of diffChars(hint.original, hint.replacement)) {
    if (part.added || part.removed) {
      if (!pending) pending = { from: hint.from + offset, to: hint.from + offset, text: '' };
      if (part.added) pending.text += part.value;
      else { offset += part.value.length; pending.to = hint.from + offset; }
    } else { flush(); offset += part.value.length; }
  }
  flush();
  for (const edit of edits) {
    if (edit.to > edit.from) edit.marks = uniformMarks(edit.from, edit.to);
    else {
      const $at = state.doc.resolve(edit.from), before = withoutAIGrammarIgnore($at.nodeBefore?.marks || []), after = withoutAIGrammarIgnore($at.nodeAfter?.marks || []);
      if (edit.from === hint.from) edit.marks = after;
      else if (edit.from === hint.to) edit.marks = before;
      else if (Mark.sameSet(before, after)) edit.marks = before;
      else throw new Error('This insertion is on a formatting or comment boundary. Review it manually to preserve that boundary.');
    }
  }
  const tr = state.tr;
  for (const edit of edits.reverse()) tr.replaceWith(edit.from, edit.to, edit.text ? state.schema.text(edit.text, edit.marks) : []);
  return finish(tr);
}
