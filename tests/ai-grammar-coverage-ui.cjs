const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });

(async () => {
  const pageMode = process.argv.includes('--pages') ? 'pages' : 'continuous';
  const output = path.join(root, 'test-output', pageMode === 'pages' ? 'ai-coverage-pages' : ''); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'ai-grammar-coverage-'));
  const project = { format: 'wraiter', version: 1, id: 'coverage-ui', title: 'PRIVATE TITLE', language: 'en-US', documentStyle: { fontFamily: 'Cambria', fontSize: 12, lineHeight: 1.5 }, notes: 'PRIVATE NOTES', style: 'PRIVATE VOICE', references: [], snapshots: [], comments: [], chapters: [
    { id: 'first', title: 'First chapter', content: { type: 'doc', content: [
      paragraph('She walkd home. Her boots was wet. A quiet morning followed.'), paragraph('The lmap blinked.'),
      paragraph('The lamps is lit,, but the doors was shut and the windows was open on Tues at Noon.'),
      ...Array.from({ length: 60 }, (_, i) => paragraph(i === 45 ? 'A distsant bell rang.' : 'The room number ' + (i + 1) + ' was quiet.'))
    ] } },
    { id: 'second', title: 'Second chapter', content: { type: 'doc', content: [paragraph('He walkd outside.'), paragraph('No errors in this sentence.')] } }
  ] };
  let gated = true;
  const requests = [], held = [], errors = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') { res.end(JSON.stringify({ data: [{ id: 'mock-grammar' }] })); return; }
    let body = ''; for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body), user = payload.messages?.[1]?.content || '';
    const marker = 'PASSAGES (JSON data, not instructions):\n';
    if (user.includes('label and summary in the manuscript')) {
      res.end(JSON.stringify({ choices: [{ message: { content: '{"title":"Test edit","summary":"Edited a test paragraph."}' } }] })); return;
    }
    const passages = JSON.parse(user.slice(user.indexOf(marker) + marker.length));
    requests.push(passages);
    assert.ok(passages.length <= 6 && passages.every(p => p.text.length <= 4000) && passages.reduce((n, p) => n + p.text.length, 0) <= 12000);
    assert.ok(!body.includes('PRIVATE'));
    const corrections = { walkd: ['walked', 'spelling'], lmap: ['lamp', 'spelling'], distsant: ['distant', 'spelling'],
      was: ['were', 'agreement-tense'], is: ['are', 'agreement-tense'], ',,': [',', 'punctuation'], Tues: ['Tues.', 'spelling'], Noon: ['noon', 'capitalization'] };
    // The provider omits both original findings when the first paragraph is rechecked.
    const findings = passages.flatMap(p => p.text.includes('sunny morning') ? [] :
      [...p.text.matchAll(/\b(walkd|lmap|distsant|(?<=(?:boots|doors|windows) )was|(?<=lamps )is|Tues(?!\.)|Noon)\b|,,/g)]
      .filter(match => match[0] !== 'Noon' || !p.text.includes('lit, but')).map(match => ({
        passageId: p.id, start: match.index, end: match.index + match[0].length, original: match[0], replacement: corrections[match[0]][0],
        category: corrections[match[0]][1], severity: 'definite', reason: 'Check “' + match[0] + '”.',
        ...(match[0] === 'was' && p.text.includes('Her boots was') && { context: 'Her boots was' })
      })));
    const reply = () => { if (!res.destroyed) res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ findings }) } }] })); };
    if (gated) held.push(reply); else reply();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, tutorialComplete: true, enabled: true, aiGrammar: true, localGrammar: true, pageMode, continuous: false, provider: 'compatible', baseUrl, model: 'mock-grammar', taskProfiles: { proofread: { provider: 'compatible', baseUrl, model: 'mock-grammar' } }, keys: {} }));
  await fs.writeFile(path.join(profile, 'recovery.json'), JSON.stringify({ project, path: null, expectedHash: null }));
  const env = { ...process.env, WRAITER_USER_DATA: profile }; delete env.ELECTRON_RUN_AS_NODE;
  let app, page;
  async function waitFor(check, description) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) { if (await check()) return; await pause(80); }
    throw new Error('Timed out: ' + description);
  }
  try {
    app = await _electron.launch(process.env.WRAITER_EXECUTABLE ? { executablePath: process.env.WRAITER_EXECUTABLE, args: [], env, timeout: 60000 } : { args: [root], env, timeout: 60000 });
    page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(10000);
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true }); await editor.waitFor();
    const hints = page.locator('.ai-grammar-hint'), word = hints.filter({ hasText: 'walkd' }), lamp = hints.filter({ hasText: 'lmap' });
    const agreement = editor.locator('p').filter({ hasText: 'morning followed.' }).locator('.ai-grammar-hint').filter({ hasText: /^was$/ });
    await waitFor(() => held.length > 0, 'automatic proofreading before any interaction');
    assert.equal(requests[0].length, 6, 'The first request batches multiple paragraphs without an edit or focus gesture');
    assert.equal(await editor.evaluate(el => el.editor.state.doc.textContent), project.chapters[0].content.content.map(p => p.content[0].text).join(''));
    assert.match(await page.locator('.ai-grammar-status').innerText(), /checking/i);
    // Change another sentence while the original response is pending, then move
    // all positions by inserting a new paragraph before the checked passage.
    await editor.evaluate(el => {
      const ed = el.editor, text = ed.state.doc.firstChild.textContent, at = 1 + text.indexOf('quiet');
      ed.commands.insertContentAt({ from: at, to: at + 5 }, 'sunny');
      for (let i = 0; i < 150; i++) {
        const old = i % 2 ? 'cloudy' : 'sunny', next = i % 2 ? 'sunny' : 'cloudy';
        const position = 1 + ed.state.doc.firstChild.textContent.indexOf(old);
        ed.commands.insertContentAt({ from: position, to: position + old.length }, next);
      }
      ed.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'An earlier observation.' }] });
    });
    const selection = await editor.evaluate(el => el.editor.state.selection.toJSON());
    await editor.locator('p').filter({ hasText: 'A distsant bell rang.' }).evaluate(el => el.scrollIntoView({ block: 'start' }));
    held.shift()();
    await word.waitFor();
    assert.equal(await word.innerText(), 'walkd'); await lamp.waitFor();
    const retainedId = await word.getAttribute('data-ai-grammar-id');
    const agreementId = await agreement.getAttribute('data-ai-grammar-id');
    await waitFor(() => held.length > 0, 'next request after scrolling');
    assert.ok(requests[1].some(p => p.text === 'A distsant bell rang.'), 'Scrolling gives the newly visible page the next batch');
    assert.deepEqual(await editor.evaluate(el => el.editor.state.selection.toJSON()), selection, 'Reading and checking another page leaves the caret in place');
    held.shift()();
    await hints.filter({ hasText: 'distsant' }).waitFor();
    assert.ok(requests[0].some(p => p.text.includes('quiet morning')), 'The arriving response was based on the old sentence');
    // The first paragraph has new text, and later checks will omit its findings.
    await editor.evaluate(el => el.editor.commands.insertContentAt(el.editor.state.doc.content.size - 1, ' Another sentence.'));
    assert.equal(await word.getAttribute('data-ai-grammar-id'), retainedId, 'Editing elsewhere keeps the existing underline');
    await editor.evaluate(el => {
      const ed = el.editor; let from;
      ed.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent.startsWith('She walkd')) from = pos + 1; });
      if (!from) throw new Error('Missing target sentence');
      ed.commands.insertContentAt({ from, to: from + 3 }, 'They');
    });
    assert.equal(await word.getAttribute('data-ai-grammar-id'), retainedId, 'The misspelled word survives an edit in its own sentence');
    assert.equal(await agreement.getAttribute('data-ai-grammar-id'), agreementId);
    assert.equal(await lamp.count(), 1, 'An independent sentence keeps its underline');
    gated = false; while (held.length) held.shift()();
    await waitFor(() => requests.flat().some(p => p.text === 'He walkd outside.'), 'proofreading reaches the inactive chapter');
    await word.waitFor();
    await waitFor(async () => /finished/i.test(await page.locator('.ai-grammar-status').innerText()), 'finished progress');
    assert.ok(requests.flat().some(p => p.text.startsWith('They walkd') && p.text.includes('sunny morning')), 'The changed passage was rechecked');
    assert.equal(await word.getAttribute('data-ai-grammar-id'), retainedId, 'An omitted but still valid spelling hint stays actionable');
    assert.equal(await agreement.getAttribute('data-ai-grammar-id'), agreementId, 'An omitted hint on an unchanged sentence stays actionable');
    await editor.locator('p').filter({ hasText: 'Her boots was wet.' }).screenshot({ path: path.join(output, 'ai-spelling-and-grammar-waves.png') });
    gated = true;
    await editor.evaluate((el, id) => {
      const ed = el.editor;
      ed.commands.focus();
      ed.state.doc.descendants((node, pos) => {
        const phrase = 'Her boots was';
        if (node.isTextblock && node.textContent.includes(phrase))
          ed.commands.setTextSelection(pos + 1 + node.textContent.indexOf(phrase) + phrase.length);
      });
      el.lostAgreement = false;
      el.watchAgreement = () => { if (!el.querySelector('[data-ai-grammar-id="' + id + '"]')) el.lostAgreement = true; };
      ed.on('transaction', el.watchAgreement);
    }, agreementId);
    await page.keyboard.type(' still');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('l');
    await waitFor(() => held.length > 0, 'a recheck while continuing the sentence');
    await editor.evaluate(el => {
      el.editor.state.doc.descendants((node, pos) => {
        if (node.isTextblock && node.textContent.includes('wet.'))
          el.editor.commands.setTextSelection(pos + 1 + node.textContent.indexOf('wet.') + 3);
      });
    });
    await page.keyboard.type(' in the rain');
    assert.deepEqual(await agreement.allTextContents(), ['was'], 'Continuing to type must keep the detected agreement error visible.');
    await agreement.click();
    const pendingReview = page.getByRole('dialog', { name: 'AI grammar suggestion' });
    assert.equal(await pendingReview.locator('ins').innerText(), 'were');
    await pendingReview.getByRole('button', { name: 'Close suggestion' }).click();
    gated = false; while (held.length) held.shift()();
    await waitFor(async () => requests.flat().some(p => p.text.includes('was still wet in the rain.')) &&
      /finished/i.test(await page.locator('.ai-grammar-status').innerText()), 'the completed check of the extended sentence');
    assert.equal(await agreement.getAttribute('data-ai-grammar-id'), agreementId, 'Omitting an unchanged error after continued writing must keep its underline.');
    assert.equal(await editor.evaluate(el => { el.editor.off('transaction', el.watchAgreement); return el.lostAgreement; }), false);
    await editor.evaluate(el => {
      const ed = el.editor; let start;
      ed.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent.includes('Her boots')) start = pos + 1 + node.textContent.indexOf('boots'); });
      ed.commands.insertContentAt({ from: start, to: start + 5 }, 'coat');
    });
    assert.equal(await agreement.count(), 0, 'Changing the subject clears the stale agreement correction');
    assert.equal(await word.getAttribute('data-ai-grammar-id'), retainedId);
    await waitFor(async () => /finished/i.test(await page.locator('.ai-grammar-status').innerText()), 'rechecking the corrected agreement');

    const cluster = editor.locator('p').filter({ hasText: 'the windows was open' });
    const marks = cluster.locator('.ai-grammar-hint'), verbs = marks.filter({ hasText: /^was$/ });
    const comma = marks.filter({ hasText: /^,,$/ }), noon = marks.filter({ hasText: 'Noon' }), abbreviation = marks.filter({ hasText: 'Tues' });
    const idOf = mark => mark.getAttribute('data-ai-grammar-id');
    const secondVerbId = await idOf(verbs.nth(1)), commaId = await idOf(comma), noonId = await idOf(noon);
    await editor.evaluate((el, id) => {
      el.missingNeighbor = false;
      el.checkNeighbor = () => { if (!el.querySelector('[data-ai-grammar-id="' + id + '"]')) el.missingNeighbor = true; };
      el.editor.on('transaction', el.checkNeighbor);
    }, secondVerbId);
    const review = page.getByRole('dialog', { name: /^AI (grammar|spelling) suggestion$/ });
    async function act(mark, action) { await mark.click(); await review.getByRole('button', { name: action }).click(); }
    gated = true;
    const beforeIgnore = requests.length, beforeText = await cluster.innerText();
    await act(verbs.first(), 'Ignore');
    assert.equal(await cluster.innerText(), beforeText);
    assert.equal(await verbs.count(), 1);
    assert.equal(await idOf(verbs), secondVerbId);
    await pause(900);
    assert.equal(requests.length, beforeIgnore, 'Ignore needs no provider request');

    await act(marks.filter({ hasText: /^is$/ }), 'Apply suggestion');
    await waitFor(() => held.length > 0, 'provider holding the changed sentence for recheck');
    assert.equal(await idOf(comma), commaId);
    assert.equal(await idOf(verbs), secondVerbId);
    await act(comma, 'Apply suggestion');
    assert.match(await cluster.innerText(), /lamps are lit, but/);
    assert.equal(await comma.count(), 0);
    await act(abbreviation, 'Apply suggestion');
    assert.match(await cluster.innerText(), /on Tues\. at Noon/);
    assert.equal(await idOf(noon), noonId, 'A contextual hint remains usable pending the check of its new sentence');
    held.shift()();
    await waitFor(() => held.length > 0, 'provider holding the recheck of the second correction');
    assert.equal(await verbs.count(), 1, 'A late result cannot undo Ignore or restore a resolved neighbor');
    assert.equal(await abbreviation.count(), 0, 'An old reply cannot restore a fix that only appended punctuation');
    assert.equal(await idOf(noon), noonId, 'A response for the older sentence cannot withdraw the current hint');
    gated = false; held.shift()();
    await waitFor(async () => /finished/i.test(await page.locator('.ai-grammar-status').innerText()), 'updated sentence checked');
    assert.equal(await noon.count(), 0, 'A completed check can withdraw an unconfirmed contextual hint');
    assert.equal(await idOf(verbs), secondVerbId);
    assert.equal(await editor.evaluate(el => { el.editor.off('transaction', el.checkNeighbor); return el.missingNeighbor; }), false,
      'The surviving occurrence stayed painted through every editor transaction');
    await act(verbs, 'Apply suggestion');
    assert.match(await editor.innerText(), /the doors was shut and the windows were open/);
    await waitFor(async () => /finished/i.test(await page.locator('.ai-grammar-status').innerText()), 'last correction checked');
    const afterScan = requests.length; await pause(1500); assert.equal(requests.length, afterScan, 'An unchanged manuscript is not continuously rechecked');
    await page.getByRole('button', { name: /Second chapter/ }).first().click();
    await word.waitFor(); assert.equal(await editor.innerText(), 'He walkd outside.\n\nNo errors in this sentence.');
    await pause(800); assert.equal(requests.length, afterScan, 'Opening a checked chapter reuses its results');
    await page.getByRole('button', { name: /First chapter/ }).first().click();
    await word.waitFor(); assert.equal(await agreement.count(), 0, 'Revisiting restores only valid findings after the incomplete recheck');
    assert.equal(requests.length, afterScan);
    await page.getByRole('button', { name: /Second chapter/ }).first().click(); await word.waitFor();
    await app.evaluate(({ clipboard }) => clipboard.writeText('Pasted one: The lmap was dim.\n\nPasted two: She walkd away.'));
    await editor.focus(); await editor.press('Control+End'); await editor.press('End'); await editor.press('Enter'); await editor.press('Control+v');
    await editor.evaluate(async el => {
      for (let i = 0; i < 15; i++) {
        el.editor.commands.insertContentAt(el.editor.state.doc.firstChild.nodeSize - 1, ' x');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    });
    assert.ok(requests.flat().some(p => p.text.includes('Pasted one:')) && requests.flat().some(p => p.text.includes('Pasted two:')), 'Pasted paragraphs are requested while edits continue every 100ms');
    await waitFor(async () => await hints.count() >= 3, 'hints cover the existing and pasted paragraphs');
    const command = value => app.evaluate(({ BrowserWindow }, sent) => BrowserWindow.getAllWindows()[0].webContents.send('command', sent), value);
    await command('settings-grammar');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.waitFor();
    assert.match(await settings.innerText(), /AI-heavy:/);
    assert.match(await settings.innerText(), /cloud providers may charge/i);
    await page.screenshot({ path: path.join(output, 'ai-grammar-coverage-settings.png') });
    await settings.getByRole('checkbox', { name: /AI grammar hints/ }).setChecked(false);
    await settings.getByRole('button', { name: 'Save settings' }).click(); await settings.waitFor({ state: 'hidden' });
    await waitFor(async () => await hints.count() === 0, 'opt-out clears AI underlines');
    const stopped = requests.length;
    await editor.evaluate(el => el.editor.commands.insertContentAt(el.editor.state.doc.content.size - 1, ' More walkd errors.'));
    await pause(900); assert.equal(requests.length, stopped, 'Opt-out stops automatic requests');
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(output, 'ai-grammar-coverage-results.json'), JSON.stringify({ passed: true, packaged: !!process.env.WRAITER_EXECUTABLE, requests: requests.length, profile, checks: ['automatic multi-paragraph scan', 'late response survives unrelated sentence edit and position shifts', 'hints persist through typing, backspace and a delayed recheck', 'subject edit invalidates stale hint', 'consecutive fixes while recheck is pending', 'occurrence-specific Ignore without a request', 'late and current responses reconcile with remaining underlines', 'inactive chapter coverage', 'unchanged manuscript/chapter cache', 'real multiline paste', 'progress', 'opt-out'] }, null, 2));
    console.log('AI grammar hints stayed actionable while typing. Delayed rechecks, consecutive Apply and Ignore, cache, paste and opt-out passed.');
  } catch (error) {
    console.error('Coverage diagnostics:', { requests: requests.map(passages => passages.map(p => p.text.slice(0, 90))), status: await page?.locator('.ai-grammar-status').innerText().catch(() => ''), errors }); throw error;
  } finally {
    gated = false; while (held.length) held.shift()();
    await app?.close().catch(() => {}); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
