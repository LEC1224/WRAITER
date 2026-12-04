const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchBrowser } = require('./browser-launch.cjs');
const { createApplication } = require('../cloud/server.cjs');
const { hashPassword } = require('../cloud/auth.cjs');

(async () => {
  const { createVault, unlockVault, sealDocument, openDocument } = await import('../src/cloud-vault.js');
  const { newProject } = await import('../src/document.js');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wraiter-account-ui-'));
  const port = Number(process.env.WRAITER_WEB_TEST_PORT || 3039), origin = 'http://127.0.0.1:' + port, messages = [];
  const app = createApplication({ env: { WRAITER_DATA_DIR: data, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0', WRAITER_STATIC_DIR: process.env.WRAITER_WEB_TEST_DIST }, sendMail: async (email,kind,link) => messages.push({email,kind,link}) });
  await new Promise(resolve => app.server.listen(port, '127.0.0.1', resolve));
  const browser = await launchBrowser();
  const context = await browser.newContext({viewport:{width:1440,height:960}}), page = await context.newPage();
  const output = path.join(__dirname, '../test-output/web-account'); fs.mkdirSync(output,{recursive:true});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  const email='account-access@example.com', password='accountpassword2026', changed='changedpassword2026', reset='resetpassword2026', trusted='trustedpassword2026';
  const user=app.store.createUser(email,await hashPassword(password)); app.store.verify(user.id);
  const old=await createVault(user.id,'old document secret 2026'), project=newProject(); project.title='Preserved encrypted manuscript';
  project.chapters[0].content.content[0].content=[{type:'text',text:'The same private manuscript survives every password operation.'}];
  app.store.saveVault(user.id,{vault:old.vault,baseRevision:0}); const sealed=await sealDocument(old.key,user.id,project.id,{project,journal:[]}); app.store.save(user.id,project.id,{sealed},true);
  const library=p=>p.getByRole('heading',{name:'Document library',exact:true}).waitFor();
  const resumed = async (target, pwd, remembered) => {
    const heading = target.getByRole('heading', { name: 'Document library', exact: true });
    const unlock = target.getByRole('button', { name: 'Unlock documents', exact: true });
    await heading.or(unlock).first().waitFor();
    assert.equal(await unlock.isVisible(), !remembered, 'reload uses the key-storage capability of this browser');
    if (!remembered) { await target.getByLabel('Document passphrase', {exact:true}).fill(passphrase); await unlock.click(); }
    await heading.waitFor();
  };
  const supportsStoredKey = () => page.evaluate(async () => {
    const name = 'wraiter-test-key-capability';
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('probe');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('probe', 'readwrite'), store = tx.objectStore('probe');
        store.put(key, 'test');
        const read = store.get('test');
        tx.oncomplete = () => resolve(read.result instanceof CryptoKey);
        tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      if (!['DataCloneError', 'UnknownError', 'OperationError'].includes(error.name)) throw error;
      return false;
    } finally { db.close(); indexedDB.deleteDatabase(name); }
  });
  const signIn=async(p,pwd)=>{await p.getByRole('button',{name:'Sign in',exact:true}).waitFor();await p.locator('input[name=email]').fill(email);await p.locator('input[name=password]').fill(pwd);await p.getByRole('button',{name:'Sign in',exact:true}).click();};
  const cached=()=>page.evaluate(async()=>new Promise((resolve,reject)=>{const req=indexedDB.open('wraiter-session-keys',1);req.onsuccess=()=>{const tx=req.result.transaction('keys','readonly'),read=tx.objectStore('keys').getAll();read.onsuccess=()=>resolve(read.result.map(r=>({userId:r.userId,tag:r.sessionCacheTag,key:r.wrappingKey?.constructor.name,fields:Object.keys(r)})));read.onerror=reject;};req.onerror=reject;}));
  const passphrase='a private separate vault passphrase';
  const preserved=async()=>{const state=app.store.vault(user.id),key=await unlockVault(user.id,state.vault,passphrase);assert.equal(state.vault.version,3);assert.deepEqual(app.store.document(user.id,project.id).sealed,sealed);assert.equal((await openDocument(key,user.id,project.id,sealed)).project.title,project.title);};
  const forgot=async(ctx)=>{const r=await ctx.request.post(origin+'/api/auth/forgot',{headers:{Origin:origin,'X-Wraiter-Request':'1'},data:{email}});assert.equal(r.status(),202);return messages.at(-1).link;};
  const resetForm=async(p,link,pwd)=>{await p.goto(link);await p.getByRole('heading',{name:'Set account password',exact:true}).waitFor();await p.locator('input[name=password]').fill(pwd);await p.locator('input[name=password-confirmation]').fill(pwd);await p.getByRole('button',{name:'Reset password',exact:true}).click();await p.getByRole('button',{name:'Sign in',exact:true}).waitFor();};
  try {
    await page.goto(origin);
    await signIn(page,password);
    const secret = page.getByLabel('Document passphrase', {exact:true});
    await secret.fill('incorrect previous secret');
    await page.getByRole('button',{name:'Unlock documents'}).click();await page.getByRole('alert').waitFor();
    assert.equal(app.store.vault(user.id).vault.version,1);
    assert.deepEqual(app.store.document(user.id,project.id).sealed,sealed);
    await secret.fill('old document secret 2026');
    await page.getByRole('button',{name:'Unlock documents'}).click();await library(page);
    await page.getByRole('button',{name:/Account options for/}).click();
    await page.getByText('Document access',{exact:true}).click();
    await page.getByRole('button',{name:'Upgrade document protection'}).click();
    await page.getByLabel('New document passphrase',{exact:true}).fill(passphrase);
    await page.getByLabel('Confirm document passphrase').fill(passphrase);
    await page.getByLabel('Remember document access on this device').check();
    await page.getByRole('button',{name:'Save document passphrase'}).click();
    await page.getByRole('button',{name:'Set a new document passphrase'}).waitFor();
    await preserved();
    const remembers = await supportsStoredKey(), stored = await cached();
    assert.equal(stored.length, remembers ? 1 : 0);
    if (remembers) { assert.equal(stored[0].key, 'CryptoKey'); assert.equal(stored[0].fields.includes('password'), false); }
    await page.reload();await resumed(page,password,remembers);const tab=await context.newPage();await tab.goto(origin);await resumed(tab,password,remembers);
    await page.goto(origin+'/verify#token=not-a-real-token');await page.getByRole('heading',{name:'Confirm email address',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Document library',exact:true}).count(),0);await page.goto(origin);await resumed(page,password,remembers);
    const second=await browser.newContext(), p2=await second.newPage();await p2.goto(origin);await signIn(p2,password);await resumed(p2,passphrase,false);
    const oldSession = await (await context.request.get(origin+'/api/auth/me')).json();
    await page.locator('.web-header-actions > button').last().click();await page.locator('summary').filter({hasText:'Change password'}).click();await page.locator('input[name=change-current-password]').fill(password);await page.locator('input[name=change-new-password]').fill(changed);await page.locator('input[name=change-confirmation]').fill(changed);await page.getByRole('button',{name:'Change password',exact:true}).click();await page.getByText('Password changed. Your documents are available.',{exact:true}).waitFor();await preserved(changed);const beforeStale=app.store.vault(user.id);const stale=await context.request.put(origin+'/api/vault',{headers:{Origin:origin,'X-Wraiter-Request':'1','X-Wraiter-User':user.id,'X-Wraiter-Session':oldSession.sessionCacheTag},data:{vault:beforeStale.vault,baseRevision:beforeStale.revision}});assert.equal(stale.status(),409);assert.equal((await stale.json()).code,'ACCOUNT_CHANGED');assert.equal(app.store.vault(user.id).revision,beforeStale.revision);await page.reload();await resumed(page,changed,remembers);
    await tab.getByRole('button',{name:'Refresh library',exact:true}).click();await tab.getByRole('button',{name:'Sign in',exact:true}).waitFor();await page.reload();await resumed(page,changed,remembers);await tab.close();
    await p2.reload();await p2.getByRole('button',{name:'Sign in',exact:true}).waitFor();await second.close();
    await page.locator('.web-header-actions > button').last().click();await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('button',{name:'Sign in',exact:true}).waitFor();assert.equal((await cached()).length,0);
    await signIn(page,password);await page.getByRole('alert').waitFor();await signIn(page,changed);await resumed(page,passphrase,false);await page.evaluate(async()=>new Promise(resolve=>{const req=indexedDB.open('wraiter-session-keys',1);req.onsuccess=()=>{const tx=req.result.transaction('keys','readwrite');tx.objectStore('keys').clear();tx.oncomplete=resolve;};}));const sessionBeforeUnlock = await (await context.request.get(origin + '/api/auth/me')).json(), unlockRequests = [];
    const watch = req => { if (new URL(req.url()).pathname === '/api/auth/login') unlockRequests.push(req.method()); };
    page.on('request', watch); await page.reload();
    const unlock = page.getByRole('button', { name: 'Unlock documents', exact: true });
    await unlock.waitFor(); assert.ok((await page.locator('.web-vault-card').innerText()).includes(email));
    await page.getByLabel('Document passphrase',{exact:true}).fill('incorrect local password'); await unlock.click(); await page.getByRole('alert').waitFor();
    await page.getByLabel('Document passphrase',{exact:true}).fill(passphrase); await unlock.click(); await library(page);
    const sessionAfterUnlock = await (await context.request.get(origin + '/api/auth/me')).json();
    assert.deepEqual(unlockRequests, []); assert.equal(sessionAfterUnlock.sessionCacheTag, sessionBeforeUnlock.sessionCacheTag);
    page.off('request', watch);
    // An account reset on a fresh browser cannot replace a private vault.
    const remote=await browser.newContext(), remotePage=await remote.newPage();
    const before=app.store.vault(user.id);
    await resetForm(remotePage,await forgot(remote),reset);await signIn(remotePage,reset);
    await remotePage.getByRole('heading',{name:'Unlock documents',exact:true}).waitFor();
    await remotePage.getByLabel('Document passphrase',{exact:true}).fill(reset);
    await remotePage.getByRole('button',{name:'Unlock documents'}).click();await remotePage.getByRole('alert').waitFor();
    await remotePage.getByRole('button',{name:'Use recovery key'}).click();
    await remotePage.getByLabel('Saved recovery key').fill(old.recoveryKey);
    await remotePage.getByLabel('Remember document access on this device').check();
    await remotePage.getByRole('button',{name:'Unlock documents'}).click();await library(remotePage);
    await remotePage.screenshot({path:path.join(output,'account-recovered.png'),fullPage:true});
    const link=await forgot(remote);await resetForm(remotePage,link,trusted);await signIn(remotePage,trusted);
    await resumed(remotePage,passphrase,remembers);
    assert.deepEqual(app.store.vault(user.id),before);
    await preserved();
    await remote.close();assert.deepEqual(errors,[]);console.log('PASS account-key migration, wrong-secret preservation, available key storage, local unlock, reload/new-tab, verification route, password change/session revocation, logout purge, remote reset recovery and trusted-device reset');
  } catch(error) {await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
  finally {await browser.close();await new Promise(resolve=>app.server.close(resolve));fs.rmSync(data,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});


