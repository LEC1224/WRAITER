const test = require('node:test');
const assert = require('node:assert/strict');
const { validateInlineRequest, runInlineProofread, canReserveInline, cancelInline } = require('../electron/inline-grammar.cjs');
const { defaults, validateSettings, mergeSettings } = require('../electron/preferences.cjs');

const request = () => ({ id: 'hint-1', projectId: 'project', scope: 'selection', language: 'en-US', style: 'SECRET VOICE', references: ['SECRET'], passages: [{ id: 'passage-1', chapterTitle: 'SECRET TITLE', paragraph: 42, text: 'A sample sentence.' }] });

test('AI grammar is off by default, validated, and persists through settings merge', () => {
  assert.equal(defaults.aiGrammar, false);
  assert.equal(mergeSettings(defaults, { aiGrammar: true }).aiGrammarLevel, 'normal', 'Profiles predating sensitivity start at Normal');
  for (const level of ['freedom', 'leasured', 'normal', 'strict', 'locked']) {
    assert.equal(mergeSettings(defaults, { aiGrammarLevel: level }).aiGrammarLevel, level);
  }
  assert.throws(() => validateSettings({ aiGrammarLevel: 'unlisted' }), /sensitivity/);
  assert.equal(defaults.localGrammar, true);
  assert.equal(mergeSettings(defaults, { localGrammar: false }).localGrammar, false, 'An explicit local-grammar opt-out is preserved');
  assert.equal(mergeSettings(defaults, { aiGrammar: true }).aiGrammar, true);
  assert.throws(() => validateSettings({ aiGrammar: 'true' }), /Invalid aiGrammar/);
});

test('inline requests batch bounded passages and discard unrelated context from each one', () => {
  const normalized = validateInlineRequest(request());
  assert.equal(normalized.scope, 'selection'); assert.equal(normalized.style, '');
  assert.equal(normalized.passages[0].chapterTitle, ''); assert.equal(normalized.passages[0].paragraph, 1);
  assert.ok(!JSON.stringify(normalized).includes('SECRET'));
  const batch = { ...request(), passages: Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, text: 'word '.repeat(400), chapterTitle: 'SECRET', paragraph: 42, notes: 'SECRET' })) };
  assert.equal(validateInlineRequest(batch).passages.length, 6);
  assert.equal(validateInlineRequest(batch).passages[5].paragraph, 6);
  assert.ok(!JSON.stringify(validateInlineRequest(batch)).includes('SECRET'));
  assert.throws(() => validateInlineRequest({ ...request(), scope: 'chapter' }), /one and six/);
  assert.throws(() => validateInlineRequest({ ...request(), passages: [] }), /one and six/);
  assert.throws(() => validateInlineRequest({ ...batch, passages: [...batch.passages, { id: 'extra', text: 'a' }] }), /one and six/);
  assert.throws(() => validateInlineRequest({ ...batch, passages: batch.passages.map(p => ({ ...p, text: p.text + 'x' })) }), /12,000/);
  assert.throws(() => validateInlineRequest({ ...request(), passages: [{ id: 'a', text: 'a'.repeat(4001) }] }), /4,000/);
  assert.throws(() => validateInlineRequest({ ...request(), passages: [request().passages[0], request().passages[0]] }), /duplicated/);
});

test('inline proofreading uses a conservative prompt and independent output budget, retaining findings across passages', async () => {
  const input = request();
  input.passages = [{ id: 'p1', text: 'She walkd home.', chapterTitle: 'PRIVATE' }, { id: 'p2', text: 'He walkd home.', chapterTitle: 'PRIVATE' }];
  let seen;
  const providers = { async generateStructured(settings, key, prompt) {
    seen = { settings, key, prompt };
    return JSON.stringify({ findings: [
      ...['p1', 'p2'].map((passageId, i) => ({ passageId, start: i === 0 ? 4 : 3, original: 'walkd', replacement: 'walked', category: 'spelling', severity: 'definite', reason: 'Past-tense spelling.' })),
      { passageId: 'p1', start: 0, original: 'She', replacement: 'The woman', category: 'phrasing', severity: 'likely', reason: 'Style.' },
      { passageId: 'p1', start: 0, original: 'She walkd', replacement: 'The woman walked', category: 'grammar', severity: 'optional', reason: 'Style must not hide a real error beneath it.' },
      { passageId: 'p2', start: 0, original: 'He', replacement: 'The man', category: 'grammar', severity: 'optional', reason: 'Style.' }
    ] });
  } };
  const result = await runInlineProofread(providers, { tokenCap: 64, temperature: 1.5 }, 'key', input, new AbortController().signal);
  assert.deepEqual(result.findings.map(finding => finding.passageId), ['p1', 'p2']);
  assert.equal(seen.settings.agentTokenCap, 8192); assert.equal(seen.settings.temperature, 0.2);
  assert.match(seen.prompt.system, /She had had enough/);
  assert.match(seen.prompt.system, /incomplete final sentence/);
  assert.ok(!JSON.stringify(seen.prompt).includes('PRIVATE') && !JSON.stringify(seen.prompt).includes('SECRET'));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runInlineProofread(providers, {}, 'key', input, controller.signal), { name: 'AbortError' });
});

