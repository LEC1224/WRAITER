const assert = require('node:assert/strict');
const { launchBrowser } = require('./browser-launch.cjs');
const { setupPrivateVault } = require('./vault-fixture.cjs');

async function checkStorageChoice({ dialog, store, origin, passwordHash, marker }) {
  const account = store.createUser('storage-choice@example.test', passwordHash);
  store.verify(account.id);
  const browser = await launchBrowser();
  const errors = [];
  try {
    await dialog.getByLabel('Email', {exact:true}).fill(account.email);
    await dialog.getByLabel('Password', {exact:true}).fill('synthetic123');
    await dialog.getByRole('button',{name:'Sign in',exact:true}).click();
    const optOut = dialog.getByRole('button',{name:'Use unencrypted storage…'});
    await optOut.click();
    await dialog.getByText('Store cloud documents unencrypted?',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(store.vault(account.id).vault,null);
    await optOut.click();
    await dialog.getByRole('button',{name:'Store my cloud documents unencrypted'}).click();
    const upload = dialog.getByRole('button',{name:'Upload / update current manuscript'});
    await upload.waitFor();
    assert.equal(store.list(account.id).documents.length,0,'Opt-out alone must never upload a local desktop manuscript');
    await upload.click(); await dialog.getByText('Unencrypted cloud copy saved.',{exact:true}).waitFor();
    const [row]=store.list(account.id).documents;
    assert.equal(row.unencrypted,true);
    assert.ok(JSON.stringify(store.document(account.id,row.id).project).includes(marker));

    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(origin);
    await page.getByLabel('Email address',{exact:true}).fill(account.email);
    await page.getByLabel('Password',{exact:true}).fill('synthetic123');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('heading',{name:'Document library',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Document passphrase',{exact:true}).count(),0);
    await page.getByRole('button',{name:/Continue writing/}).first().click();
    const editor=page.getByRole('textbox',{name:'Manuscript editor',exact:true});
    await editor.getByText(marker,{exact:false}).waitFor();
    const revisionText='Edited in the passphrase-free cloud library.';
    await editor.fill(revisionText);
    await page.getByRole('button',{name:'Library',exact:true}).first().click();
    await page.getByRole('heading',{name:'Document library',exact:true}).waitFor();
    const saved=store.document(account.id,row.id);
    assert.ok(JSON.stringify(saved.project).includes(revisionText));
    const exportDone=page.waitForEvent('download');
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.getByRole('button',{name:'Download library',exact:true}).click();
    assert.match((await exportDone).suggestedFilename(),/\.zip$/);
    await page.getByRole('button',{name:/Account options for/}).click();
    await page.getByText('Document access',{exact:true}).click();
    await page.getByRole('button',{name:'Turn on cloud encryption',exact:true}).click();
    const phrase='private again on both clients';
    const recovery=await setupPrivateVault(page,phrase,false);
    await page.getByRole('button',{name:'Set a new document passphrase',exact:true}).waitFor();
    const encrypted=store.document(account.id,row.id);
    assert.ok(encrypted.sealed); assert.equal(encrypted.revision,saved.revision);
    const crypto=await import('../src/cloud-vault.js');
    const key=await crypto.unlockVault(account.id,store.vault(account.id).vault,recovery,{recovery:true});
    assert.deepEqual(await crypto.openDocument(key,account.id,row.id,encrypted.sealed),{project:saved.project,journal:saved.journal});

    // A disconnected tab has real edits encrypted with the preceding private key.
    // It must be able to recover them even when the change happens on desktop.
    const offlineText='Unsent edits made on another device.';
    let sawDraft;
    const pendingDraft=new Promise(resolve=>{ sawDraft=resolve; });
    await page.route('**/api/documents/**',async route=>{
      const req=route.request();
      if (req.method()!=='PUT') return route.continue();
      const sealed=req.postDataJSON().sealed;
      const local=await crypto.openDocument(key,account.id,row.id,sealed).catch(()=>null);
      if (JSON.stringify(local)?.includes(offlineText)) sawDraft();
      await route.abort('failed');
    });
    await page.getByRole('button',{name:/Account options for/}).click();
    await page.getByRole('button',{name:/Continue writing/}).first().click();
    await editor.fill(offlineText);
    await Promise.race([pendingDraft,page.waitForTimeout(20_000).then(()=>{throw Error('Offline draft was not preserved');})]);

    await dialog.getByRole('button',{name:'Refresh',exact:true}).click();
    await dialog.getByLabel('Document passphrase',{exact:true}).fill(phrase);
    await dialog.getByRole('button',{name:'Unlock documents',exact:true}).click();
    await upload.waitFor();
    await dialog.getByText('Document access',{exact:true}).click();
    await dialog.getByRole('button',{name:'Turn off cloud encryption…'}).click();
    await dialog.getByRole('button',{name:'Store my cloud documents unencrypted'}).click();
    await dialog.getByText('Your cloud documents are stored unencrypted in their chosen location.',{exact:true}).waitFor();
    const restored=store.document(account.id,row.id);
    assert.equal(restored.unencrypted,true); assert.deepEqual(restored.project,saved.project); assert.deepEqual(restored.journal,saved.journal);
    await page.reload(); await page.getByRole('heading',{name:'Document library',exact:true}).waitFor();
    await page.getByText('Recover drafts from an earlier encryption setting',{exact:true}).click();
    await page.getByLabel('Earlier document passphrase or recovery key').fill(phrase);
    await page.getByRole('button',{name:'Recover browser drafts',exact:true}).click();
    const recoveredRow=page.locator('.web-recovery > div').filter({hasText:saved.project.title}).first();
    await recoveredRow.waitFor();
    const draftDownload=page.waitForEvent('download');
    await recoveredRow.getByRole('button',{name:'Download recovery',exact:true}).click();
    const download=await draftDownload;
    assert.ok(download.suggestedFilename().endsWith('.wraiter'),'The recovered draft must download as a readable manuscript');
    const stream=await download.createReadStream(), chunks=[];
    for await (const chunk of stream) chunks.push(chunk);
    assert.ok(Buffer.concat(chunks).toString().includes(offlineText));
    assert.ok(!JSON.stringify(store.document(account.id,row.id)).includes(offlineText));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
module.exports={checkStorageChoice};
