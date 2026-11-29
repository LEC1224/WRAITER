import assert from 'node:assert/strict';
import test from 'node:test';
import { measurePassage, summarize } from '../tools/grammar-model/quality.mjs';

test('quality scores separate detection, acceptable first repairs, and noise on clean fiction', () => {
  const item = { id: '1', text: 'They have have gone.', edits: [{ start: 5, end: 14, replacement: 'have' }] };
  const mark = { from: 10, to: 15, replacement: '', kind: 'grammar' };
  const measure = (item, marks) => measurePassage(item, { ...item, underlines: marks });
  assert.equal(measure(item, [mark]).firstFixes, 1);
  const wrong = measure(item, [{ ...mark, replacement: 'had ' }]);
  assert.equal(wrong.hits, 1);
  assert.equal(wrong.firstFixes, 0);
  const ambiguous = { id: '2', text: 'Dread have grown.', edits: [{ start: 6, end: 11, replacement: 'has ', alternatives: ['had ', ''] }] };
  assert.equal(measure(ambiguous, [{ ...mark, from: 6, to: 10, replacement: 'had' }]).firstFixes, 1);
  const broad = measure({ ...item, edits: [...item.edits, { start: 15, end: 19, replacement: 'left' }] },
    [{ ...mark, from: 0, to: 19, replacement: null }]);
  assert.equal(broad.hits, 1);
  const clean = { id: '3', text: '“Silence.” Then a footstep.', edits: [] };
  const total = summarize([wrong, measure(clean, [mark, { ...mark, kind: 'spelling' }])]);
  assert.equal(total.falsePerThousandCleanWords, 250);
  assert.equal(total.acceptableFirstFixes, 0);
  assert.equal(total.labeledFixes, 1);
});
