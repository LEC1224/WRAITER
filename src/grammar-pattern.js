import { grammarDismissal } from './grammar-dismissal.js';

const wordCharacter = /[\p{L}\p{M}\p{N}_’'-]/u;
const word = /[\p{L}\p{N}_]+(?:[’'-][\p{L}\p{N}_]+)*/gu;
const boundary = /[.!?…\n\r\ufffc]/u;

function wholePhrase(text, start, phrase) {
  if (start < 0 || !text.startsWith(phrase, start)) return false;
  const end = start + phrase.length;
  return !(start && wordCharacter.test(phrase[0]) && wordCharacter.test(text[start - 1])) &&
    !(end < text.length && wordCharacter.test(phrase.at(-1)) && wordCharacter.test(text[end]));
}

export function flaggedOccurrences(example, original) {
  if (!original) return [];
  const matches = [];
  for (let at = example.indexOf(original); at >= 0; at = example.indexOf(original, at + 1)) {
    matches.push(at);
  }
  return matches;
}

export function enoughWording(example) {
  return typeof example === 'string' && (example.match(word) || []).length >= 2;
}

// Use a bounded excerpt for display and, for predictions without a verified
// construction, as the literal phrase to match. Never cross sentence or atom boundaries.
export function grammarScope(text, hint) {
  const { from, to } = grammarDismissal(hint);
  let start = from, end = to;
  if (hint.evidence && hint.evidence.from >= 0 && hint.evidence.from <= from &&
      hint.evidence.to >= to && hint.evidence.to <= text.length &&
      (hint.evidence.from < from || hint.evidence.to > to || enoughWording(text.slice(from, to)))) {
    start = hint.evidence.from;
    end = hint.evidence.to;
  } else {
    const left = text.slice(Math.max(0, from - 120), from).split(boundary).at(-1);
    const right = text.slice(to, to + 120).split(boundary)[0];
    const preceding = [...left.matchAll(word)].slice(-3);
    const following = [...right.matchAll(word)].slice(0, 3);
    if (preceding.length) start -= left.length - preceding[0].index;
    if (following.length) end += following.at(-1).index + following.at(-1)[0].length;
    // A bounded slice can start or end inside a long word.
    if (start && wordCharacter.test(text[start - 1]) && wordCharacter.test(text[start])) start = from;
    if (end < text.length && wordCharacter.test(text[end - 1]) && wordCharacter.test(text[end])) end = to;
  }
  const example = text.slice(start, end);
  const pattern = typeof hint.pattern === 'string' && hint.pattern.length <= 256 && hint.pattern;
  if (!pattern && !enoughWording(example)) return null;
  return pattern ? { kind: 'pattern', id: pattern, example, offset: from - start } :
    { kind: 'phrase', example, offset: from - start };
}

export function scopeKey(editKey, scope) {
  if (!scope) return null;
  return JSON.stringify(scope.kind === 'pattern' ? [editKey, 'pattern', scope.id] :
    [editKey, 'phrase', scope.example, scope.offset]);
}

export function scopedEditKey(hint, scope) {
  // Named diagnostics can describe different subjects in their messages.
  // Their construction and flagged wording still identify the same warning.
  return hint.replacement === null && scope?.kind === 'pattern'
    ? JSON.stringify([hint.category, hint.original.toLowerCase(), 'review', scope.id])
    : grammarDismissal(hint).key;
}

// Different engines sometimes replace a whole phrase to make the same edit
// to one word. Compare the actual text change before applying an exception.
export function editAt(hint, text) {
  if (typeof hint.replacement !== 'string') return JSON.stringify([hint.from, hint.to, hint.rule, hint.reason]);
  const { original, replacement } = hint;
  let left = 0;
  while (left < original.length && left < replacement.length && original[left] === replacement[left]) left++;
  let right = 0;
  while (right < original.length - left && right < replacement.length - left &&
    original[original.length - right - 1] === replacement[replacement.length - right - 1]) right++;
  let from = hint.from + left, to = hint.to - right;
  const inserted = replacement.slice(left, replacement.length - right);
  if (!inserted && from < to) {
    const limit = Math.max(0, from - 120);
    while (from > limit && text[from - 1] === text[to - 1]) { from--; to--; }
  }
  return JSON.stringify([from, to, inserted]);
}

export function matchesGrammarException(index, hint, text) {
  if (!index?.size) return false;
  const { key, from } = grammarDismissal(hint);
  if (hint.replacement === null && hint.pattern && index.has(scopedEditKey(hint, { kind: 'pattern', id: hint.pattern }))) return true;
  return index.get(key)?.some(scope => scope.kind === 'pattern' ? scope.id === hint.pattern :
    wholePhrase(text, from - scope.offset, scope.example)) || false;
}
