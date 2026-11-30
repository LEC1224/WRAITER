const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron } = require('playwright');

const root = path.resolve(__dirname, '..');
const paragraphs = [
  'That morning, dread have started have to cloud his thoughts.',
  'They have have finished.', 'The tools I have have served me well.', 'We have have returned.',
  'We looked have at the painting.', 'The shape of the windows have changed.',
  'She is is working.', 'I did went home.', 'They did not saw the sign.', 'I have went home.',
  'She waited have by the gate.', 'He did finished his lunch.',
  'By then, they did not went into town.', 'Where did she went?', 'Did the boy went home?'
];
async function run() {
  const output = path.join(root, 'test-output');
  await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'grammar-constructions-'));
  const file = path.join(profile, 'Constructions.wraiter');
  await fs.writeFile(file, JSON.stringify({ format: 'wraiter', version: 1, id: 'construction-check', title: 'Constructions',
    language: 'en-US', chapters: [{ id: '1', title: 'Chapter', content: { type: 'doc', content: paragraphs.map(text =>
      ({ type: 'paragraph', content: [{ type: 'text', text }] })) } }] }));
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, tutorialComplete: true,
    enabled: false, localGrammar: true, spellcheck: false, startup: 'new', pageMode: 'continuous' }));
  const legacy = { language: 'en', original: 'have ', replacement: '', rule: 'neural:$DELETE', reason: 'Check this wording in its sentence context.' };
  await fs.writeFile(path.join(profile, 'grammar-exceptions.json'), JSON.stringify([legacy]));
  const env = { ...process.env, WRAITER_USER_DATA: profile }; delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.WRAITER_EXECUTABLE || require('electron');
  const app = await _electron.launch({ executablePath, env, args: process.env.WRAITER_EXECUTABLE ? [file] : [root, file] });
  try {
    const page = await app.firstWindow();
    if (env.WRAITER_TEST_DESKTOP) {
      const hwnd = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().toString('hex'));
      require('node:child_process').execFileSync(env.WRAITER_TEST_PYTHON,
        [path.join(root, 'tools/windows-background-test.py'), '--check-window', hwnd], { env, windowsHide: true });
    }
    page.setDefaultTimeout(30000);
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.waitFor();
    async function ready() {
      await page.waitForFunction(expected => {
        const state = document.querySelector('.manuscript[contenteditable="true"]')?.editor?.state;
        const grammar = state?.plugins.find(p => p.key.startsWith('localGrammar$'))?.getState(state);
        return state?.doc?.firstChild?.textContent === expected && grammar?.enabled && grammar.status === 'ready';
      }, paragraphs[0], { timeout: 60000 });
    }
    const p = i => editor.locator(':scope > p').nth(i);
    await ready();
    const firstMarks = await p(0).locator('.local-grammar-hint').allTextContents();
    assert.deepEqual(firstMarks, ['have started', 'have '], await p(0).textContent());
    assert.equal(await p(2).locator('.local-grammar-hint').count(), 0);
    assert.deepEqual(await p(1).locator('.local-grammar-hint').allTextContents(), ['have ']);
    assert.deepEqual(await p(3).locator('.local-grammar-hint').allTextContents(), ['have ']);
    assert.equal(await p(4).locator('.local-grammar-hint').count(), 0);
    assert.ok((await p(5).locator('.local-grammar-hint').allTextContents()).includes('have'));

    await app.evaluate(({ Menu }) => { Menu.prototype.popup = function () { global.constructionMenu = this; }; });
    async function menuAction(mark, command) {
      await app.evaluate(() => { global.constructionMenu = null; });
      await mark.click({ button: 'right' });
      const deadline = Date.now() + 10000;
      while (!await app.evaluate(() => !!global.constructionMenu)) {
        if (Date.now() > deadline) throw new Error('No native menu');
        await page.waitForTimeout(40);
      }
      return app.evaluate(({ BrowserWindow }, command) => {
        const menu = global.constructionMenu, item = menu.getMenuItemById(command);
        if (!item?.enabled) throw new Error('Missing native action ' + command);
        const labels = menu.items.map(x => x.label);
        item.click(undefined, BrowserWindow.getAllWindows()[0]);
        return labels;
      }, command);
    }
    const labels = await menuAction(p(0).locator('.local-grammar-hint').first(), 'review-local-hint');
    assert.ok(labels.includes('Choose verb tense in grammar review…'));
    const review = page.getByRole('dialog', { name: 'Local grammar review' });
    const tense = review.locator('.reference-card').first();
    await tense.getByRole('button', { name: 'Simple past — started', exact: true }).waitFor();
    const uncertain = review.locator('.reference-card').filter({ hasText: 'We looked have at the painting' });
    const otherWording = review.locator('.reference-card').filter({ hasText: 'She waited have by the gate' });
    await otherWording.waitFor();
    await uncertain.getByRole('button', { name: 'Add to dictionary', exact: true }).click();
    await uncertain.waitFor({ state: 'hidden' });
    await otherWording.waitFor();
    await tense.getByRole('button', { name: 'Past perfect — had started' }).click();
    await review.getByRole('button', { name: 'Close dialog', exact: true }).click();
    assert.equal(await p(0).textContent(), 'That morning, dread had started have to cloud his thoughts.');
    await p(0).locator('.local-grammar-hint').filter({ hasText: /^have\s*$/ }).waitFor();
    await p(6).locator('.local-grammar-hint').waitFor();
    const actions = await menuAction(p(1).locator('.local-grammar-hint'), 'add-grammar-exception');
    assert.equal(actions.filter(label => label === 'Add to dictionary').length, 1);
    await p(3).locator('.local-grammar-hint').waitFor({ state: 'hidden' });
    assert.equal(await p(1).locator('.local-grammar-hint').count(), 0);
    await p(6).locator('.local-grammar-hint').waitFor();
    assert.deepEqual(await p(0).locator('.local-grammar-hint').allTextContents(), ['have ']);
    await p(8).locator('.local-grammar-hint').waitFor();
    await p(11).locator('.local-grammar-hint').waitFor();
    const wentMarks = [7, 12, 13, 14].map(i => p(i).locator('.local-grammar-hint').filter({ hasText: /went/i }));
    for (const mark of wentMarks) await mark.waitFor();
    await menuAction(p(7).locator('.local-grammar-hint'), 'add-grammar-exception');
    for (const mark of wentMarks) await mark.waitFor({ state: 'hidden' });
    await p(8).locator('.local-grammar-hint').filter({ hasText: 'saw' }).waitFor();
    await p(11).locator('.local-grammar-hint').filter({ hasText: 'finished' }).waitFor();
    await p(9).locator('.local-grammar-hint').waitFor();
    const saved = JSON.parse(await fs.readFile(path.join(profile, 'grammar-exceptions.json'), 'utf8'));
    assert.deepEqual(saved.find(item => !item.scope), legacy);
    assert.ok(saved.some(item => item.scope?.words === 'looked have'));
    assert.ok(saved.some(item => item.scope?.words === 'have have'));
    assert.ok(saved.some(item => item.scope?.id === 'did-base' && item.scope.words === 'did went'));
    assert.ok(saved.every(item => !item.scope || item.scope.kind === 'pattern'));
    await app.evaluate(({ Menu, BrowserWindow }) => {
      let menu = Menu.getApplicationMenu(), item;
      for (const name of ['Tools', 'Spelling and grammar', 'Dictionary…']) {
        item = menu.items.find(x => x.label.replaceAll('&', '') === name);
        menu = item.submenu;
      }
      item.click(undefined, BrowserWindow.getAllWindows()[0]);
    });
    const dictionary = page.getByRole('dialog', { name: 'Dictionary', exact: true });
    await dictionary.getByRole('tab', { name: 'Grammar exceptions' }).click();
    await dictionary.getByRole('button', { name: 'Edit exception for did went (English)', exact: true }).waitFor();
    const old = dictionary.getByRole('listitem').filter({ hasText: 'Inactive' });
    await old.getByRole('button', { name: /^Edit / }).click();
    await dictionary.getByLabel('Example sentence', { exact: true }).fill('He started have to wonder.');
    await dictionary.getByRole('button', { name: 'Save entry' }).click();
    await dictionary.getByRole('listitem').filter({ hasText: 'He started have to wonder' }).waitFor();
    assert.equal(await old.count(), 0);
    await dictionary.getByRole('button', { name: 'Delete exception for did went (English)', exact: true }).click();
    await dictionary.getByRole('button', { name: 'Close dialog', exact: true }).click();
    for (const mark of wentMarks) await mark.waitFor();
    await menuAction(wentMarks.at(-1), 'add-grammar-exception');
    for (const mark of wentMarks) await mark.waitFor({ state: 'hidden' });
    await p(8).locator('.local-grammar-hint').filter({ hasText: 'saw' }).waitFor();
    await p(9).locator('.local-grammar-hint').filter({ hasText: 'went' }).waitFor();
    console.log('PASS packaged grammar constructions, scoped ignores, review-only wording and explicit tense choices');
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
