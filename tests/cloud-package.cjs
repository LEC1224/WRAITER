// Verify an extracted server release using a temporary local account database.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');

async function main() {
  if (!process.argv[2]) throw new Error('Pass the extracted release directory after running npm ci there.');
  const directory = await fs.realpath(process.argv[2]);
  const release = createRequire(path.join(directory, 'package.json'));
  const manifest = release('./package.json');
  assert.equal(manifest.name, 'wraiter-cloud');
  assert.equal(manifest.version, require('../package.json').version);
  const mailPath = path.relative(directory, release.resolve('nodemailer'));
  assert.equal(mailPath.split(path.sep)[0], 'node_modules', 'Install mail dependencies in the extracted release.');
  const { createApplication } = release('./cloud/server.cjs');
  const { hashPassword } = release('./cloud/auth.cjs');
  const { grammarPackPath, grammarPackFiles } = await import('../src/web/grammar-pack-assets.js');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-cloud-check-'));
  const origin = 'http://127.0.0.1:3020';
  const { server, store } = createApplication({ env: { WRAITER_ORIGIN: origin, WRAITER_DATA_DIR: data, WRAITER_SECURE_COOKIES: '0' } });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const request = (url, options) => fetch('http://127.0.0.1:' + server.address().port + url, options);
    const health = await (await request('/api/health')).json();
    assert.deepEqual(health, { ok: true, version: manifest.version, emailConfigured: false });
    const html = await (await request('/')).text();
    const entry = html.match(/<script\b[^>]*\bsrc="([^"]+)"/)?.[1];
    assert.ok(entry, 'The HTML entry must load the browser application.');
    assert.equal((await request(new URL(entry, origin).pathname, { method: 'HEAD' })).status, 200);
    const email = 'reader@example.test', password = 'Synthetic writing test 2026';
    const user = store.createUser(email, await hashPassword(password));
    store.verify(user.id);
    const signedIn = await request('/api/auth/login', { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Wraiter-Request': '1' },
      body: JSON.stringify({ email, password }) });
    assert.equal(signedIn.status, 200);
    assert.equal((await signedIn.json()).user.id, user.id);
    for (const file of grammarPackFiles) {
      const response = await request(grammarPackPath + file.name);
      assert.equal(response.status, 200);
      assert.equal(Number(response.headers.get('Content-Length')), file.bytes);
      const digest = createHash('sha256');
      for await (const chunk of response.body) digest.update(chunk);
      assert.equal(digest.digest('hex'), file.sha256, file.name);
    }
    console.log(JSON.stringify({ passed: true, version: manifest.version, signedIn: true, grammarAssetsVerified: grammarPackFiles.length }));
  } finally {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(data, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
