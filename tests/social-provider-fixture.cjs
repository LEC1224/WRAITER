// Only test callers supply this transport. Production endpoints stay fixed.
const { randomUUID, createHash, createHmac } = require('node:crypto');
const assert = require('node:assert/strict');
const tenant = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ids = ['google', 'microsoft', 'facebook', 'github'];
const env = Object.fromEntries([...ids, 'alias_github'].flatMap(id => [
  ['WRAITER_' + id.toUpperCase() + '_CLIENT_ID', id + '-client'],
  ['WRAITER_' + id.toUpperCase() + '_CLIENT_SECRET', id + '-secret']
]));

async function providerFixture() {
  const { generateKeyPair, exportJWK, SignJWT } = await import('jose');
  const key = await generateKeyPair('RS256'), wrongKey = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(key.publicKey), alg: 'RS256', kid: 'sample', use: 'sig' };
  const codes = new Map(), tokens = new Map();
  function authorize(address, overrides = {}) {
    const url = new URL(address), params = url.searchParams, target = new URL(params.get('redirect_uri'));
    const id = target.pathname.split('/').pop();
    assert.ok(ids.includes(id)); assert.equal(params.get('response_type'), 'code');
    if (id !== 'facebook') assert.equal(params.get('code_challenge_method'), 'S256');
    const code = randomUUID();
    codes.set(code, { id, params, subject: id === 'github' || id === 'facebook' ? '12345' : 'test-subject', email: id + '@gmail.com', ...overrides });
    target.search = new URLSearchParams({ code, state: params.get('state') }); return target.href;
  }
  async function network(resource, init = {}) {
    const url = new URL(resource), body = init.body;
    if (url.pathname.endsWith('/keys') || url.pathname.endsWith('/certs')) {
      return Response.json({ keys: [url.host === 'login.microsoftonline.com' ? { ...jwk, issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0' } : jwk] });
    }
    if (body && typeof body.get === 'function') {
      const code = body.get('code'), f = codes.get(code); codes.delete(code); assert.ok(f);
      assert.equal(body.get('client_id'), f.params.get('client_id'));
      assert.equal(body.get('client_secret'), f.params.get('client_id').replace('-client','-secret'));
      assert.equal(body.get('redirect_uri'), f.params.get('redirect_uri'));
      if (f.id !== 'facebook') assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), f.params.get('code_challenge'));
      if (f.id === 'google' || f.id === 'microsoft') {
        const claims = { sub: f.subject, email: f.email, email_verified: true, tid: tenant, nonce: f.params.get('nonce'),
          iss: f.id === 'google' ? 'https://accounts.google.com' : 'https://login.microsoftonline.com/' + tenant + '/v2.0', aud: body.get('client_id'), ...f.claims };
        const id_token = await new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'sample' }).setIssuedAt().setExpirationTime(f.expiry || '5m').sign(f.badSignature ? wrongKey.privateKey : key.privateKey);
        return Response.json({ id_token });
      }
      const token = randomUUID(); tokens.set(token, f); return Response.json({ access_token: token });
    }
    const token = url.searchParams.get('input_token') || init.headers.Authorization.slice(7), f = tokens.get(token);
    if (!f) throw new Error('Unexpected synthetic provider request.');
    if (url.hostname === 'api.github.com' && url.pathname === '/user') return Response.json({ id: Number(f.subject) });
    if (url.hostname === 'api.github.com' && url.pathname === '/user/emails') return Response.json([{ primary: true, verified: f.verified !== false, email: f.email }]);
    if (url.pathname.endsWith('/debug_token')) {
      assert.equal(init.headers.Authorization, 'Bearer facebook-client|facebook-secret');
      return Response.json({ data: { app_id: 'facebook-client', type: 'USER', is_valid: true, user_id: f.subject, ...f.debug } });
    }
    if (url.pathname.endsWith('/me')) {
      assert.equal(url.searchParams.get('appsecret_proof'), createHmac('sha256','facebook-secret').update(token).digest('hex'));
      return Response.json({ id: f.subject, email: f.email });
    }
    throw new Error('Unexpected synthetic provider route.');
  }
  return { env: { ...env }, authorize, network };
}
module.exports = { providerFixture };
