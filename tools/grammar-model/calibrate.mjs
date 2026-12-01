// Measure every engine's proposals before overlap resolution. Use development
// material only, so release comparisons on the two fiction holdouts stay blind.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { LocalLinter, Dialect } from 'harper.js';
import { binaryInlined } from 'harper.js/binaryInlined';
import { configureHarper, analyzeHarper } from '../../src/offline-grammar-analysis.js';
import { grammarHints } from '../../src/local-grammar-rules.js';
import { learnedGrammarHints } from '../../src/learned-grammar.js';
import { grammarVoiceFilter } from '../../src/grammar-voice.js';
import { grammarEditFamily, grammarSource } from '../../src/grammar-edit-family.js';
import { acceptsFirstFix } from './quality.mjs';
import { readCases } from './train.mjs';

const require = createRequire(import.meta.url);
const { OfflineGrammar, developmentGrammarDirectory } = require('../../electron/offline-grammar.cjs');
const { NeuralGrammarEngine } = require('../../electron/neural-grammar-engine.cjs');
const files = ['eval-terra.jsonl', 'eval-noise-terra.jsonl', 'calibration-constructions.jsonl'];
const cases = (await Promise.all(files.map(file => readCases(new URL(file, import.meta.url))))).flat()
  .filter(item => item.category !== 'spelling');
const counts = {}, seen = new Set();
const harper = new LocalLinter({ binary: binaryInlined, dialect: Dialect.American });
const lt = new OfflineGrammar(developmentGrammarDirectory());
const neural = new NeuralGrammarEngine(path.resolve('build/neural-grammar'));
try {
  await harper.setup(); await configureHarper(harper);
  for (let offset = 0; offset < cases.length; offset += 12) {
    const batch = cases.slice(offset, offset + 12);
    const rules = await lt.check({ language: 'en-US', texts: batch.map(item => item.text) });
    for (const [i, item] of batch.entries()) {
      const text = item.text;
      if (seen.has(text)) continue;
      seen.add(text);
      const candidates = [...grammarHints(text), ...await analyzeHarper(harper, text), ...rules[i],
        ...learnedGrammarHints(text, 'en-US'), ...await neural.check(text)];
      const distinct = new Set();
      for (const hint of candidates.filter(grammarVoiceFilter(text))) {
        if (hint.category !== 'grammar' || typeof hint.replacement !== 'string') continue;
        const group = grammarSource(hint.rule) + '/' + grammarEditFamily(hint, text);
        const id = JSON.stringify([group, hint.from, hint.to, hint.replacement]);
        if (distinct.has(id)) continue;
        distinct.add(id);
        const row = counts[group] ??= { accepted: 0, proposed: 0 };
        row.proposed++;
        if (item.edits.some(edit => acceptsFirstFix(text, edit, hint))) row.accepted++;
      }
    }
  }
} finally { lt.stop(); await neural.close(); await harper.dispose?.(); }
const groups = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b, 'en')));
const result = { language: 'en', passages: seen.size, groups };
await writeFile(new URL('../../src/grammar-edit-quality.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
