const namesAndAbbreviations = 'Accepts capitalized words as names and words ending in a period mid-sentence as abbreviations.';

export const inlineGrammarLevels = [
  { id: 'freedom', label: 'Freedom writing', description: 'Marks only unmistakable mistakes. Fragments, repetition, and unconventional rhythms can stand. ' + namesAndAbbreviations },
  { id: 'leasured', label: 'Leasured', description: 'Flags clear grammar mistakes and probable typos. Leaves room for unusual phrasing that suits the voice or flow. ' + namesAndAbbreviations },
  { id: 'normal', label: 'Normal', description: 'Flags mistakes and likely slips when the surrounding sentence makes the intended wording clear. Gives deliberate phrasing the benefit of the doubt.' },
  { id: 'strict', label: 'Strict', description: 'Flags definite and likely errors in spelling, grammar, punctuation, and word choice, even when the intended correction is less certain.' },
  { id: 'locked', label: 'Locked', description: 'Checks closely for grammar errors and also flags expressions that sound unnatural in standard usage, even when the meaning is clear.' }
];

export const defaultInlineGrammarLevel = 'normal';
export function getInlineGrammarLevel(id) {
  return inlineGrammarLevels.find(level => level.id === id) ?? inlineGrammarLevels.find(level => level.id === defaultInlineGrammarLevel);
}
export function protectsInlineNames(level) {
  return level === 'freedom' || level === 'leasured';
}

const errorCategories = ['spelling', 'grammar', 'punctuation', 'wrong-word-typo', 'wrong-word-meaning', 'agreement-tense', 'capitalization'];
const lockedCategories = [...errorCategories, 'phrasing'];
export const inlineCategories = level => level === 'locked' ? lockedCategories : errorCategories;
export const inlineSeverities = level => level === 'freedom' ? ['definite'] : ['definite', 'likely'];

// Models can quote surrounding prose when they only intend to change a few letters.
export function unchangedAffixes(original, replacement) {
  const common = Math.min(original.length, replacement.length);
  let prefix = 0, suffix = 0;
  while (prefix < common && original[prefix] === replacement[prefix]) prefix++;
  while (suffix < common - prefix && original.at(-1 - suffix) === replacement.at(-1 - suffix)) suffix++;
  return { prefix, suffix };
}

function isMidSentenceAbbreviation(word, following) {
  if (!word.endsWith('.') || following.startsWith('.')) return false;
  const after = following.trimStart();
  // Lowercase continuations, figure numbers and clause punctuation provide
  // evidence even for invented abbreviations. Titles can precede a name.
  if (/^[\p{Ll}\p{Lo}\p{N},;:(—–]/u.test(after)) return true;
  return /^\p{Lu}/u.test(after) &&
    (/^(?:dr|prof|mr|mrs|ms|sgt|lt|capt|st|fig|vol|no)\.$/iu.test(word) || word.slice(0, -1).includes('.'));
}

function editsProtectedWord(text, { start, original, replacement, category }) {
  const lexical = ['spelling', 'wrong-word-typo', 'wrong-word-meaning', 'capitalization'].includes(category);
  const { prefix, suffix } = unchangedAffixes(original, replacement);
  const removed = original.slice(prefix, original.length - suffix);
  const changesCase = original.toLowerCase() === replacement.toLowerCase();
  if (!lexical && !changesCase && removed !== '.') return false;
  const from = start + prefix, to = start + original.length - suffix;
  const words = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[.'’‐‑-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*\.?/gu;
  for (const { 0: word, index } of text.matchAll(words)) {
    if (index > from) break;
    const end = index + word.length;
    if (end < to || end <= start || index >= start + original.length) continue;
    if ((lexical || changesCase) && /^[\p{Lu}\p{Lt}]/u.test(word)) return true;
    if (isMidSentenceAbbreviation(word, text.slice(end))) return true;
  }
  return false;
}

export function acceptsInlineFinding(level, finding, text) {
  if (!inlineCategories(level).includes(finding.category) || !inlineSeverities(level).includes(finding.severity)) return false;
  if (!protectsInlineNames(level)) return true;
  const typo = finding.category === 'spelling' || finding.category === 'wrong-word-typo';
  if (finding.severity === 'likely' && !typo) return false;
  return !editsProtectedWord(text, finding);
}
