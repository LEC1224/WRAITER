const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createApplication } = require('./server.cjs');
const { stageAlternateWeb } = require('./ops/stage-alternate-web.cjs');

const primary = 'https://write.private.example', alternate = 'https://write.second.example';
const privateHost = 'write.private.example', alternateHost = 'write.second.example';

test('alternate staging scans binary chunk boundaries and can retry a rejected build', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-stage-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'input'), destination = path.join(directory, 'output');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), primary);
  const filename = path.join(source, 'model.onnx');
  const bytes = Buffer.alloc(260000, 0xfd);
  const stage = () => stageAlternateWeb(source, destination, primary, alternate, 'noreply@private.example');
  for (const boundary of [65536, 131072]) {
    for (const offset of [1, 8, 14]) {
      const sample = Buffer.from(bytes);
      sample.write('PrIvAtE.ExAmPlE', boundary - offset, 'ascii');
      await fs.writeFile(filename, sample);
      await assert.rejects(stage, /Original domain is still present in model\.onnx/);
      await assert.rejects(fs.stat(destination), { code: 'ENOENT' });
    }
  }
  await fs.writeFile(filename, bytes);
  await stage();
  assert.deepEqual(await fs.readFile(path.join(destination, 'model.onnx')), bytes);
  assert.equal(await fs.readFile(path.join(destination, 'index.html'), 'utf8'), alternate);
  await assert.rejects(stage, { code: 'EEXIST' });
  assert.deepEqual(await fs.readFile(path.join(destination, 'model.onnx')), bytes);
});

