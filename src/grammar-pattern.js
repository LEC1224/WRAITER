import { grammarDismissal } from './grammar-dismissal.js';
import { englishGrammarRole, generateGrammarCandidates, learnedConstruction } from './grammar-model.js';
import { grammarHints } from './local-grammar-rules.js';
import { protectedHaveEdit } from './grammar-verb-groups.js';

const wordCharacter = /[\p{L}\p{M}\p{N}_’'-]/u;
const word = /[\p{L}\p{N}_]+(?:[’'-][\p{L}\p{N}_]+)*/gu;
const boundary = /[.!?…\n\r\ufffc]/u;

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
  if (rule === 'harper:DidPast') return 'did-base';
  if (rule === 'lt:WRAITER_SINGULAR_HEAD_PP') return 'agreement-across-pp/singular';
  if (rule === 'lt:WRAITER_PLURAL_HEAD_PP') return 'agreement-across-pp/plural';
  if (rule === 'learned:agreement' || rule === 'lt:PERS_PRONOUN_AGREEMENT') {
    const subject = text.slice(Math.max(0, hint.from - 20), hint.from).match(/([\p{L}]+)[ \t]+$/u)?.[1];
    const roles = { 'first-person': 'first', 'singular-subject': 'singular', 'plural-subject': 'plural', 'second-person': 'second' };
    const form = subject && roles[englishGrammarRole(subject)];
    if (form) return 'pronoun-agreement/' + form;
  }
  const base = /^(?:learned:(?:regular-)?base-form|lt:AUXILIARY_DO_WITH_INCORRECT_VERB_FORM|harper:InflectedVerbAfterTo|neural:\$TRANSFORM_VERB_[A-Z]+_VB)$/u.test(rule);
  const participle = /^(?:learned:participle|lt:HAVE_PART_AGREEMENT|harper:SimplePastToPastParticiple|neural:\$TRANSFORM_VERB_[A-Z]+_VBN)$/u.test(rule);
  if (base || participle) {
    const before = text.slice(Math.max(0, hint.from - 120), hint.from);
    const match = /\b(can['’]t|won['’]t|cannot|did|do|does|have|has|had|to|may|might|can|could|must|will|would|shall|should)(?:n['’]t)?(?:[ \t]+(?:not|never|ever|already|just|still|often|also|[a-z]+ly)){0,3}[ \t]+$/iu.exec(before);
    const verb = match?.[1].toLowerCase();
    if (participle && /^(?:have|has|had)$/u.test(verb)) return 'participle-after-have';
    if (base && verb) {
      if (verb === 'did') return 'did-base';
      if (verb === 'to') return 'base-after-to';
      if (verb === 'cannot' || englishGrammarRole(verb) === 'modal') return 'base-after-modal';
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

// The excerpt locates the saved example in the dictionary. Only its
// construction ID participates in future matches.
export function grammarScope(text, hint, language = 'en', id = grammarPatternId(text, hint, language)) {
  if (!id) return null;
  const { from, to } = grammarDismissal(hint);
  let start = from, end = to;
  if (hint.evidence && hint.evidence.from >= 0 && hint.evidence.from <= from &&
      hint.evidence.to >= to && hint.evidence.to <= text.length &&
      (hint.evidence.from < from || hint.evidence.to > to || (text.slice(from, to).match(word) || []).length > 1)) {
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
  return { kind: 'pattern', id, example: text.slice(start, end), offset: from - start };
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
