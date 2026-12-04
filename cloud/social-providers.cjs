const { createHash, createHmac } = require('node:crypto');
const { CloudError } = require('./store.cjs');

const graph = 'https://graph.facebook.com/v25.0';
const names = { google: 'Google', facebook: 'Facebook', github: 'GitHub' };
const endpoints = {
  google: ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token', 'openid email'],
  facebook: ['https://www.facebook.com/v25.0/dialog/oauth', graph + '/oauth/access_token', 'public_profile'],
  github: ['https://github.com/login/oauth/authorize', 'https://github.com/login/oauth/access_token', 'user:email']
};
const challenge = value => createHash('sha256').update(value).digest('base64url');
function denied() { return new CloudError(403, 'WRAITER could not verify this provider sign-in. Please start again.'); }

function providers(env, network = fetch) {
  let googleKeys;
  function config(id, site) {
    if (typeof id !== 'string' || !Object.hasOwn(names, id)) return null;
    const alternateApp = site.alternate && id === 'github' && (env.WRAITER_ALIAS_GITHUB_CLIENT_ID || env.WRAITER_ALIAS_GITHUB_CLIENT_SECRET);
    const prefix = 'WRAITER_' + (alternateApp ? 'ALIAS_' : '') + id.toUpperCase();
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
    if (c.id === 'google') {
      url.searchParams.set('nonce', flow.nonce);
      url.searchParams.set('prompt', 'select_account');
    }
    return url.href;
  }
  async function get(url, init, optional = false) {
    const response = await network(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (optional && response.status === 403) return [];
    if (!response.ok) throw denied();
    return response.json();
  }
  async function googleIdentity(c, flow, token) {
    const jose = await import('jose');
    const issuer = 'https://accounts.google.com';
    googleKeys ??= jose.createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { [jose.customFetch]: network });
    const { payload: p } = await jose.jwtVerify(token, googleKeys, { issuer: [issuer, 'accounts.google.com'], audience: c.client,
      algorithms: ['RS256'], requiredClaims: ['sub', 'iat', 'exp', 'nonce'], maxTokenAge: '10m', clockTolerance: 30 });
    if (p.nonce !== flow.nonce || typeof p.sub !== 'string' || !p.sub || p.sub.length > 255 ||
        (p.azp !== undefined || Array.isArray(p.aud) && p.aud.length > 1) && p.azp !== c.client) throw denied();
    const email = typeof p.email === 'string' ? p.email : '';
    return { provider: c.id, issuer, subject: p.sub, email, verified: p.email_verified === true && (/@gmail\.com$/i.test(email) || Boolean(p.hd)) };
  }
  async function identify(c, flow, code) {
    const body = new URLSearchParams({ client_id: c.client, client_secret: c.secret, redirect_uri: c.redirect, grant_type: 'authorization_code', code });
    if (c.id !== 'facebook') body.set('code_verifier', flow.verifier);
    const token = await get(endpoints[c.id][1], { method: 'POST', headers: { Accept: 'application/json' }, body });
    if (c.id === 'google') return googleIdentity(c, flow, token.id_token);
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
    profileUrl.search = new URLSearchParams({ fields: 'id', appsecret_proof: createHmac('sha256', c.secret).update(token.access_token).digest('hex') });
    const profile = await get(profileUrl, { headers });
    if (profile.id !== data.user_id) throw denied();
    return { provider: c.id, issuer: 'facebook:' + c.client, subject: profile.id, email: '', verified: false };
  }
  return { config, authorize, identify, list: site => Object.entries(names).filter(([id]) => config(id, site)).map(([id, name]) => ({ id, name })) };
}
module.exports = { providers, challenge };
