// Run inside an extracted WRAITER Cloud release. All data is temporary and local.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');

async function main() {
  const directory = path.resolve(__dirname, '../..');
  const release = createRequire(path.join(directory, 'package.json'));
  const manifest = release('./package.json');
  assert.equal(manifest.name, 'wraiter-cloud');
  assert.ok(manifest.wraiterGrammar?.files?.length, 'Missing the release grammar manifest.');
  const mailPath = path.relative(directory, release.resolve('nodemailer'));
  assert.equal(mailPath.split(path.sep)[0], 'node_modules', 'Install mail dependencies in the extracted release.');
  assert.equal(path.relative(directory, release.resolve('jose')).split(path.sep)[0], 'node_modules', 'Install identity-token verification in the extracted release.');
  const { createApplication } = release('./cloud/server.cjs');
  const { hashPassword } = release('./cloud/auth.cjs');
  const { path: grammarPackPath, files: grammarPackFiles } = manifest.wraiterGrammar;
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-cloud-check-'));
  const origin = 'http://127.0.0.1:3020';
  const { server, store } = createApplication({ env: { WRAITER_ORIGIN: origin, WRAITER_DATA_DIR: data, WRAITER_STATIC_DIR: path.join(directory, 'dist-web'), WRAITER_SECURE_COOKIES: '0' } });
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const request = (url, options) => fetch('http://127.0.0.1:' + server.address().port + url, options);
    assert.deepEqual(await (await request('/api/social/providers')).json(), { providers: [] });
    const health = await (await request('/api/health')).json();
    assert.deepEqual(health, { ok: true, version: manifest.version, emailConfigured: false });
    const html = await (await request('/')).text();
    const entry = html.match(/<script\b[^>]*\bsrc="([^"]+)"/)?.[1];
    assert.ok(html.includes(`name="wraiter-release" content="${manifest.version}"`), 'Browser and service versions differ.');
    assert.ok(entry, 'The HTML entry must load the browser application.');
    assert.equal((await request(new URL(entry, origin).pathname, { method: 'HEAD' })).status, 200);
    const notices = await request('/third-party-notices.txt');
    assert.equal(notices.status, 200);
    assert.doesNotMatch(notices.headers.get('cache-control') || '', /immutable/);
    assert.equal(await notices.text(), await fs.readFile(path.join(directory, 'THIRD-PARTY-NOTICES.md'), 'utf8'));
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