test('all five levels guide the model and filter noncompliant replies before resolving overlaps', async () => {
  const text = 'Élvren saw sectn. four. The lanterns was dim. They came form afar. She sat in the train. We did a decision.';
  const edits = [
    [text, text.replace('Élvren', 'Elven'), 'spelling', 'definite'],
    ['sectn.', 'section', 'spelling', 'definite'],
    ['The lanterns was dim.', 'The lights were faint.', 'phrasing', 'optional'],
    ['was', 'were', 'agreement-tense', 'definite'],
    ['form', 'from', 'wrong-word-typo', 'likely'],
    ['in', 'on', 'grammar', 'likely'],
    ['did a decision', 'made a decision', 'phrasing', 'likely']
  ];
  const findings = edits.map(([original, replacement, category, severity]) => ({
    passageId: 'p', original, replacement, category, severity, start: text.indexOf(original)
  }));
  const cases = [
    ['freedom', 'Freedom writing', ['was']],
    ['leasured', 'Leasured', ['was', 'form']],
    ['normal', 'Normal', ['Élvren', 'sectn.', 'was', 'form', 'in']],
    ['strict', 'Strict', ['Élvren', 'sectn.', 'was', 'form', 'in']],
    ['locked', 'Locked', ['Élvren', 'sectn.', 'was', 'form', 'in', 'did a decision']]
  ];
  for (const [level, label, expected] of cases) {
    const providers = { async generateStructured(_settings, _key, prompt, _signal, schema) {
      assert.ok(prompt.system.includes('Sensitivity: ' + label + '.'));
      const { category, severity } = schema.properties.findings.items.properties;
      assert.equal(category.enum.includes('phrasing'), level === 'locked');
      assert.equal(severity.enum.includes('likely'), level !== 'freedom');
      return JSON.stringify({ findings });
    } };
    const result = await runInlineProofread(providers, { aiGrammarLevel: level }, '', { ...request(), passages: [{ id: 'p', text }] });
    assert.deepEqual(result.findings.map(item => item.original), expected, label);
  }
});

test('relaxed spelling decisions use the exact occurrence and distinguish abbreviations from sentence endings', async () => {
  const text = '🙂 Kær-Ven met O’Varr at gry. seven. See sectq. 3, then q.v. Arin. He wrote gry. She found a mistak.';
  const edits = [
    ['Kær-Ven', 'Kær Ven', 'spelling'], ['O’Varr', 'O’varr', 'capitalization'],
    ['gry', 'grey', 'spelling'], ['sectq', 'section', 'spelling'], ['q.v.', 'q.v', 'punctuation'],
    ['gry', 'grey', 'spelling', text.lastIndexOf('gry')], ['mistak', 'mistake', 'spelling']
  ];
  const findings = edits.map(([original, replacement, category, start = text.indexOf(original)]) =>
    ({ original, replacement, category, start, passageId: 'p', severity: 'definite' }));
  for (const level of ['freedom', 'leasured']) {
    const result = await runInlineProofread({ generateStructured: async () => JSON.stringify({ findings }) },
      { aiGrammarLevel: level }, '', { ...request(), passages: [{ id: 'p', text }] });
    assert.deepEqual(result.findings.map(item => item.start), [text.lastIndexOf('gry'), text.indexOf('mistak')]);
  }
});

test('inline reservation never preempts another request, and cancellation is scoped', async () => {
  let resolve, didAbort = false, foregroundAborted = false;
  const finished = new Promise(done => { resolve = done; });
  const inline = { kind: 'inline-grammar', finished, abort() { didAbort = true; resolve(); } };
  const foreground = { kind: 'generate', finished: Promise.resolve(), abort() { foregroundAborted = true; } };
  const requests = new Map();
  assert.equal(canReserveInline(requests, 0), true); assert.equal(canReserveInline(requests, 1), false);
  requests.set('fg', foreground); assert.equal(canReserveInline(requests, 0), false);
  assert.equal(await cancelInline(requests, 'fg'), false); assert.equal(foregroundAborted, false);
  requests.set('hint-1', inline); assert.equal(await cancelInline(requests, 'hint-1'), true); assert.equal(didAbort, true);
  assert.equal(await cancelInline(requests, 'missing'), false);
});

test('inline results never guess between duplicate words with invalid model offsets', async () => {
  const input = request(); input.passages = [{ id: 'p1', text: 'He walkd home. She walkd back. One mispeling.' }];
  const candidates = [
    { start: 999, original: 'walkd', replacement: 'walked', occurrence: 2 },
    { start: 3, original: 'walkd', replacement: 'walked' },
    { start: 999, original: 'mispeling', replacement: 'misspelling' }
  ].map(item => ({ ...item, passageId: 'p1', severity: 'definite', category: 'spelling' }));
  const result = await runInlineProofread({ async generateStructured() { return JSON.stringify({ findings: candidates }); } }, {}, '', input);
  assert.deepEqual(result.findings.map(finding => [finding.start, finding.original]), [[3, 'walkd'], [input.passages[0].text.indexOf('mispeling'), 'mispeling']]);
});

