import quality from './grammar-edit-quality.json' with { type: 'json' };
import { grammarEditFamily, grammarSource } from './grammar-edit-family.js';
import { editAt } from './grammar-pattern.js';

// Four prior observations keep a handful of examples from deciding every
// overlap. A language with no calibration data keeps its established rule order.
const prior = { wraiter: .94, harper: .86, lt: .84, learned: .78, neural: .66 };
function assess(hint, text, language) {
  if (hint.category === 'spelling') return { score: 0, reviewOnly: false };
  if (hint.requiresChoice) return { score: 2, reviewOnly: false };
  const source = grammarSource(hint.rule), family = grammarEditFamily(hint, text);
  const base = prior[source] ?? .75;
  const sample = /^en(?:-|$)/iu.test(language) && quality.groups[source + '/' + family];
  const score = sample ? (sample.accepted + 4 * base) / (sample.proposed + 4) : base;
  const reviewOnly = (sample?.proposed >= 4 && score < .69) ||
    (source === 'neural' && (family === 'auxiliary-deletion' || family === 'tense' && (sample?.proposed || 0) < 5 ||
      hint.confidence < .72 && (sample?.proposed || 0) < 4));
  return { score, reviewOnly };
}

function specificity(hint) {
  // Learned subrules identify dictionary exceptions without changing which
  // source presents an otherwise equivalent edit.
  if (!hint.pattern || hint.rule.startsWith('learned:')) return 0;
  return hint.rule.startsWith('wraiter:') ? 2 : 1;
}

export function rankedGrammarHints(hints, text, language) {
  const groups = new Map();
  for (const hint of hints) {
    const key = hint.category + editAt(hint, text);
    const { score, reviewOnly } = assess(hint, text, language);
    let group = groups.get(key);
    if (!group) {
      group = { hint, score, representativeScore: score, reviewOnly, sources: new Set(), members: [] };
      groups.set(key, group);
    }
    group.sources.add(grammarSource(hint.rule));
    group.members.push(hint);
    // Preserve the most specific explanation for identical edits even when
    // another source contributes more evidence to the group.
    if (specificity(hint) > specificity(group.hint) ||
        specificity(hint) === specificity(group.hint) && score > group.representativeScore) {
      group.hint = hint;
      group.representativeScore = score;
    }
    group.score = Math.max(group.score, score);
    group.reviewOnly &&= reviewOnly;
  }
  for (const group of groups.values()) {
    if (group.sources.size > 1) { group.score += .06; group.reviewOnly = false; }
  }
  return [...groups.values()].sort((a, b) =>
    Number(a.reviewOnly) - Number(b.reviewOnly) ||
    Number(a.hint.category === 'spelling') - Number(b.hint.category === 'spelling') || b.score - a.score ||
    a.hint.from - b.hint.from || a.hint.to - b.hint.to);
}
