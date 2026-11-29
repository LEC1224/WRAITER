const apply = (text, from, to, replacement) => text.slice(0, from) + replacement + text.slice(to);

export function acceptsFirstFix(text, edit, mark) {
  if (typeof mark.replacement !== 'string' || typeof edit.replacement !== 'string') return false;
  const proposed = apply(text, mark.from, mark.to, mark.replacement);
  return [edit.replacement, ...(edit.alternatives || [])].some(value =>
    proposed === apply(text, edit.start, edit.end, value));
}

function overlaps({ start, end }, mark) {
  return start === end ? mark.from <= start && start <= mark.to : mark.from < end && start < mark.to;
}

export function measurePassage(item, output) {
  if (item.id !== output.id || item.text !== output.text) throw new Error('Text mismatch in ' + item.id);
  const marks = output.underlines.filter(mark => mark.kind === 'grammar').map(mark => ({
    ...mark, matched: false, firstFixAccepted: false
  }));
  const used = new Set();
  // Reserve exact repairs first. A broad highlight cannot claim two errors.
  for (const exact of [true, false]) {
    for (const mark of marks) {
      if (mark.matched) continue;
      const index = item.edits.findIndex((edit, i) => !used.has(i) &&
        (exact ? acceptsFirstFix(item.text, edit, mark) : overlaps(edit, mark)));
      if (index < 0) continue;
      used.add(index);
      mark.matched = true;
      mark.firstFixAccepted = exact;
    }
  }
  const clean = item.edits.length === 0;
  return {
    hits: used.size, missed: item.edits.length - used.size, extra: marks.filter(m => !m.matched).length,
    firstFixes: marks.filter(m => m.firstFixAccepted).length,
    labeledFixes: item.edits.filter(e => typeof e.replacement === 'string').length,
    cleanWords: clean ? (item.text.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) || []).length : 0,
    falseOnClean: clean ? marks.length : 0, quiet: Number(clean && !marks.length), marks
  };
}

export function summarize(rows) {
  const total = { hits: 0, unsupported: 0, missed: 0, quiet: 0, penalty: 0,
    acceptableFirstFixes: 0, labeledFixes: 0, falseOnClean: 0, cleanWords: 0 };
  for (const row of rows) {
    total.hits += row.hits; total.unsupported += row.extra; total.missed += row.missed;
    total.quiet += row.quiet; total.penalty += row.missed + 2 * row.extra;
    total.acceptableFirstFixes += row.firstFixes || 0; total.labeledFixes += row.labeledFixes || 0;
    total.falseOnClean += row.falseOnClean || 0; total.cleanWords += row.cleanWords || 0;
  }
  total.falsePerThousandCleanWords = total.cleanWords ? +(1000 * total.falseOnClean / total.cleanWords).toFixed(2) : null;
  return total;
}