test('a unique verbatim quote identifies a repeated error even with an incorrect offset', async () => {
  const input = request();
  const text = '🙂 I went form here. Please fill in the form. I came form there. Oooo.';
  input.passages = [{ id: 'p1', text }];
  const item = { passageId: 'p1', original: 'form', replacement: 'from', severity: 'definite', category: 'wrong-word-typo' };
  const findings = [
    { ...item, start: text.indexOf('form'), context: 'came form there' },
    { ...item, start: -1, context: 'went form here' },
    { ...item, start: -1, context: 'invented context' },
    { ...item, start: -1, original: 'oo', context: 'Oooo' }
  ];
  const result = await runInlineProofread({ async generateStructured() { return JSON.stringify({ findings }); } }, {}, '', input);
  assert.deepEqual(result.findings.map(finding => finding.start), [text.indexOf('form'), text.lastIndexOf('form')]);
  assert.deepEqual(result.findings.map(finding => finding.evidenceEnd), ['form here'.length, 'form there'.length]);
});

test('only verbatim evidence at the reported grammar error can support keeping it while drafting', async () => {
  const passages = [{ id: 'a', text: 'Her boots was wet.' }, { id: 'b', text: 'His shoes was dry.' }];
  const findings = passages.map(({ id, text }) => ({
    passageId: id, start: text.indexOf('was'), original: 'was', replacement: 'were',
    severity: 'definite', category: 'agreement-tense', context: 'Her boots was'
  }));
  const result = await runInlineProofread({ generateStructured: async () => JSON.stringify({ findings }) }, {}, '', { ...request(), passages });
  assert.deepEqual(result.findings.map(finding => [finding.passageId, finding.evidenceStart, finding.evidenceEnd]),
    [['a', -'Her boots '.length, 'was'.length], ['b', undefined, undefined]]);
});

test('guided local checks request findings directly and size the output window for the batch', async () => {
  const calls = [];
  const providers = { async generateStructured(settings, key, prompt, signal, schema) {
    calls.push({ cap: settings.agentTokenCap, schema }); return '{"findings":[]}';
  } };
  for (const text of ['He go.', 'A long paragraph. '.repeat(100)]) {
    await runInlineProofread(providers, { provider: 'ollama', tokenCap: 64 }, '', { ...request(), passages: [{ id: 'p1', text }] });
  }
  assert.deepEqual(calls.map(call => call.cap), [2048, 8192]);
  const item = calls[0].schema.properties.findings.items;
  assert.deepEqual(item.properties.passageId.enum, ['p1']);
  assert.deepEqual(item.properties.severity.enum, ['definite', 'likely']);
  assert.ok(!item.properties.category.enum.includes('phrasing') && !item.required.includes('context'));
  assert.ok(item.required.includes('issue'));
});

test('issue numbers identify alternatives within each passage and missing metadata uses corroborated auxiliary evidence', async () => {
  const passages = [{ id: 'a', text: 'I did not went home on the night' }, { id: 'b', text: 'did not saw this.' }];
  const candidates = [
    ['a', 'did', '', undefined], ['a', 'went', 'go', undefined], ['a', 'on', 'in', 1],
    ['b', 'did', 'Did', 1], ['b', 'saw', 'see', undefined]
  ].map(([passageId, original, replacement, issue]) => ({ passageId, original, replacement, issue, category: 'grammar', severity: 'definite',
    start: passages.find(p => p.id === passageId).text.indexOf(original) }));
  const result = await runInlineProofread({ generateStructured: async () => JSON.stringify({ findings: candidates }) }, {}, '', { ...request(), passages });
  assert.deepEqual(result.findings.map(item => item.related), [
    [{ offset: 8, original: 'went', replacement: 'go' }], [{ offset: -8, original: 'did', replacement: '' }], [], [], undefined
  ]);
});

test('sentence quotes and single-letter spelling fixes underline precisely the changed word', async () => {
  const text = 'Two brigt lmaps glowed. They were alot dimmer.';
  const input = { ...request(), passages: [{ id: 'p1', text }] };
  const candidates = [
    { original: 'Two brigt lmaps glowed.', replacement: 'Two bright lmaps glowed.' },
    { original: 'Two brigt lmaps glowed.', replacement: 'Two brigt lamps glowed.' },
    { original: 't', replacement: 'ht', start: text.indexOf('brigt') + 4 },
    { original: 'alot', replacement: 'a lot' }
  ].map(item => ({ ...item, passageId: 'p1', severity: 'definite', category: 'spelling' }));
  const result = await runInlineProofread({ async generateStructured() { return JSON.stringify({ findings: candidates }); } }, {}, '', input);
  assert.deepEqual(result.findings.map(finding => [text.slice(finding.start, finding.end), finding.original, finding.replacement]), [
    ['brigt', 'brigt', 'bright'], ['lmaps', 'lmaps', 'lamps'], ['alot', 'alot', 'a lot']
  ]);
});
