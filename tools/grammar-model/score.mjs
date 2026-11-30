import { readFile, writeFile } from 'node:fs/promises';
import { measurePassage, summarize } from './quality.mjs';
import { readCases } from './train.mjs';

const [suite, annotation, before, after, output] = process.argv.slice(2);
if (!['holdout', 'race'].includes(suite) || !annotation || !before || !after || !output)
  throw new Error('Usage: node score.mjs holdout|race ANNOTATION BEFORE AFTER OUTPUT');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const original = suite === 'race' ? await json(annotation) : null;
const cases = original ? original.rows.map(({ id, text, judge }) => ({
  id, text, edits: judge.issues.map(({ span }) => {
    const quote = value => value.replace(/[‘’]/gu, "'");
    const surface = quote(text), target = quote(span);
    const start = surface.indexOf(target);
    if (start < 0 || surface.lastIndexOf(target) !== start) throw new Error('Ambiguous judge span for ' + id);
    return { start, end: start + span.length };
  })
})) : (await readCases(annotation)).map((item, i) => ({ id: String(i + 1), ...item }));

function measure(cases, app) {
  if (cases.length !== app.length) throw new Error('Unexpected number of paragraphs');
  return cases.map((item, i) => measurePassage(item, app[i]));
}
const beforeApp = original ? null : await json(before);
const afterApp = await json(after);
const beforeScores = original ? original.rows.map(row => ({
  hits: row.wraiter.hit, extra: row.wraiter.extra, missed: row.wraiter.missed,
  quiet: Number(row.judge.verdict === 'pass' && !row.wraiter.extra), marks: row.wraiter.spans
})) : measure(cases, beforeApp);
const afterScores = measure(cases, afterApp);
const included = cases.map((item, i) => item.category === 'spelling' ? -1 : i).filter(i => i >= 0);
const scored = included.map(i => cases[i]);
const prior = included.map(i => beforeScores[i]);
const updated = included.map(i => afterScores[i]);
const summary = {
  cases: scored.length, excludedSpellingControls: cases.length - scored.length, labeledIssues: scored.reduce((sum, item) => sum + item.edits.length, 0),
  leaveAlone: scored.filter(item => !item.edits.length).length, previousWraiter: summarize(prior), newWraiter: summarize(updated)
};
if (suite === 'holdout') {
  summary.byCategory = Object.fromEntries([...new Set(scored.map(item => item.category || 'other'))].map(category => {
    const indices = included.filter(i => (cases[i].category || 'other') === category);
    return [category, { previousWraiter: summarize(indices.map(i => beforeScores[i])), newWraiter: summarize(indices.map(i => afterScores[i])) }];
  }));
  if ([beforeApp, afterApp].every(app => app.every(row => Array.isArray(row.reviewFindings)))) {
    const review = app => summarize(included.map(i => measurePassage(cases[i], { ...app[i], underlines: app[i].reviewFindings })));
    summary.chapterReview = { previousWraiter: review(beforeApp), newWraiter: review(afterApp) };
  }
}
if (original) summary.googleDocs = original.summary.google;
await writeFile(output, JSON.stringify({ summary, rows: scored.map((item, i) => ({ ...item, previousWraiter: prior[i], newWraiter: updated[i] })) }, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
