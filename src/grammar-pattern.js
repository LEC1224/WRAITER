import { grammarDismissal } from './grammar-dismissal.js';
import { englishGrammarRole, generateGrammarCandidates, learnedConstruction } from './grammar-model.js';
import { grammarHints } from './local-grammar-rules.js';
import { protectedHaveEdit } from './grammar-verb-groups.js';

const wordCharacter = /[\p{L}\p{M}\p{N}_’'-]/u;
const word = /[\p{L}\p{M}\p{N}_]+(?:[’'-][\p{L}\p{M}\p{N}_]+)*/gu;
const token = new RegExp(word.source + '|[^\\s]', 'gu');
const hasLetterOrNumber = /[\p{L}\p{M}\p{N}_]/u;
const boundary = /[.!?…\n\r\ufffc]/u;
const auxiliaryBefore = /\b(can['’]t|won['’]t|cannot|did|do|does|have|has|had|to|may|might|can|could|must|will|would|shall|should)(?:n['’]t)?(?:[ \t]+(?:i|you|he|she|it|we|they))?(?:[ \t]+(?:not|never|ever|already|just|still|often|also|always|sometimes|yet|[a-z]+ly)){0,3}[ \t]+$/iu;
const lexicalForm = value => value.normalize('NFC').replaceAll('’', "'").toLowerCase();

function precedingAuxiliary(before) {
  const found = auxiliaryBefore.exec(before)?.[1];
  if (!found) return null;
  const form = lexicalForm(found);
  if (form === 'cannot' || form === "can't") return 'can';
  return form === "won't" ? 'will' : form;
}

function precedingHead(before) {
  const phrase = before.match(/(?:[\p{L}\p{M}\p{N}_’'-]+[ \t]+)+$/u)?.[0];
  if (!phrase) return null;
  const words = phrase.trimEnd().split(/[ \t]+/u);
  const head = words.findLast(value => !['adverb', 'negation'].includes(englishGrammarRole(value)));
  return head ? lexicalForm(head) : null;
}

function canonicalPattern(id, replacement) {
  // Earlier house IDs included the particular auxiliary, governing verb or
  // example noun. Keep distinctions that change the construction itself.
  if (id.startsWith('repeated-auxiliary/')) return 'repeated-auxiliary';
  if (id.startsWith('interrupted-infinitive/')) return 'interrupted-infinitive';
  if (id.startsWith('article/') && /^(?:a|an)$/iu.test(replacement)) return 'article/' + replacement.toLowerCase();
  if (id === 'noun-agreement' && /^(?:is|was|are|were)$/iu.test(replacement)) {
    return id + (/^(?:is|was)$/iu.test(replacement) ? '/singular' : '/plural');
  }
  return id;
}

// A neural tag such as $DELETE says nothing about why the edit was proposed.
// Identify the operation and the grammatical roles on either side of its
// actual target. Unknown roles and punctuation cannot stand in for a word.
function contextualPattern(text, hint) {
  const { from, to, original } = grammarDismissal(hint);
  if (!original || typeof hint.replacement !== 'string' || protectedHaveEdit(text, hint)) return null;
  const left = text.slice(Math.max(0, from - 120), from).match(/(?:[\p{L}\p{M}\p{N}_’'-]+[ \t]+){1,3}$/u)?.[0].trim().split(/[ \t]+/u).reverse() || [];
  const right = text.slice(to, to + 120).match(/^(?:[ \t]+[\p{L}\p{M}\p{N}_’'-]+){1,3}/u)?.[0].trim().split(/[ \t]+/u) || [];
  const target = original.trim().toLowerCase(), replacement = hint.replacement.trim().toLowerCase();
  const role = englishGrammarRole(target);
  if (!replacement && [left[0], right[0]].some(word => word?.toLowerCase() === target)) {
    return ['have', 'be'].includes(role) ? 'repeated-auxiliary' : 'context/repeated-word';
  }
  const slots = words => {
    const roles = words.map(englishGrammarRole);
    while (roles.length > 1 && roles[0] === 'adverb') roles.shift();
    return roles;
  };
  const before = slots(left), after = slots(right);
  let context;
  if (before[0] && after[0]) context = [before[0], after[0]];
  else if (!left.length && after[0] && after[1]) context = ['start', after[0], after[1]];
  else if (!right.length && before[0] && before[1]) context = [before[1], before[0], 'end'];
  else return null;
  const tag = hint.rule?.replace(/^neural:/u, '') || '';
  let edit;
  if (tag.startsWith('$TRANSFORM_')) edit = tag;
  else if (tag.startsWith('$APPEND_') && role) edit = 'append/' + role + '/' + tag.slice(8);
  else if (!replacement) edit = 'delete/' + (['have', 'be', 'do', 'modal'].includes(role) ? role : target);
  else edit = 'replace/' + target + '/' + replacement;
  const id = ['context', edit, ...context].join('/');
  return id.length <= 256 ? id : null;
}

function sharedEnglishPattern(text, hint) {
  const rule = hint.rule || '';
  if (rule === 'harper:DidPast' || rule === 'lt:DID_PAST') return 'did-base';
  if (rule === 'lt:MODAL_OF') return 'modal-of';
  if (rule === 'lt:WRAITER_SINGULAR_HEAD_PP') return 'agreement-across-pp/singular';
  if (rule === 'lt:WRAITER_PLURAL_HEAD_PP') return 'agreement-across-pp/plural';
  if (rule === 'learned:agreement' || rule === 'lt:PERS_PRONOUN_AGREEMENT') {
    const subject = precedingHead(text.slice(Math.max(0, hint.from - 120), hint.from));
    const roles = { 'first-person': 'first', 'singular-subject': 'singular', 'plural-subject': 'plural', 'second-person': 'second' };
    const form = subject && roles[englishGrammarRole(subject)];
    if (form) return 'pronoun-agreement/' + form;
  }
  const base = /^(?:learned:(?:regular-)?base-form|lt:(?:AUXILIARY_DO_WITH_INCORRECT_VERB_FORM|MD_BASEFORM|CAN_I_VBD)|harper:InflectedVerbAfterTo|neural:\$TRANSFORM_VERB_[A-Z]+_VB)$/u.test(rule);
  const participle = /^(?:learned:participle|lt:HAVE_PART_AGREEMENT|harper:SimplePastToPastParticiple|neural:\$TRANSFORM_VERB_[A-Z]+_VBN)$/u.test(rule);
  if (base || participle) {
    const before = text.slice(Math.max(0, hint.from - 120), hint.from);
    const verb = precedingAuxiliary(before);
    if (participle && /^(?:have|has|had)$/u.test(verb)) return 'participle-after-have';
    if (base && verb) {
      if (verb === 'did') return 'did-base';
      if (verb === 'to') return 'base-after-to';
      if (englishGrammarRole(verb) === 'modal') return 'base-after-modal';
    }
  }
  return null;
}

export function grammarPatternId(text, hint, language = 'en') {
  if (hint.category !== 'grammar') return null;
  const english = /^en(?:-|$)/iu.test(language);
  const named = typeof hint.pattern === 'string' && hint.pattern && hint.pattern.length <= 256;
  if (named && !hint.pattern.startsWith('lt6.8/')) return canonicalPattern(hint.pattern, hint.replacement);
  const shared = english && sharedEnglishPattern(text, hint);
  if (shared) return shared;
  if (named) return hint.pattern;
  const rule = hint.rule || '';
  // Harper identifies its individual linter. LanguageTool XML rules carry
  // their full subrule above; its remaining native checks have a named rule.
  if (rule === 'harper:NounVerbConfusion') {
    return typeof hint.replacement === 'string' ? rule + '/' + hint.original.toLowerCase() + '/' + hint.replacement.toLowerCase() : null;
  }
  if (/^(?:harper|lt):[\w.-]+$/u.test(rule)) return rule;
  if (!english) return null;
  if (/^learned:(?:agreement|base-form|regular-base-form|local-number-agreement|noun-agreement|subject-case|contextual-homophone|finite-verb-form|countability|mass-noun)$/u.test(rule)) return null;
  if (rule.startsWith('learned:')) return rule;
  return rule.startsWith('neural:') ? contextualPattern(text, hint) : null;
}

// Checkers can underline a single verb or replace a longer phrase to make
// the same correction. Strip unchanged tokens to locate the affected words.
// For an insertion, the neighboring source words identify where it belongs.
function editWords(original, replacement) {
  const tokens = [...original.matchAll(token)];
  if (!tokens.length) return null;
  let first = 0, end = tokens.length;
  if (typeof replacement === 'string') {
    const fixed = replacement.match(token) || [];
    const casingOnly = end === fixed.length && tokens.every((part, i) => lexicalForm(part[0]) === lexicalForm(fixed[i]));
    const same = (a, b) => casingOnly ? a === b : lexicalForm(a) === lexicalForm(b);
    while (first < end && first < fixed.length && same(tokens[first][0], fixed[first])) first++;
    let tail = fixed.length;
    while (end > first && tail > first && same(tokens[end - 1][0], fixed[tail - 1])) { end--; tail--; }
    if (first === tokens.length && first === fixed.length) return null;
    if (!tokens.slice(first, end).some(part => hasLetterOrNumber.test(part[0]))) {
      first = Math.max(0, first - 1);
      end = Math.min(tokens.length, end + 1);
    }
  }
  const affected = tokens.slice(first, end).filter(part => hasLetterOrNumber.test(part[0]));
  if (!affected.length) return null;
  const last = affected.at(-1);
  return { words: affected.map(part => lexicalForm(part[0])).join(' '),
    from: affected[0].index, to: last.index + last[0].length };
}

// A token model can propose “gone” where a question rule proposes “go”.
// Both are verb inflections at the same occurrence of “went”. Let the named
// checker identify its construction even when the model wins the ranking.
export function grammarPatternIds(text, hints, language) {
  const ids = new Map(), modelVerbs = [];
  for (const hint of hints) {
    if (hint.category !== 'grammar') continue;
    ids.set(hint, grammarPatternId(text, hint, language));
    if (hint.rule?.startsWith('neural:$TRANSFORM_VERB_')) modelVerbs.push(hint);
  }
  if (!modelVerbs.length) return ids;
  const governed = new Map();
  for (const [hint, id] of ids) {
    if (hint.rule?.startsWith('neural:') || !['did-base', 'base-after-modal', 'base-after-to', 'participle-after-have'].includes(id)) continue;
    const edit = editWords(hint.original, hint.replacement);
    if (!edit) continue;
    const range = (hint.from + edit.from) + ':' + (hint.from + edit.to);
    governed.set(range, governed.has(range) && governed.get(range) !== id ? null : id);
  }
  for (const hint of modelVerbs) {
    const id = governed.get(hint.from + ':' + hint.to);
    if (id) ids.set(hint, id);
  }
  return ids;
}

// The construction describes the relationship. Bind its lexical target and,
// where both sides identify the error, its governor, subject or complement.
// Never use the surrounding example sentence as the dictionary key.
export function grammarPatternWords(text, offset, original, replacement, id) {
  const edit = editWords(original, replacement);
  if (!edit) return null;
  const target = edit.words;
  if (id === 'did-base') return 'did ' + target;
  if (id === 'base-after-to') return 'to ' + target;
  if (['repeated-auxiliary', 'function-word-repeat', 'context/repeated-word'].includes(id)) return target + ' ' + target;
  const from = offset + edit.from, to = offset + edit.to;
  const before = text.slice(Math.max(0, from - 120), from);
  if (id === 'base-after-modal' || id === 'participle-after-have' || id === 'modal-of') {
    const aux = precedingAuxiliary(before);
    return aux ? aux + ' ' + target : null;
  }
  if (id.startsWith('article/')) {
    const noun = /^[ \t]+([\p{L}\p{M}\p{N}_]+(?:[’'-][\p{L}\p{M}\p{N}_]+)*)/u.exec(text.slice(to))?.[1];
    return noun ? target + ' ' + lexicalForm(noun) : null;
  }
  if (/^lt6\.8\/JJ\.OCH_[nt]-ord\.NN\[/u.test(id)) {
    const noun = original.match(word).at(-1);
    return target + ' ' + lexicalForm(noun);
  }
  if (id === 'interrupted-infinitive' || id === 'perfect-agreement/bare-singular' ||
      /^(?:pronoun-agreement\/|noun-agreement\/|demonstrative-agreement$|context\/delete\/[^/]+\/past-verb\/)/u.test(id)) {
    const head = precedingHead(before);
    if (!head) return null;
    if (id === 'perfect-agreement/bare-singular') return head + ' have';
    if (id === 'interrupted-infinitive') return head + ' ' + target + ' to';
    return head + ' ' + target;
  }
  return target;
}

export function grammarExceptionKey(scope) {
  return scope?.words ? JSON.stringify([scope.id, scope.words]) : null;
}

export function grammarScope(text, hint, language = 'en', id = grammarPatternId(text, hint, language)) {
  if (!id) return null;
  const { from, to, original } = grammarDismissal(hint);
  let start = from, end = to;
  if (hint.evidence && hint.evidence.from >= 0 && hint.evidence.from <= from &&
      hint.evidence.to >= to && hint.evidence.to <= text.length &&
      (hint.evidence.from < from || hint.evidence.to > to || (text.slice(from, to).match(word) || []).length > 1)) {
    start = hint.evidence.from;
    end = hint.evidence.to;
  } else {
    const left = text.slice(Math.max(0, from - 120), from).split(boundary).at(-1);
    const right = text.slice(to, to + 120).split(boundary)[0];
    const preceding = [...left.matchAll(word)].slice(-5);
    const following = [...right.matchAll(word)].slice(0, 3);
    if (preceding.length) start -= left.length - preceding[0].index;
    if (following.length) end += following.at(-1).index + following.at(-1)[0].length;
    // A bounded slice can start or end inside a long word.
    if (start && wordCharacter.test(text[start - 1]) && wordCharacter.test(text[start])) start = from;
    if (end < text.length && wordCharacter.test(text[end - 1]) && wordCharacter.test(text[end])) end = to;
  }
  const example = text.slice(start, end), offset = from - start;
  const words = grammarPatternWords(example, offset, original, hint.replacement, id);
  return words ? { kind: 'pattern', id, words, example, offset } : null;
}

export function recoverPattern(entry, scope) {
  const text = scope.example, from = scope.offset;
  let original = entry.replacement === '' ? entry.original.trim() : entry.original;
  if (entry.replacement === '') original += /^[ \t]*/u.exec(text.slice(from + original.length))[0];
  const hint = { ...entry, original, from, to: from + original.length, category: 'grammar' };
  if (scope.kind === 'pattern') return grammarPatternId(text, { ...hint, pattern: scope.id }, entry.language);
  // Manually entered phrases did not record the originating checker. Recover
  // a house construction only if it makes the same edit at this occurrence.
  const change = editAt(hint, text);
  const matched = grammarHints(text, entry.language).find(item => editAt(item, text) === change);
  if (matched) return grammarPatternId(text, matched, entry.language);
  if (entry.rule.startsWith('learned:') || entry.rule === 'personal') {
    const candidate = /^en(?:-|$)/iu.test(entry.language) && generateGrammarCandidates(text).find(item =>
      (entry.rule === 'personal' || entry.rule === 'learned:' + item.category) && editAt(item, text) === change);
    if (candidate) return grammarPatternId(text, { ...hint, rule: 'learned:' + candidate.category, pattern: learnedConstruction(candidate) }, entry.language);
  }
  return grammarPatternId(text, hint, entry.language);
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
