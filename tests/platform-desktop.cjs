const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');
const root = path.resolve(__dirname, '..');

async function main() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-platform-'));
  const file = path.join(profile, 'Åsa & 100%.wraiter');
  const fixture = { format: 'wraiter', version: 1, id: 'platform-check', title: 'Release fixture', language: 'en-US',
    chapters: [{ id: 'one', title: 'Opening', content: { type: 'doc', content: [{ type: 'paragraph',
      content: [{ type: 'text', text: 'A new manuscript.' }] }] } }] };
  await fs.writeFile(file, JSON.stringify(fixture));
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ startup: 'new', setupComplete: true, tutorialComplete: true, enabled: false }));
  const executablePath = process.env.WRAITER_EXECUTABLE;
  const env = { ...process.env, WRAITER_USER_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = [...(executablePath ? [] : [root]), file];
  const chromiumSandbox = process.platform === 'linux' && process.getuid() !== 0;
  const launch = () => _electron.launch({ executablePath, args, env, chromiumSandbox, timeout: 90000 });
  let application;
  try {
    application = await launch();
    const page = await application.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const editor = page.getByRole('textbox', { name: 'Manuscript editor', exact: true });
    await editor.getByText('A new manuscript.', { exact: true }).waitFor({ timeout: 60000 });
    const runtime = await application.evaluate(({ app }) => ({ os: process.platform, arch: process.arch, version: app.getVersion(), packaged: app.isPackaged }));
    assert.equal(runtime.version, require('../package.json').version);
    if (executablePath) assert.equal(runtime.packaged, true);
    if (chromiumSandbox) assert.equal(await application.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox')), false);
    const boot = await page.evaluate(() => window.wraiter.boot());
    assert.equal(boot.prefs.hotkeys.save, runtime.os === 'darwin' ? 'Meta+S' : 'Ctrl+S');
    assert.equal(await page.evaluate(() => window.wraiter.os), runtime.os);
    const services = await page.evaluate(async () => ({
      fonts: await window.wraiter.listFonts(),
      senses: (await window.wraiter.thesaurus('happy', 'en-US')).senses,
      english: (await window.wraiter.offlineGrammar({ language: 'en-US', texts: ['She have a red bicycle.'] }))[0],
      swedish: (await window.wraiter.offlineGrammar({ language: 'sv-SE', texts: ['Det var ett mörk kväll.'] }))[0]
    }));
    assert.ok(services.fonts.length > 0 && services.senses.length > 0);
    assert.ok(services.english.some(hint => hint.rule.startsWith('neural:') && hint.replacement === 'has'), 'bundled neural inference');
    assert.ok(services.swedish.some(hint => hint.replacement === 'en mörk kväll'), 'bundled Java and Swedish rules');
    await application.evaluate(({ BrowserWindow, Menu }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.show(); window.focus();
      const help = Menu.getApplicationMenu().items.find(item => item.label.replace('&', '') === 'Help');
      help.submenu.items.find(item => item.label === 'Find a command…').click();
    });
    await page.bringToFront();
    const commands = page.getByRole('searchbox', { name: 'Find a command' });
    await commands.fill('settings general');
    await page.getByRole('group', { name: 'Matching commands' }).getByRole('button', { name: 'General', exact: true }).waitFor();
    await commands.press('Enter');
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    await settings.waitFor();
    assert.equal(await settings.getByRole('combobox', { name: 'Settings category', includeHidden: true }).inputValue(), 'general');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await editor.click();
    await page.keyboard.insertText(' A saved edit.');
    await application.close();
    application = null;
    assert.match(await fs.readFile(file, 'utf8'), /A saved edit/);
    application = await launch();
    const reopened = await application.firstWindow();
    await reopened.getByRole('textbox', { name: 'Manuscript editor', exact: true }).getByText(/A saved edit/).waitFor({ timeout: 60000 });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ...runtime, fonts: services.fonts.length, savedAndReopened: true, grammar: ['Java', 'ONNX'] }));
  } finally {
    if (application) await application.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
