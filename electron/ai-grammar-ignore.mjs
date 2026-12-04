import { Mark } from '@tiptap/core';

// Only WRAITER's editable document stores this mark. HTML and the clipboard
// carry the author's wording without the decision attached to it.
export const AIGrammarIgnore = Mark.create({
  name: 'aiGrammarIgnore',
  inclusive: false,
  excludes: '',
  clearable: false,
  addAttributes: () => ({ key: { default: null, rendered: false } }),
  parseHTML: () => [],
  renderHTML: () => ['span', 0]
});

export function withoutAIGrammarIgnore(marks) {
  return marks.filter(mark => mark.type.name !== 'aiGrammarIgnore');
}
