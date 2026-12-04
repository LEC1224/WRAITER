const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { providerFixture } = require('./social-provider-fixture.cjs');
const { launchBrowser } = require('./browser-launch.cjs');
const service = process.env.WRAITER_CLOUD_TEST_ROOT || path.resolve(__dirname, '../cloud');
const { createApplication } = require(path.join(service, 'server.cjs'));
const { hashPassword } = require(path.join(service, 'auth.cjs'));

(async () => {
  const provider = await providerFixture(), directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-social-ui-'));
  const port = Number(process.env.WRAITER_SOCIAL_TEST_PORT || 3068), origin = 'http://127.0.0.1:' + port, inbox = [];
  const { store, server } = createApplication({ env: { ...provider.env, WRAITER_DATA_DIR:path.join(directory,'cloud'), WRAITER_ORIGIN:origin,
    WRAITER_STATIC_DIR:process.env.WRAITER_WEB_TEST_DIST, WRAITER_SECURE_COOKIES:'0' }, socialFetch:provider.network, sendMail:async (email,kind,code) => inbox.push({email,kind,code}) });
  const { preparePrivateVault, sealDocument } = await import('../src/cloud-vault.js');
  const { newProject } = await import('../src/document.js');
  const email = 'reader@gmail.com', password = 'Synthetic-password2026', passphrase = 'a different local document passphrase';
  const user = store.createUser(email, await hashPassword(password)); store.verify(user.id);
  const { vault, key } = await preparePrivateVault(user.id,passphrase);
  store.saveVault(user.id,{vault,baseRevision:0});
  const project = newProject(); project.title = 'Existing private manuscript';
  const sealed = await sealDocument(key,user.id,project.id,{project,journal:[]}); store.save(user.id,project.id,{sealed},true);
  await new Promise(resolve => server.listen(port,'127.0.0.1',resolve));
  const browser = await launchBrowser(), errors = [];
  let app;
  const external = /^https:\/\/(?:accounts\.google\.com|login\.microsoftonline\.com|www\.facebook\.com|github\.com)\//;
  const callback = url => provider.authorize(url, new URL(url).hostname === 'accounts.google.com' ? {email} : {});
  async function tab() {
    const ctx = await browser.newContext();
    ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
    await ctx.route(external, route => route.fulfill({ status:302, headers:{ Location:callback(route.request().url()) }, body:'' }));
    // Intercept the external step in the same redirect chain as native/begin.
    // Carry the service's real browser-binding cookie through to its callback.
    await ctx.route('**/api/social/native/begin/*', async route => {
      const r = await route.fetch({maxRedirects:0});
      await route.fulfill({ response:r, headers:{...r.headers(),location:callback(r.headers().location)} });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000); return page;
  }
  const button = (p,name) => p.getByRole('button',{name,exact:true});
  const library = p => p.getByRole('heading',{name:'Document library',exact:true}).waitFor();
  try {
    const owner = await tab(); await owner.setViewportSize({width:390,height:844}); await owner.goto(origin);
    for (const name of ['Google','Microsoft','Facebook','GitHub']) await button(owner,'Sign in with ' + name).waitFor();
    assert.ok(await owner.locator('.social-signin').evaluate(element => element.scrollWidth <= element.clientWidth));
    await owner.locator('.social-brand img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    await button(owner,'Sign in with Google').click();
    await owner.getByRole('alert').filter({hasText:'already has a WRAITER account'}).waitFor();
    await owner.getByRole('link',{name:'Return to WRAITER'}).click();
    await owner.getByLabel('Email address').fill(email); await owner.getByLabel('Password',{exact:true}).fill(password);
    await button(owner,'Sign in').click();
    await owner.getByText('Sign-in methods',{exact:true}).click();
    await button(owner,'Connect Google').click(); await button(owner,'Disconnect Google').waitFor();
    assert.deepEqual(store.vault(user.id).vault,vault);
    const fresh = await tab(); await fresh.goto(origin); await button(fresh,'Sign in with Google').click();
    await fresh.getByLabel('Document passphrase',{exact:true}).fill(passphrase);
    await button(fresh,'Unlock documents').click(); await library(fresh);
    await fresh.getByText(project.title,{exact:true}).first().waitFor();
    assert.deepEqual(store.document(user.id,project.id).sealed,sealed);
    const plain = await tab(); await plain.goto(origin); await button(plain,'Sign in with Microsoft').click();
    await button(plain,'Email me a code').click(); await plain.getByLabel('Confirmation code').waitFor();
    assert.equal(inbox.at(-1).email,'microsoft@gmail.com');
    await plain.getByLabel('Confirmation code').fill(inbox.at(-1).code); await button(plain,'Confirm and continue').click();
    await button(plain,'Use unencrypted storage…').click(); await button(plain,'Store my cloud documents unencrypted').click(); await library(plain);
    const later = await tab(); await later.goto(origin); await button(later,'Sign in with Microsoft').click(); await library(later);
    assert.equal(store.vault(store.user('microsoft@gmail.com').id).vault.version,4);
    await later.getByRole('button',{name:/Account options for/}).click();
    await later.getByText('Set an account password',{exact:true}).click();
    assert.equal(await later.locator('input[name=change-current-password]').count(),0);
    const earlier = store.createUser('earlier@example.test',await hashPassword(password)); store.verify(earlier.id);
    await require('./vault-fixture.cjs').seedAccountVault(store,earlier.id,password);
    const old = await tab(); await old.goto(origin);
    await old.getByLabel('Email address').fill(earlier.email); await old.getByLabel('Password',{exact:true}).fill(password);
    await button(old,'Sign in').click(); await library(old);
    await old.getByRole('button',{name:/Account options for/}).click(); await old.getByText('Sign-in methods',{exact:true}).click();
    await button(old,'Connect GitHub').click(); await button(old,'Disconnect GitHub').waitFor();
    const legacy = await tab(); await legacy.goto(origin); await button(legacy,'Sign in with GitHub').click();
    await legacy.getByLabel('Account password',{exact:true}).fill(password); await button(legacy,'Unlock documents').click(); await library(legacy);
    assert.equal(store.vault(earlier.id).vault.version,2);
    const fb = await tab(); await fb.goto(origin); await button(fb,'Sign in with Facebook').click();
    await button(fb,'Email me a code').click(); await fb.getByLabel('Confirmation code').waitFor();
    assert.equal(inbox.at(-1).email,'facebook@gmail.com');
    await fb.getByLabel('Confirmation code').fill(inbox.at(-1).code); await button(fb,'Confirm and continue').click();
    await fb.getByText('Account controls',{exact:true}).click(); await fb.getByRole('checkbox',{name:/confirm permanent deletion/}).check();
    await button(fb,'Delete my account and data').click(); await button(fb,'Sign in').waitFor();
    assert.equal(store.user('facebook@gmail.com'),undefined);
    if (process.env.WRAITER_EXECUTABLE) {
      const { _electron } = require('playwright');
      const profile = path.join(directory,'profile'); await fs.mkdir(profile);
      await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({setupComplete:true,tutorialComplete:true,enabled:false,localGrammar:false,aiGrammar:false,spellcheck:false,startup:'restore'}));
      const env = {...process.env,WRAITER_USER_DATA:profile}; delete env.ELECTRON_RUN_AS_NODE;
      app = await _electron.launch({ executablePath:path.resolve(env.WRAITER_EXECUTABLE), args:[], env, timeout:60000 });
      assert.equal(await app.evaluate(({app}) => app.isPackaged),true);
      await app.evaluate(({app},base) => {
        const clientPath = process.getBuiltinModule('node:path').join(app.getAppPath(),'electron/cloud-client.cjs');
        const require = process.getBuiltinModule('node:module').createRequire(clientPath);
        const {CloudClient,CLOUD_ORIGIN} = require(clientPath), original = CloudClient.prototype.request;
        CloudClient.prototype.request = function (...args) {
          this.fetch = (url, init) => fetch(base + url.slice(CLOUD_ORIGIN.length),init);
          this.openExternal = async url => { globalThis.__socialBrowserUrl = base + url.slice(CLOUD_ORIGIN.length); globalThis.__socialBrowserOpened?.(globalThis.__socialBrowserUrl); };
          return original.apply(this,args);
        };
      },origin);
      const editor = await app.firstWindow(); editor.setDefaultTimeout(20000);
      await button(editor,'Cloud library').click(); const dialog = editor.getByRole('dialog',{name:'WRAITER cloud library'});
      const browserTab = await tab();
      async function desktopSignIn(name) {
        await app.evaluate(() => { globalThis.__socialBrowserUrl = null; });
        await button(dialog,'Sign in with ' + name).click();
        await button(dialog,'Cancel sign-in').waitFor();
        const destination = await app.evaluate(() => globalThis.__socialBrowserUrl || new Promise((resolve,reject) => {
          const timeout = setTimeout(() => reject(new Error('Desktop browser did not open.')),10000);
          globalThis.__socialBrowserOpened = url => { clearTimeout(timeout); resolve(url); };
        }));
        assert.ok(destination.startsWith(origin + '/api/social/native/begin/'));
        await browserTab.goto(destination);
        await browserTab.getByRole('heading',{name:'Return to WRAITER',exact:true}).waitFor();
      }
      await desktopSignIn('Google');
      await dialog.getByLabel('Document passphrase',{exact:true}).waitFor();
      assert.equal((await editor.evaluate(() => window.wraiter.cloudStatus())).vault.unlocked,false);
      await dialog.getByLabel('Document passphrase',{exact:true}).fill(passphrase); await button(dialog,'Unlock documents').click();
      await dialog.getByText(project.title,{exact:true}).waitFor();
      await button(dialog,'Sign out').click(); await desktopSignIn('Microsoft');
      await button(dialog,'Upload / update current manuscript').waitFor();
      const status = await editor.evaluate(() => window.wraiter.cloudStatus());
      assert.equal(status.vault.unlocked,true); assert.equal(status.vault.version,4); assert.equal(status.token,undefined);
      await button(dialog,'Sign out').click(); await button(dialog,'Sign in with Facebook').click();
      await button(dialog,'Cancel sign-in').click(); await dialog.getByRole('alert').waitFor();
      assert.equal((await editor.evaluate(() => window.wraiter.cloudStatus())).connected,false);
    }
    assert.deepEqual(errors,[]); console.log('Social sign-in passed for existing private and opted-out libraries' + (app ? ' on web and packaged desktop.' : ' on web.'));
  } finally {
    await app?.evaluate(({app}) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {});
    await browser.close(); await new Promise(resolve => server.close(resolve)); await fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
