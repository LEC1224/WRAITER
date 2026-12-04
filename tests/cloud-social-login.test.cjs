const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { providerFixture } = require('./social-provider-fixture.cjs');
const service = process.env.WRAITER_CLOUD_TEST_ROOT || path.resolve(__dirname, '../cloud');
const { createApplication } = require(path.join(service, 'server.cjs'));
const auth = require(path.join(service, 'auth.cjs'));
const { challenge, providers } = require(path.join(service, 'social-providers.cjs'));
const { browserLogin } = require('../electron/social-login.cjs');

async function setup(t) {
  const provider = await providerFixture(), directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter-social-')), mail = [];
  const origin = 'http://127.0.0.1:3020';
  const { server, store } = createApplication({ env: { ...provider.env, WRAITER_DATA_DIR: directory, WRAITER_ORIGIN: origin, WRAITER_SECURE_COOKIES: '0' },
    socialFetch: provider.network, sendMail: async (email, kind, value) => mail.push({ email, kind, value }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); });
  function browser() {
    const cookies = new Map(), base = 'http://127.0.0.1:' + server.address().port;
    return async (route, body, extraHeaders = {}, method = body === undefined ? 'GET' : 'POST') => {
      const url = new URL(route, origin), headers = { 'X-Wraiter-Request':'1', Origin:origin, Cookie:[...cookies].map(([k,v]) => k + '=' + v).join('; '), ...extraHeaders };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const r = await fetch(base + url.pathname + url.search, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect:'manual' });
      for (const cookie of r.headers.getSetCookie()) { const [k,v] = cookie.split(';')[0].split('='); cookies.set(k,v); }
      return { status: r.status, location: r.headers.get('Location'), ...await r.json().catch(() => ({})) };
    };
  }
  async function begin(b, id, fields = {}, intent = 'signin') {
    const { url } = await b('/api/social/start', { provider:id, intent });
    const callback = provider.authorize(url, fields);
    assert.equal((await b(callback)).location, '/social/complete');
    return b('/api/social/continue');
  }
  return { store, mail, provider, browser, begin };
}
test('the alternate GitHub callback shares the primary registration unless its own complete pair is configured', () => {
  const alternate = { alternate: true, origin: 'https://other.example.test' };
  const shared = { WRAITER_GITHUB_CLIENT_ID: 'shared', WRAITER_GITHUB_CLIENT_SECRET: 'first' };
  const override = { ...shared, WRAITER_ALIAS_GITHUB_CLIENT_ID: 'other' };
  assert.equal(providers(shared).config('github', alternate).client, 'shared');
  assert.equal(providers(override).config('github', alternate), null);
  const github = providers({ ...override, WRAITER_ALIAS_GITHUB_CLIENT_SECRET: 'second' }).config('github', alternate);
  assert.deepEqual(github, { id: 'github', client: 'other', secret: 'second', redirect: alternate.origin + '/api/social/callback/github' });
  assert.equal(providers({ WRAITER_MICROSOFT_CLIENT_ID: 'old', WRAITER_MICROSOFT_CLIENT_SECRET: 'unused' }).config('microsoft', alternate), null);
});
test('all three providers create accounts, confirm contact ownership and return to the same identity', async t => {
  const { store, mail, browser, begin } = await setup(t);
  assert.deepEqual((await browser()('/api/social/providers')).providers.map(p => p.id), ['google','facebook','github']);
  for (const id of ['google','facebook','github']) {
    const b = browser(), step = await begin(b,id);
    let code;
    if (id === 'facebook') {
      assert.equal(step.stage, 'email');
      assert.equal((await b('/api/social/finish', {})).status,400);
      assert.equal(step.email, '');
      assert.equal((await b('/api/social/email', { email: 'facebook@gmail.com' })).status,200);
      assert.equal(mail.at(-1).kind,'social-code'); code = mail.at(-1).value;
      assert.equal((await b('/api/social/finish', { code:'00000000' })).status,400);
    } else assert.equal(step.stage,'ready');
    assert.equal((await b('/api/social/finish', { code })).status,200);
    const { user } = await b('/api/auth/me');
    assert.ok(user.passwordless); assert.equal(user.email,id + '@gmail.com');
    assert.equal(store.vault(user.id).vault,null);
    assert.equal((await b('/api/social/finish', { code })).status,400);
    assert.equal((await b('/api/social/unlink', { provider:id })).status,409);
    const again = browser();
    assert.equal((await begin(again,id,{email:'changed@example.test'})).stage,'ready');
    assert.equal((await again('/api/social/finish',{})).status,200);
    assert.equal((await again('/api/auth/me')).user.id,user.id);
  }
});
test('existing account links explicitly after authentication, can confirm, unlink and retain its library', async t => {
  const { store, mail, browser, begin } = await setup(t);
  const password = 'legacyPassword2026', email = 'reader@gmail.com';
  const user = store.createUser(email, await auth.hashPassword(password)); store.verify(user.id);
  const b = browser(), fields = { email };
  const blocked = await begin(b, 'google', fields);
  assert.equal(blocked.stage,'error'); assert.match(blocked.message,/already has a WRAITER account/);
  assert.equal((await b('/api/auth/me')).status,401);
  const owner = browser(); await owner('/api/auth/login', { email, password });
  store.db.prepare('UPDATE session_auth SET confirmed=0').run();
  assert.equal((await owner('/api/social/start', { provider:'google', intent:'link' })).status,403);
  assert.equal((await owner('/api/social/password-proof',{password:'incorrect'})).status,403);
  assert.equal((await owner('/api/social/password-proof',{password})).status,200);
  assert.equal((await begin(owner,'google',fields,'link')).stage,'ready');
  assert.equal((await owner('/api/social/finish',{})).status,200);
  assert.deepEqual((await owner('/api/social/methods')).linked,['google']);
  await begin(b,'google',fields); await b('/api/social/finish',{});
  assert.equal((await b('/api/auth/me')).user.id,user.id);
  store.db.prepare('UPDATE session_auth SET confirmed=0').run();
  await begin(owner,'google',{...fields,subject:'different-user'},'reauth');
  assert.equal((await owner('/api/social/finish',{})).status,403);
  await begin(owner,'google',fields,'reauth'); assert.equal((await owner('/api/social/finish',{})).status,200);
  assert.equal((await owner('/api/social/unlink',{provider:'google'})).status,200);
  assert.equal((await b('/api/auth/me')).status,401);
  assert.equal((await owner('/api/auth/me')).user.id,user.id);
  const claimed = browser(); await begin(claimed,'facebook',{email});
  assert.equal((await claimed('/api/social/email',{email})).status,200);
  assert.equal((await claimed('/api/social/finish',{ code:mail.at(-1).value })).status,409);
  assert.equal((await claimed('/api/auth/me')).status,401);
});
test('social-only accounts can set a password or explicitly delete their account after a recent sign-in', async t => {
  const { store, browser, begin } = await setup(t), b = browser();
  await begin(b,'github'); await b('/api/social/finish',{});
  const {user} = await b('/api/auth/me');
  store.db.prepare('UPDATE session_auth SET confirmed=0').run();
  const change = { newPassword:'newPasswords2026', baseRevision:0, vault:null };
  assert.equal((await b('/api/account/password',change)).status,403);
  assert.equal((await b('/api/account',{confirmDelete:true},{},'DELETE')).status,403);
  await begin(b,'github',{},'reauth'); await b('/api/social/finish',{});
  assert.equal((await b('/api/account',{}, {},'DELETE')).status,400);
  assert.equal((await b('/api/account/password',change)).status,200);
  assert.equal((await b('/api/auth/me')).user.passwordless,undefined);
  assert.equal((await b('/api/social/unlink',{provider:'github'})).status,200);
  const login = await browser()('/api/auth/login',{email:user.email,password:change.newPassword});
  assert.equal(login.user.id,user.id);
  const other = browser(); await begin(other,'google'); await other('/api/social/finish',{});
  assert.equal((await other('/api/account',{confirmDelete:true},{},'DELETE')).status,200);
  assert.equal(store.user('google@gmail.com'),undefined);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM social_identities').get().n,0);
});
test('browser binding, signature, nonce, issuer, audience, session change and code replay are enforced', async t => {
  const { browser, begin, provider } = await setup(t);
  const b = browser();
  assert.equal((await b('/api/social/start',{provider:'google'},{Origin:'https://example.test'})).status,403);
  const { url } = await b('/api/social/start',{provider:'google'}), callback = provider.authorize(url);
  assert.match((await browser()(callback)).location,/expired/);
  const changed = new URL(callback); changed.searchParams.set('state',auth.token());
  assert.match((await b(changed)).location,/expired/);
  assert.equal((await b(callback)).location,'/social/complete');
  assert.match((await b(callback)).location,/expired/);
  await b('/api/social/finish',{});
  for (const [id, fields] of [['google',{badSignature:true}],['google',{claims:{nonce:'different'}}],['google',{claims:{iss:'https://example.test'}}],['google',{claims:{aud:'wrong-app'}}],['google',{expiry:-1}],['facebook',{debug:{app_id:'wrong-app'}}]]) {
    assert.equal((await begin(b,id,fields)).stage,'error');
  }
  await begin(b,'github',{},'link');
  await b('/api/auth/logout',{});
  assert.equal((await b('/api/social/finish',{})).status,409);
});
test('native transfer requires the initiating device and consumes the grant once', async t => {
  const { provider, browser, store } = await setup(t);
  const device = browser(), web = browser(), state = auth.token(), verifier = auth.token();
  async function handoff(intent, token) {
    const headers = token ? { Authorization:'Bearer ' + token } : {};
    const { ticket } = await device('/api/social/native/start', { intent, provider:'github', state, challenge:challenge(verifier), port:54321 }, headers);
    const begin = await web('/api/social/native/begin/' + ticket);
    assert.equal((await web('/api/social/native/begin/' + ticket)).status,400);
    await web(provider.authorize(begin.location));
    const result = await web('/api/social/finish', {}), loopback = new URL(result.next);
    assert.equal(loopback.origin,'http://127.0.0.1:54321'); assert.equal(loopback.searchParams.get('state'),state); assert.equal((await web('/api/auth/me')).status,401);
    return loopback.searchParams.get('code');
  }
  const code = await handoff('signin');
  assert.equal(store.user('github@gmail.com'),undefined);
  assert.equal((await device('/api/social/native/redeem',{code,verifier:auth.token()})).status,400);
  const result = await device('/api/social/native/redeem',{code,verifier});
  assert.equal(result.user.email,'github@gmail.com'); assert.ok(result.token);
  assert.equal((await device('/api/social/native/redeem',{code,verifier})).status,400);
  const reauth = await handoff('reauth',result.token);
  assert.equal((await device('/api/social/native/redeem',{code:reauth,verifier})).status,409);
  const again = await handoff('reauth',result.token);
  assert.equal((await device('/api/social/native/redeem',{code:again,verifier},{Authorization:'Bearer ' + result.token})).status,200);
});
test('desktop listens only for its own callback and releases its port on cancellation', async () => {
  let bound, proof;
  const signal = new AbortController();
  const result = await browserLogin({ origin:'https://example.test', signal: signal.signal,
    start: async values => { bound = values; return { ticket:auth.token() }; },
    open: async url => {
      assert.match(url,/^https:\/\/example\.test\/api\/social\/native\/begin\//);
      const target = new URL('http://127.0.0.1:' + bound.port + '/wraiter-callback');
      assert.equal((await fetch(target)).status,404);
      proof = auth.token(); target.search = new URLSearchParams({ state:bound.state,code:proof });
      assert.equal((await fetch(target)).status,200);
    } });
  assert.equal(result.code,proof); assert.equal(challenge(result.verifier),bound.challenge);
  await assert.rejects(browserLogin({ origin:'https://example.test', signal:signal.signal,
    start:async values => { bound = values; return { ticket:auth.token() }; }, open:async () => signal.abort() }),/cancelled/);
  await assert.rejects(fetch('http://127.0.0.1:' + bound.port));
});
