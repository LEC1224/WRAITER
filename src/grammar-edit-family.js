const finite = /^(?:have|has|had|am|is|are|was|were|do|does|did)$/u;
const past = /^(?:had|was|were|did)$/u;

export function grammarEditFamily(hint, text) {
  const original = hint.original.trim().toLowerCase(), target = hint.replacement?.trim().toLowerCase();
  const rule = hint.rule || '';
  if (hint.requiresChoice) return 'tense-choice';
  if (rule.includes('repeat') || /^(\p{L}+)\s+\1$/iu.test(original)) return 'repetition';
  if (!target && typeof target === 'string') {
    const before = text.slice(Math.max(0, hint.from - 48), hint.from).match(/([\p{L}’'-]+)[ \t]+$/u)?.[1];
    const after = text.slice(hint.to, hint.to + 48).match(/^[ \t]*([\p{L}’'-]+)/u)?.[1];
    if (original === before?.toLowerCase() || original === after?.toLowerCase()) return 'repetition';
    return finite.test(original) ? 'auxiliary-deletion' : 'deletion';
  }
  if (finite.test(original) && finite.test(target)) return past.test(original) === past.test(target) ? 'agreement' : 'tense';
  if (/agreement|AGREEMENT|VERB_AGR/u.test(rule)) return 'agreement';
  if (/participle|base-form|verb-form|TRANSFORM_VERB|PART_AGR|DidPast/u.test(rule)) return 'verb-form';
  if (/article|EN_A_VS_AN|Article/iu.test(rule)) return 'article';
  return 'other';
}

export const grammarSource = rule => rule?.split(':')[0] || 'wraiter';
