// Native files retain imported comments by ID. An export can include all
// comments, while publication copies omit them. AI dismissals stay private.
export function stripPrivateAnchors(node, keepComments = false) {
  if (!node || typeof node !== 'object') return node;
  let result = node;
  if (node.marks) {
    const marks = node.marks.filter(mark => mark.type !== 'aiGrammarIgnore' &&
      (mark.type !== 'commentAnchor' || keepComments === true || (keepComments && keepComments.has(mark.attrs?.id))));
    if (!marks.length || marks.length !== node.marks.length) {
      result = { ...node };
      if (marks.length) result.marks = marks; else delete result.marks;
    }
  }
  if (node.content) {
    const children = [];
    let changed = false;
    for (const original of node.content) {
      const child = stripPrivateAnchors(original, keepComments), previous = children.at(-1);
      // Rejoin a formatted run split only by a private mark. Otherwise an
      // italic phrase can acquire extra asterisks in the middle on export.
      if (previous?.type === 'text' && child.type === 'text' && JSON.stringify({ ...previous, text: '' }) === JSON.stringify({ ...child, text: '' })) {
        children[children.length - 1] = { ...previous, text: previous.text + child.text };
        changed = true;
      } else {
        children.push(child);
        if (child !== original) changed = true;
      }
    }
    if (changed) result = { ...result, content: children };
  }
  return result;
}
