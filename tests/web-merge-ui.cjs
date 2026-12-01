const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

async function main() {
  const { newProject, paragraph } = await import('../src/document.js');
  const { saveCheckpoint, checkoutCheckpoint, browserHistory } = await import('../src/web/checkpoints.js');
  const { createAccountVault, sealDocument, openDocument } = await import('../src/cloud-vault.js');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-web-merge-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3048), origin = 'http://127.0.0.1:' + port;
  const app = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0',
    WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async () => { throw new Error('Unexpected email'); } });
  let browser;
  try {
    await new Promise((resolve, reject) => app.server.once('error', reject).listen(port, '127.0.0.1', resolve));
    const password = 'synthetic-merge-2026', user = app.store.createUser('merge@example.test', await hashPassword(password));
    app.store.verify(user.id);
    const { vault, key } = await createAccountVault(user.id, password);
    app.store.saveVault(user.id, { vault, baseRevision: 0 });
    const base = saveCheckpoint(newProject(), 'Common ancestor'), baseId = browserHistory(base).headRevision;
    const incoming = { ...base.chapters[0], id: 'crossing', title: 'The crossing', content: { type: 'doc', content: [paragraph('The ferry arrived before dawn.')] } };
    const side = saveCheckpoint({ ...base, chapters: [...base.chapters, incoming] }, 'Ferry scene');
    const sideId = browserHistory(side).headRevision;
    const current = saveCheckpoint({ ...base, notes: 'Keep my current notes.', snapshots: checkoutCheckpoint(side, baseId).snapshots }, 'Current draft');
    const headId = browserHistory(current).headRevision;
    app.store.save(user.id, current.id, { sealed: await sealDocument(key, user.id, current.id, { project: current, journal: [] }) }, true);

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } }), page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/?document=' + encodeURIComponent(current.id));
    await page.locator('input[name=email]').fill(user.email);
    await page.locator('input[name=password]').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('textbox', { name: 'Manuscript editor', exact: true }).waitFor();
    await page.locator('[data-tour=history]').click();
    await page.getByRole('tab', { name: /^Checkpoints/ }).click();
    await page.getByRole('button', { name: /Open history map/ }).click();
    const map = page.getByRole('dialog', { name: 'History map' });
    await map.getByRole('searchbox', { name: 'Find a passage or version' }).fill('Ferry scene');
    await map.locator('.map-results button').filter({ has: page.getByText('Ferry scene', { exact: true }) }).first().click();
    await map.getByRole('complementary', { name: 'Selected history' }).getByRole('heading', { name: 'Ferry scene', exact: true }).waitFor();
    await map.getByRole('button', { name: 'Merge into current draft' }).click();
    const review = page.getByRole('dialog', { name: 'Merge into current draft' });
    const apply = review.getByRole('button', { name: 'Apply merge' });
    await apply.waitFor();
    await context.setOffline(true);
    await apply.click();
    await review.waitFor({ state: 'hidden' });
    await page.getByText(/Merged into this browser’s draft/).waitFor();
    const local = await page.evaluate(() => window.wraiter.currentProject());
    assert.deepEqual(local.chapters.map(chapter => chapter.id), [base.chapters[0].id, incoming.id]);
    assert.equal(local.notes, current.notes);
    assert.equal(browserHistory(local).entries[0].parentRevisions[1], sideId);
    await context.setOffline(false);
    await page.evaluate(() => window.wraiter.flush());
    const remote = await openDocument(key, user.id, current.id, app.store.document(user.id, current.id).sealed);
    assert.deepEqual(remote.project.chapters, local.chapters);
    assert.equal(remote.project.notes, current.notes);
    assert.deepEqual(browserHistory(remote.project).entries[0].parentRevisions, [headId, sideId]);
    assert.equal(remote.project.historySequence, remote.journal.at(-1).sequence);
    assert.ok(remote.journal.some(event => event.kind === 'edit' && event.entry.label === 'Merge · Ferry scene'));
    assert.deepEqual(errors, []);
    console.log('PASS offline history-map merge, both parents, manuscript, local draft, journal and automatic cloud retry');
  } finally {
    await browser?.close();
    await new Promise(resolve => app.server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