async function setup(t, alternateKey, { alternateEnabled = true, social } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-origins-'));
  const staticDir = path.join(directory, 'primary'), aliasDir = path.join(directory, 'alternate');
  await fs.mkdir(staticDir);
  await fs.writeFile(path.join(staticDir, 'index.html'), `Sign in at ${primary}`);
  await fs.writeFile(path.join(staticDir, 'privacy.html'), 'Email is sent from noreply@private.example through a mail provider.');
  await fs.writeFile(path.join(staticDir, 'bundle.js.map'), privateHost);
  await stageAlternateWeb(staticDir, aliasDir, primary, alternate, 'noreply@private.example');
  const env = {
    ...social?.env,
    WRAITER_ORIGIN: primary,
    WRAITER_ALIAS_ORIGIN: alternateEnabled ? alternate : undefined,
    WRAITER_STATIC_DIR: staticDir,
    WRAITER_ALIAS_STATIC_DIR: aliasDir,
    WRAITER_DATA_DIR: path.join(directory, 'data'),
    WRAITER_RESEND_KEY: 'mock-primary-key',
    WRAITER_ALIAS_RESEND_KEY: alternateKey
  };
  const { server, store } = createApplication({ env, socialFetch: social?.network });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  });
  function request(host, pathname, { origin, body, headers = {}, method = body ? 'POST' : 'GET' } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: server.address().port, path: pathname, method,
        headers: { Host: host, 'X-Wraiter-Request': '1', ...(origin ? { Origin: origin } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', fragment => { text += fragment; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  return { request, store };
}

test('social connections work across both hosts with separate browser cookies and GitHub callbacks', async t => {
  const social = await require('../tests/social-provider-fixture.cjs').providerFixture();
  const { request } = await setup(t, '', { social });
  async function flow(host, origin, fields = {}) {
    const start = await request(host, '/api/social/start', { origin, body: { provider: 'github' } });
    assert.equal(start.status, 200);
    const cookie = start.headers['set-cookie'][0];
    assert.match(cookie, /^__Host-wraiter-social=/); assert.match(cookie, /; Secure/); assert.doesNotMatch(cookie, /Domain=/);
    const headers = { Cookie: cookie.split(';')[0] }, url = new URL(JSON.parse(start.text).url);
    assert.equal(url.searchParams.get('redirect_uri'), origin + '/api/social/callback/github');
    assert.equal(url.searchParams.get('client_id'), origin === primary ? 'github-client' : 'alias_github-client');
    const callback = new URL(social.authorize(url, fields));
    const other = origin === primary ? alternateHost : privateHost;
    assert.equal((await request(other, callback.pathname + callback.search, { headers })).headers.location, '/social/complete?expired');
    await request(host, callback.pathname + callback.search, { headers });
    const stage = JSON.parse((await request(host, '/api/social/continue', { headers })).text);
    if (stage.stage !== 'ready') return stage;
    const finish = await request(host, '/api/social/finish', { origin, body:{}, headers });
    const session = finish.headers['set-cookie'][0].split(';')[0];
    return JSON.parse((await request(host, '/api/auth/me', { headers:{ Cookie:session } })).text).user;
  }
  const created = await flow(privateHost,primary);
  assert.equal(created.email,'github@gmail.com');
  assert.equal((await flow(alternateHost,alternate)).id,created.id);
  const unavailable = await flow(alternateHost,alternate,{ subject:'77777',email:'new@example.test' });
  assert.equal(unavailable.stage,'error'); assert.match(unavailable.message,/creation is currently unavailable/);
});


test('device approval crosses the two web origins without sharing a cookie or exposing an unlock secret', async t => {
  const { request, store } = await setup(t, 'synthetic-mail-key');
  const { token, digest } = require('./auth.cjs');
  const crypto = await import('../src/cloud-vault.js');
  const user = store.createUser('pair@example.test', 'unused-test-hash'); store.verify(user.id);
  const created = await crypto.preparePrivateVault(user.id, 'private cross-origin passphrase');
  const state = store.saveVault(user.id, { vault: created.vault, baseRevision: 0 });
  function client(host, origin) {
    const value = token();
    store.addSession(digest(value), user.id, Date.now() + 600000, 'web');
    return (path, method, body) => request(host, path, { method, origin, body, headers: { Cookie: '__Host-wraiter=' + value, 'X-Wraiter-Vault-Version': '3' } });
  }
  const newDevice = client(alternateHost, alternate), trusted = client(privateHost, primary);
  const code = crypto.newApprovalCode(), target = await crypto.deviceTransfer(user.id, state, code);
  const from = await crypto.deviceTransfer(user.id, JSON.parse((await trusted('/api/vault', 'GET')).text), code);
  const receiver = await target.receiver();
  const route = '/api/device-approvals/' + target.id;
  assert.equal((await newDevice('/api/device-approvals', 'POST', { id: target.id, revision: state.revision, recipient: receiver.recipient })).status, 201);
  assert.equal((await trusted(route, 'GET')).status, 404);
  const { recipient } = JSON.parse((await trusted(route + '/recipient', 'GET')).text);
  assert.equal((await trusted(route, 'PUT', { revision: state.revision, envelope: await from.seal(created.key, recipient) })).status, 200);
  const reply = JSON.parse((await newDevice(route, 'GET')).text);
  await crypto.verifyVaultKey(user.id, state.vault, await receiver.open(reply.envelope));
  assert.equal((await newDevice(route, 'DELETE')).status, 200);
  assert.equal((await newDevice(route, 'GET')).status, 404);
});

test('alternate entry serves its own assets and cannot use the original mail configuration', async t => {
  const { request, store } = await setup(t);
  const alternatePage = await request(alternateHost, '/');
  assert.equal(alternatePage.status, 200);
  assert.match(alternatePage.text, /write\.second\.example/);
  assert.equal(alternatePage.headers['x-robots-tag'], 'noindex');
  assert.doesNotMatch((await request(alternateHost, '/privacy.html')).text, /private\.example/);
  assert.equal((await request(alternateHost, '/bundle.js.map')).status, 404);
  assert.equal((await request(privateHost, '/bundle.js.map')).status, 200);
  assert.equal((await request('unlisted.example', '/', { headers: { 'X-Forwarded-Host': alternateHost } })).status, 421);
  assert.equal((await request(alternateHost, '//write.private.example/api/health')).status, 400);
  assert.equal(JSON.parse((await request(alternateHost, '/api/health')).text).emailConfigured, false);
  assert.equal(JSON.parse((await request(privateHost, '/api/health')).text).emailConfigured, true);
  const sample = { email: 'new@example.com', password: 'wraiter1234' };
  assert.equal((await request(alternateHost, '/api/auth/register', { origin: primary, body: sample })).status, 403);
  const registration = await request(alternateHost, '/api/auth/register', { origin: alternate, body: sample });
  assert.equal(registration.status, 503);
  assert.equal(JSON.parse(registration.text).code, 'ACCOUNT_EMAIL_UNAVAILABLE');
  assert.ok(!store.user(sample.email));
});

test('both sites share accounts but use their own confirmation and reset mail', async t => {
  const { request } = await setup(t, 'mock-alternate-key');
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    messages.push({ authorization: options.headers.Authorization, ...JSON.parse(options.body) });
    return new Response('{}', { status: 200 });
  });
  const account = { email: 'writer@example.com', password: 'wraiter1234' };
  assert.equal((await request(alternateHost, '/api/auth/register', { origin: alternate, body: account })).status, 202);
  assert.equal(messages[0].from, 'WRAITER <noreply@write.second.example>');
  const token = messages[0].text.match(/\/verify#token=([\w-]{43})/)[1];
  const verified = await request(alternateHost, '/api/auth/verify', { origin: alternate, body: { token } });
  assert.equal(verified.status, 200);
  assert.match(verified.headers['set-cookie'][0], /^__Host-wraiter=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  const signedIn = await request(privateHost, '/api/auth/login', { origin: primary, body: account });
  assert.equal(signedIn.status, 200);
  assert.equal(JSON.parse(signedIn.text).user.id, JSON.parse(verified.text).user.id);
  assert.equal((await request(alternateHost, '/api/auth/forgot', { origin: alternate, body: { email: account.email } })).status, 202);
  assert.match(messages[1].text, /https:\/\/write\.second\.example\/reset#token=/);
  for (const message of messages) {
    assert.equal(message.authorization, 'Bearer mock-alternate-key');
    assert.doesNotMatch(JSON.stringify(message), /private\.example/);
  }
});

test('an HTTPS site does not serve the original web files when the alternate configuration is absent', async t => {
  const { request } = await setup(t, undefined, { alternateEnabled: false });
  assert.equal((await request(privateHost, '/')).status, 200);
  const response = await request(alternateHost, '/');
  assert.equal(response.status, 421);
  assert.doesNotMatch(response.text, /private\.example/);
});
