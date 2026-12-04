const { createHash, createHmac } = require('node:crypto');
const { CloudError } = require('./store.cjs');

const graph = 'https://graph.facebook.com/v25.0';
const microsoft = 'https://login.microsoftonline.com';
const names = { google: 'Google', microsoft: 'Microsoft', facebook: 'Facebook', github: 'GitHub' };
const endpoints = {
  google: ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token', 'openid email'],
  microsoft: [microsoft + '/common/oauth2/v2.0/authorize', microsoft + '/common/oauth2/v2.0/token', 'openid profile email'],
  facebook: ['https://www.facebook.com/v25.0/dialog/oauth', graph + '/oauth/access_token', 'email'],
  github: ['https://github.com/login/oauth/authorize', 'https://github.com/login/oauth/access_token', 'user:email']
};
const challenge = value => createHash('sha256').update(value).digest('base64url');
function denied() { return new CloudError(403, 'WRAITER could not verify this provider sign-in. Please start again.'); }

function providers(env, network = fetch) {
  const keys = new Map();
  function config(id, site) {
    if (typeof id !== 'string' || !Object.hasOwn(names, id)) return null;
    const prefix = 'WRAITER_' + (site.alternate && id === 'github' ? 'ALIAS_' : '') + id.toUpperCase();
    const client = env[prefix + '_CLIENT_ID'], secret = env[prefix + '_CLIENT_SECRET'];
    return client && secret ? { id, client, secret, redirect: site.origin + '/api/social/callback/' + id } : null;
  }
  function authorize(c, flow) {
    const url = new URL(endpoints[c.id][0]);
    url.search = new URLSearchParams({ client_id: c.client, redirect_uri: c.redirect, response_type: 'code', scope: endpoints[c.id][2], state: flow.state });
    if (c.id !== 'facebook') {
      url.searchParams.set('code_challenge', challenge(flow.verifier));
      url.searchParams.set('code_challenge_method', 'S256');
    }
    if (c.id === 'google' || c.id === 'microsoft') {
      url.searchParams.set('nonce', flow.nonce);
      url.searchParams.set('prompt', c.id === 'microsoft' && flow.intent === 'reauth' ? 'login' : 'select_account');
    }
    return url.href;
  }
  async function get(url, init, optional = false) {
    const response = await network(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (optional && response.status === 403) return [];
    if (!response.ok) throw denied();
    return response.json();
  }
  async function oidc(c, flow, token) {
    const jose = await import('jose');
    const ms = c.id === 'microsoft';
    const tenant = ms && jose.decodeJwt(token).tid;
    if (ms && (typeof tenant !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant))) throw denied();
    const issuer = ms ? microsoft + '/' + tenant + '/v2.0' : 'https://accounts.google.com';
    const uri = ms ? microsoft + '/common/discovery/v2.0/keys' : 'https://www.googleapis.com/oauth2/v3/certs';
    if (!keys.has(uri)) keys.set(uri, jose.createRemoteJWKSet(new URL(uri), { [jose.customFetch]: network }));
    const remote = keys.get(uri);
    async function resolve(header, jwt) {
      const key = await remote(header, jwt);
      if (ms) {
        const signing = remote.jwks().keys.filter(k => k.kid === header.kid);
        if (!signing.length || signing.some(k => k.issuer?.replace('{tenantid}', tenant) !== issuer)) throw denied();
      }
      return key;
    }
    const { payload: p } = await jose.jwtVerify(token, resolve, { issuer: ms ? issuer : [issuer, 'accounts.google.com'], audience: c.client,
      algorithms: ['RS256'], requiredClaims: ['sub', 'iat', 'exp', 'nonce'], maxTokenAge: '10m', clockTolerance: 30 });
    if (p.nonce !== flow.nonce || typeof p.sub !== 'string' || !p.sub || p.sub.length > 255 ||
        (p.azp !== undefined || Array.isArray(p.aud) && p.aud.length > 1) && p.azp !== c.client) throw denied();
    const email = typeof p.email === 'string' ? p.email : '';
    return { provider: c.id, issuer, subject: p.sub, email, verified: !ms && p.email_verified === true && (/@gmail\.com$/i.test(email) || Boolean(p.hd)) };
  }
  async function identify(c, flow, code) {
    const body = new URLSearchParams({ client_id: c.client, client_secret: c.secret, redirect_uri: c.redirect, grant_type: 'authorization_code', code });
    if (c.id !== 'facebook') body.set('code_verifier', flow.verifier);
    const token = await get(endpoints[c.id][1], { method: 'POST', headers: { Accept: 'application/json' }, body });
    if (c.id === 'google' || c.id === 'microsoft') return oidc(c, flow, token.id_token);
    if (!token.access_token || typeof token.access_token !== 'string') throw denied();
    const headers = { Authorization: 'Bearer ' + token.access_token, Accept: 'application/json', 'User-Agent': 'WRAITER-Cloud' };
    if (c.id === 'github') {
      const profile = await get('https://api.github.com/user', { headers });
      if (!Number.isSafeInteger(profile.id) || profile.id < 1) throw denied();
      const emails = await get('https://api.github.com/user/emails', { headers }, true);
      const primary = emails.find(e => e.primary === true && e.verified === true);
      return { provider: c.id, issuer: 'https://github.com', subject: String(profile.id), email: primary?.email || '', verified: Boolean(primary) };
    }
    const check = new URL(graph + '/debug_token');
    check.searchParams.set('input_token', token.access_token);
    const { data } = await get(check, { headers: { Authorization: 'Bearer ' + c.client + '|' + c.secret } });
    if (data?.app_id !== c.client || data.is_valid !== true || data.type !== 'USER' || !/^\d{1,40}$/.test(data.user_id) || data.expires_at && data.expires_at * 1000 <= Date.now()) throw denied();
    const profileUrl = new URL(graph + '/me');
    profileUrl.search = new URLSearchParams({ fields: 'id,email', appsecret_proof: createHmac('sha256', c.secret).update(token.access_token).digest('hex') });
    const profile = await get(profileUrl, { headers });
    if (profile.id !== data.user_id) throw denied();
    return { provider: c.id, issuer: 'facebook:' + c.client, subject: profile.id, email: profile.email || '', verified: false };
  }
  return { config, authorize, identify, list: site => Object.entries(names).filter(([id]) => config(id, site)).map(([id, name]) => ({ id, name })) };
}
module.exports = { providers, challenge };
