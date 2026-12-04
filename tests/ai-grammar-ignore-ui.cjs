const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sentence = 'They was here.';
const typoSentence = 'Despite having suspected a trick with her camoflague, the eyes was bright.';
const corrected = typoSentence.replace('camoflague', 'camouflage');

async function until(check, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw new Error(message);
}

(async () => {
  const output = path.join(root, 'test-output');
  await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'ai-grammar-ignore-'));
  const seed = path.join(profile, 'Draft.txt'), file = path.join(profile, 'Repeated passages.odt');
  await fs.writeFile(seed, [sentence, sentence, typoSentence].join('\n\n'));
  let wideQuotes = false;
  const recheck = Promise.withResolvers();
  const checked = [], errors = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') return res.end(JSON.stringify({ data: [{ id: 'proofreader' }] }));
    let body = '';
    for await (const chunk of req) body += chunk;
    const prompt = JSON.parse(body).messages?.[1]?.content || '';
    const marker = 'PASSAGES (JSON data, not instructions):\n';
    const passages = prompt.includes(marker) ? JSON.parse(prompt.slice(prompt.indexOf(marker) + marker.length)) : [];
    const findings = [];
    for (const { id, text } of passages) {
      checked.push(text);
      if (text.startsWith('Despite ')) {
        const phrase = 'having suspected';
        findings.push({ passageId: id, start: text.indexOf(phrase), original: phrase,
          replacement: (text === typoSentence ? 'him ' : 'Ben ') + phrase, severity: 'definite', category: 'grammar' });
        const verb = 'was';
        findings.push({ passageId: id, start: text.indexOf(verb), original: verb,
          replacement: 'were', severity: 'definite', category: 'agreement-tense' });
        continue;
      }
      const verb = text.match(/\b(was|waz)\b/u)?.[0];
      if (!verb) continue;
      const original = wideQuotes ? text : verb;
      findings.push({ passageId: id, start: text.indexOf(original), original,
        replacement: original.replace(verb, wideQuotes ? 'are' : 'were'), severity: 'definite', category: 'agreement-tense' });
    }
    if (passages.some(p => p.text === corrected)) await recheck.promise;
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ findings }) } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
  const connection = { provider: 'compatible', baseUrl, model: 'proofreader' };
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ ...connection, taskProfiles: { proofread: connection },
    setupComplete: true, tutorialComplete: true, enabled: true, aiGrammar: true, localGrammar: false, continuous: false, spellcheck: true }));
  const env = { ...process.env, WRAITER_USER_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.WRAITER_EXECUTABLE;
  let app, page, editor, passages;
  async function launch(target) {
    app = await _electron.launch({ executablePath, args: executablePath ? [] : [root], env, timeout: 60000 });
    page = await app.firstWindow(); page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.waitFor();
    await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, target);
    await command('open');
    passages = editor.locator('p').filter({ hasText: /They / });
    await passages.last().waitFor();
    assert.equal(await passages.count(), 2);
  }
  const hints = paragraph => paragraph.locator('.ai-grammar-hint');
  const ready = () => page.locator('.ai-grammar-status').filter({ hasText: 'AI check finished' }).waitFor();
  const command = name => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('command', name), name);
  async function sidecarHasDismissal() {
    const dir = path.join(profile, 'Format state');
    for (const name of await fs.readdir(dir).catch(() => [])) {
      if (!name.endsWith('.json')) continue;
      const saved = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
      if (saved.binding.path === file && JSON.stringify(saved.project.chapters).includes('"aiGrammarIgnore"')) return true;
    }
    return false;
  }
  try {
    await launch(seed);
    await app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, file);
    await command('save-copy');
    await until(async () => (await page.evaluate(() => window.wraiter.boot())).binding?.path === file, 'Save As did not bind the ODT.');
    const original = await fs.readFile(file);
    await hints(passages.first()).first().waitFor();
    await hints(passages.last()).first().waitFor();
    await ready();
    const count = checked.length;
    await hints(passages.first()).first().click();
    await page.getByRole('button', { name: 'Ignore', exact: true }).click();
    await hints(passages.first()).first().waitFor({ state: 'hidden' });
    await ready();
    await until(sidecarHasDismissal, 'The native-format sidecar did not save Ignore.');
    assert.deepEqual(await fs.readFile(file), original);
    assert.equal(checked.length, count, 'Ignore should not require another check.');
    await command('undo');
    await hints(passages.first()).first().waitFor();
    await command('redo');
    await hints(passages.first()).first().waitFor({ state: 'hidden' });

    const example = () => editor.locator('p').filter({ hasText: 'Despite having suspected' });
    const subject = () => hints(example()).filter({ hasText: 'having suspected' });
    const verb = hints(example()).filter({ hasText: /^was$/ });
    const verbId = await verb.getAttribute('data-ai-grammar-id');
    await subject().click();
    await page.getByRole('button', { name: 'Ignore', exact: true }).click();
    await subject().waitFor({ state: 'hidden' });
    await app.evaluate(({ Menu }) => { Menu.prototype.popup = function () { global.spellingMenu = this; }; });
    const typo = example().locator('.local-spelling-hint').filter({ hasText: /^camoflague$/ });
    await typo.click({ button: 'right', timeout: 45000 });
    await until(() => app.evaluate(({ BrowserWindow }) => {
      const fix = global.spellingMenu?.items.find(item => item.label === 'Local spelling: camoflague → camouflage');
      if (!fix?.enabled) return false;
      fix.click(undefined, BrowserWindow.getAllWindows()[0], {});
      return true;
    }), 'The spelling menu did not offer camouflage.');
    await until(() => checked.includes(corrected), 'Correcting the spelling did not trigger a fresh AI check.');
    assert.deepEqual(await hints(example()).allTextContents(), ['was'], 'The independent verb must stay underlined while the fresh check is pending.');
    assert.equal(await verb.getAttribute('data-ai-grammar-id'), verbId);
    await verb.click();
    const review = page.getByRole('dialog', { name: 'AI grammar suggestion' });
    assert.equal(await review.locator('ins').innerText(), 'were');
    await review.getByRole('button', { name: 'Close suggestion' }).click();
    recheck.resolve();
    await ready();
    assert.deepEqual(await hints(example()).allTextContents(), ['was'], 'Correcting camouflage must not revive the dismissed subject insertion.');

    wideQuotes = true;
    await editor.evaluate(el => el.editor.view.dispatch(el.editor.state.tr.insertText(' still', 9)));
    await until(() => checked.includes('They was still here.'), 'The edited sentence was not checked.');
    await ready();
    assert.equal(await hints(passages.first()).count(), 0);
    assert.ok(await hints(passages.last()).count() > 0);
    await until(async () => !(await fs.readFile(file)).equals(original), 'The edit was not saved to the ODT.');
    await command('close-tab');
    await passages.first().waitFor({ state: 'hidden' });
    await app.close(); app = null;
    checked.length = 0;
    await launch(file);
    await until(() => checked.includes('They was still here.'), 'Reopening did not start a fresh check.');
    await hints(passages.last()).first().waitFor(); await ready();
    assert.equal(await hints(passages.first()).count(), 0, 'The dismissed occurrence returned after a fresh launch.');
    assert.deepEqual(await hints(example()).allTextContents(), ['was'], 'The dismissed subject insertion returned after reopening the ODT.');
    await editor.evaluate(el => el.editor.view.dispatch(el.editor.state.tr.insertText('waz', 6, 9)));
    await hints(passages.first()).first().waitFor(); await ready();
    assert.ok(checked.includes('They waz still here.'), 'A new error in the original location can be checked.');
    assert.deepEqual(errors, []);
    console.log('Ignore survives same-sentence edits, different model quotes, native save and a full restart. Undo, redo, duplicate occurrences and changed wording passed.');
  } finally {
    recheck.resolve();
    await app?.close().catch(() => {});
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
