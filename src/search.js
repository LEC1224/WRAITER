import { Fragment } from '@tiptap/pm/model';
import { Mapping, StepMap, Transform } from '@tiptap/pm/transform';
import { editorialSchema } from '../electron/editor-schema.mjs';
import { RE2JS } from 're2js';

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = (query, options) => options.wildcard ? [...String(query)].map(char => char === '?' ? '[^\\n\\uFFFC]' : literal(char)).join('') : literal(String(query));
const regexCache = new Map();
function compiledRegex(query, caseSensitive) {
  const key = `${caseSensitive}:${query}`;
  if (regexCache.has(key)) return regexCache.get(key);
  let value = null;
  try { if (query.length > 500) throw new Error(); value = RE2JS.compile(query, caseSensitive ? 0 : RE2JS.CASE_INSENSITIVE); if (value.programSize() > 10000) value = null; } catch { /* Incomplete patterns are normal while typing. */ }
  if (regexCache.size > 30) regexCache.clear(); regexCache.set(key, value); return value;
}
export const searchPatternError = (query, options = {}) => options.regex && query && !compiledRegex(query, !!options.caseSensitive) ? 'Invalid or unsupported regular expression. Patterns use RE2 syntax; lookaround and backreferences are not supported.' : '';
function prepareMatcher(query, options) {
  return options.regex ? compiledRegex(query, !!options.caseSensitive) : new RegExp(pattern(query, options), options.caseSensitive ? 'gu' : 'giu');
}
function* matchesIn(text, query, options, prepared = prepareMatcher(query, options)) {
  if (options.regex) {
    if (!prepared) return;
    const matcher = prepared.matcher(text);
    while (matcher.find()) {
      const value = matcher.group(); if (!value.length) continue;
      yield { 0: value, index: matcher.start(), captures: Array.from({ length: matcher.groupCount() + 1 }, (_, i) => matcher.group(i) || '') };
    }
  } else {
    const expression = prepared;
    expression.lastIndex = 0;
    let match; while ((match = expression.exec(text))) yield match;
  }
}
export function replacementForMatch(match, replacement) {
  return match.captures ? replacement.replace(/\$([$&]|\d{1,2})/g, (all, group) => group === '$' ? '$' : group === '&' ? match.text : Number(group) < match.captures.length ? match.captures[Number(group)] : all) : replacement;
}
function hasFormatting(doc, from, to, format) {
  if (!format) return true;
  let found = false, all = true;
  doc.nodesBetween(from, to, node => {
    if (!node.isText) return;
    found = true;
    if (!node.marks.some(mark => mark.type.name === format || format === 'highlight' && mark.type.name === 'textStyle' && !!mark.attrs.backgroundColor)) all = false;
  });
  return found && all;
}
const wordCharacter = /[\p{L}\p{N}\p{M}\p{Pc}'\u2019\u200c\u200d]/u;
const leafText = node => node.type.name === 'hardBreak' ? '\n' : '\uFFFC';
const documentCache = new WeakMap(), searchCache = new WeakMap(), textBlockCache = new WeakMap(), regexBlockCache = new WeakMap();
function textForBlock(node) {
  let text = textBlockCache.get(node);
  if (text === undefined) { text = node.textBetween(0, node.content.size, '', leafText); textBlockCache.set(node, text); }
  return text;
}
function documentFor(schema, content) {
  let documents = documentCache.get(schema);
  if (!documents) { documents = new WeakMap(); documentCache.set(schema, documents); }
  let parsed = documents.get(content);
  if (!parsed) { parsed = schema.nodeFromJSON(content); documents.set(content, parsed); }
  return parsed;
}
function characterBefore(text, position) {
  if (!position) return '';
  const last = text.charCodeAt(position - 1);
  const start = last >= 0xdc00 && last <= 0xdfff && position > 1 ? position - 2 : position - 1;
  return text.slice(start, position);
}
function characterAfter(text, position) {
  return position < text.length ? String.fromCodePoint(text.codePointAt(position)) : '';
}

// A document edit replaces only its changed textblock. Regex matching can be
// comparatively expensive, so keep complete results relative to immutable
// blocks and adjust their positions when the surrounding document moves.
function regexMatchesForBlock(node, text, query, options, matcher, signature, maximum) {
  const cached = regexBlockCache.get(node);
  if (cached?.signature === signature) return cached.matches;
  const matches = []; let complete = true;
  for (const match of matchesIn(text, query, options, matcher)) {
    if (matches.length >= maximum) { complete = false; break; }
    const end = match.index + match[0].length;
    if (options.wholeWord && (wordCharacter.test(characterBefore(text, match.index)) || wordCharacter.test(characterAfter(text, end)))) continue;
    if (match[0].includes('\uFFFC') || !hasFormatting(node, match.index, end, options.format)) continue;
    matches.push({ from: match.index, to: end, captures: match.captures, snippet: searchSnippet(text, match.index, end) });
  }
  if (complete) regexBlockCache.set(node, { signature, matches });
  return matches;
}

// Matches stay in ProseMirror's original UTF-16 positions even when a phrase
// spans differently formatted runs. The optional single-character wildcard is
// deliberately limited, so user patterns cannot trigger regex backtracking.
export function findTextMatches(doc, query, maximum = 2000, options = {}) {
  if (maximum && typeof maximum === 'object') { options = maximum; maximum = 2000; }
  return findMatches(doc, query, maximum, options, false);
}

// Build snippets while visiting each block. Resolving both endpoints from the
// document for every hit repeatedly walks the chapter's top-level children.
function findMatches(doc, query, maximum, options, includeSnippets) {
  if (!query || !doc || maximum <= 0) return [];
  const matches = [], matcher = prepareMatcher(query, options);
  if (!matcher) return matches;
  const signature = options.regex ? JSON.stringify([query, !!options.caseSensitive, !!options.wholeWord, options.format || '']) : null;
  doc.descendants((node, pos) => {
    if (matches.length >= maximum) return false;
    if (!node.isTextblock) return;
    const text = textForBlock(node);
    if (options.regex) {
      for (const match of regexMatchesForBlock(node, text, query, options, matcher, signature, maximum - matches.length)) {
        if (matches.length >= maximum) break;
        matches.push({ from: pos + 1 + match.from, to: pos + 1 + match.to, captures: match.captures, ...(includeSnippets ? { snippet: match.snippet } : {}) });
      }
      return false;
    }
    for (const match of matchesIn(text, query, options, matcher)) {
      if (matches.length >= maximum) break;
      const end = match.index + match[0].length;
      if (options.wholeWord && (wordCharacter.test(characterBefore(text, match.index)) || wordCharacter.test(characterAfter(text, end)))) continue;
      // Inline objects use one placeholder position. A search must not replace
      // a picture just because its placeholder happens to occur in a query.
      if (match[0].includes('\uFFFC')) continue;
      // The match is wholly inside this block, so checking its local text
      // avoids walking from the chapter root for every formatted result.
      if (!hasFormatting(node, match.index, end, options.format)) continue;
      matches.push({ from: pos + 1 + match.index, to: pos + 1 + end, ...(match.captures ? { captures: match.captures } : {}), ...(includeSnippets ? { snippet: searchSnippet(text, match.index, end) } : {}) });
    }
    return false;
  });
  return matches;
}

// Validate only the selected passage, using the same literal, Unicode and
// whole-word rules as Find. This also covers results beyond the display limit.
export function matchesTextRange(doc, from, to, query, options = {}) {
  if (!doc || !query || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to > doc.content.size) return false;
  const start = doc.resolve(from), end = doc.resolve(to);
  if (!start.sameParent(end) || !start.parent.isTextblock) return false;
  const text = textForBlock(start.parent);
  let match;
  for (const candidate of matchesIn(text, query, options)) { if (candidate.index >= start.parentOffset) { match = candidate; break; } }
  if (!match || match.index !== start.parentOffset || match.index + match[0].length !== end.parentOffset || match[0].includes('\uFFFC')) return false;
  return hasFormatting(doc, from, to, options.format) && (!options.wholeWord || !(wordCharacter.test(characterBefore(text, match.index)) || wordCharacter.test(characterAfter(text, end.parentOffset))));
}

function searchSnippet(text, from, to) {
  const before = text.slice(Math.max(0, from - 44), from);
  const after = text.slice(to, to + 44);
  return { before: (from > 44 ? '…' : '') + before, match: text.slice(from, to), after: after + (to + 44 < text.length ? '…' : '') };
}

// activeDoc is optional and lets callers search the current editor tree before
// its JSON snapshot has reached project state. Result ordering follows chapters.
export function findManuscriptMatches(project, query, { scope = 'manuscript', chapterId, caseSensitive = false, wholeWord = false, wildcard = false, regex = false, format = '', maximum = Infinity, schema = editorialSchema, activeDoc } = {}) {
  if (!project || !query || maximum <= 0) return [];
  const results = [];
  project.chapters.forEach((chapter, chapterIndex) => {
    if (results.length >= maximum || scope === 'chapter' && chapter.id !== chapterId) return;
    const doc = activeDoc && chapter.id === chapterId ? activeDoc : documentFor(schema, chapter.content);
    const signature = JSON.stringify([query, caseSensitive, wholeWord, wildcard, regex, format]);
    let cached = searchCache.get(doc);
    if (cached?.signature !== signature) {
      cached = { signature, matches: findMatches(doc, query, Infinity, { caseSensitive, wholeWord, wildcard, regex, format }, true) };
      searchCache.set(doc, cached);
    }
    for (const match of cached.matches) {
      if (results.length >= maximum) break;
      results.push({ ...match, id: `${chapter.id}:${match.from}:${match.to}`, chapterId: chapter.id, chapterTitle: chapter.title || `Chapter ${chapterIndex + 1}`, chapterIndex, text: match.snippet.match });
    }
  });
  return results;
}

export function groupSearchResults(results) {
  const groups = new Map();
  for (const result of results) {
    if (!groups.has(result.chapterId)) groups.set(result.chapterId, { chapterId: result.chapterId, chapterTitle: result.chapterTitle, results: [] });
    groups.get(result.chapterId).results.push(result);
  }
  return [...groups.values()];
}

export class SearchReplaceError extends Error {
  constructor(message = 'The manuscript changed after this preview. Search again before replacing.') { super(message); this.name = 'SearchReplaceError'; }
}

// Walk the chapter once in document order. Re-resolving each hit from the root
// repeatedly scans large chapters, even though results are already sorted.
function prepareReplacements(doc, ordered, replacement) {
  let previousEnd = -1;
  for (const match of ordered) {
    if (!Number.isInteger(match.from) || !Number.isInteger(match.to) || match.from < 0 || match.to <= match.from || match.to > doc.content.size || match.from < previousEnd || typeof match.text !== 'string') throw new SearchReplaceError('The search preview contains an invalid or overlapping match. Search again before replacing.');
    previousEnd = match.to;
  }
  const prepared = [], ancestors = []; let index = 0;
  doc.descendants((node, pos) => {
    while (ancestors.length && pos >= ancestors.at(-1).end) ancestors.pop();
    if (!node.isTextblock) { if (!node.isLeaf) ancestors.push({ node, end: pos + node.nodeSize }); return; }
    const start = pos + 1, end = start + node.content.size;
    while (index < ordered.length && ordered[index].from <= end) {
      const match = ordered[index++], from = match.from - start, to = match.to - start;
      if (from < 0 || to > node.content.size || node.textBetween(from, to, '', leafText) !== match.text || match.text.includes('\uFFFC')) throw new SearchReplaceError();
      const value = replacementForMatch(match, replacement);
      if (value === match.text) continue;
      const marks = [...(node.nodeAt(from)?.marks || node.resolve(from).marks())];
      // Preserve every overlapping comment anchor across a mixed-format match.
      const addAnchors = current => {
        for (const mark of current.marks) if (mark.type.name === 'commentAnchor' && !marks.some(existing => existing.eq(mark))) marks.push(mark);
      };
      for (const ancestor of ancestors) addAnchors(ancestor.node);
      addAnchors(node);
      node.nodesBetween(from, to, addAnchors);
      prepared.push({ from: match.from, to: match.to, value, marks });
    }
    return false;
  });
  if (index !== ordered.length) throw new SearchReplaceError();
  return prepared;
}

// Copy untouched inline nodes directly and cut only text runs at edit boundaries.
// Both cursors move forward, including when a single rich paragraph has many hits.
function replaceBlock(block, start, edits, first, last, schema) {
  const content = [];
  let index = 0, childStart = 0, offset = 0;
  function advance(end, copy) {
    while (offset < end) {
      const child = block.child(index), childEnd = childStart + child.nodeSize;
      const next = Math.min(end, childEnd);
      if (copy) content.push(offset === childStart && next === childEnd ? child : child.cut(offset - childStart, next - childStart));
      offset = next;
      if (offset === childEnd) { index++; childStart = childEnd; }
    }
  }
  for (let i = first; i < last; i++) {
    const edit = edits[i];
    advance(edit.from - start, true);
    if (edit.value) content.push(schema.text(edit.value, edit.marks));
    advance(edit.to - start, false);
  }
  advance(block.content.size, true);
  return block.copy(Fragment.fromArray(content));
}

function replaceChapter(doc, edits, chapterId, schema) {
  let cursor = 0;
  function visit(node, start) {
    const end = start + node.content.size;
    if (cursor >= edits.length || edits[cursor].from >= end || node.isLeaf) return node;
    if (node.isTextblock) {
      const first = cursor;
      while (cursor < edits.length && edits[cursor].from < end) cursor++;
      return replaceBlock(node, start, edits, first, cursor, schema);
    }
    const children = [];
    node.forEach((child, offset) => children.push(visit(child, start + offset + 1)));
    return node.copy(Fragment.fromArray(children));
  }
  const result = visit(doc, 0), mapping = new Mapping();
  result.check();
  // Match ProseMirror's association at touching replacements and deletions.
  for (let i = edits.length - 1; i >= 0; i--) {
    const edit = edits[i];
    mapping.appendMap(new StepMap([edit.from, edit.to - edit.from, edit.value.length]));
  }
  let transform;
  return {
    chapterId, doc: result, mapping,
    // Callers inspecting individual steps can still obtain the original
    // Transform. Normal editor saves need only the result and cursor mapping.
    get transform() {
      if (!transform) {
        transform = new Transform(doc);
        for (let i = edits.length - 1; i >= 0; i--) {
          const edit = edits[i];
          transform.replaceWith(edit.from, edit.to, edit.value ? schema.text(edit.value, edit.marks) : []);
        }
      }
      return transform;
    }
  };
}

// Each chapter is staged immutably. A stale match aborts the whole operation.
export function replaceManuscriptMatches(project, results, replacement, { schema = editorialSchema } = {}) {
  if (typeof replacement !== 'string') throw new SearchReplaceError('Replacement text must be a string.');
  if (!results.length) return { project, count: 0, changedChapterIds: [], changes: [] };
  const groups = groupSearchResults(results), staged = [];
  const chapters = new Map(project.chapters.map(chapter => [chapter.id, chapter]));
  for (const group of groups) {
    const chapter = chapters.get(group.chapterId);
    if (!chapter) throw new SearchReplaceError();
    const doc = documentFor(schema, chapter.content), ordered = [...group.results].sort((a, b) => a.from - b.from);
    const prepared = prepareReplacements(doc, ordered, replacement);
    if (prepared.length) staged.push(replaceChapter(doc, prepared, chapter.id, schema));
  }
  const changed = new Map(staged.map(change => [change.chapterId, change.doc.toJSON()]));
  return {
    project: changed.size ? { ...project, chapters: project.chapters.map(chapter => changed.has(chapter.id) ? { ...chapter, content: changed.get(chapter.id) } : chapter) } : project,
    count: results.length, changedChapterIds: [...changed.keys()], changes: staged
  };
}
