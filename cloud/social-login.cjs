const { randomInt } = require('node:crypto');
const auth = require('./auth.cjs');
const { CloudError } = require('./store.cjs');
const { providers, challenge } = require('./social-providers.cjs');

const lifetime = 10 * 60000;
const isToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const expired = () => new CloudError(400, 'This sign-in has expired or was already used. Start again in WRAITER.');
const collision = () => new CloudError(409, 'This email already has a WRAITER account. Sign in to that account and connect the provider under Sign-in methods.');
function requireRecent(user) {
  if (!(user.authenticated_at > Date.now() - lifetime)) throw new CloudError(403, 'Confirm your sign-in under Sign-in methods and try again.', 'RECENT_AUTH_REQUIRED');
}
function socialLogin({ env, network, store, secure, session, issueSession, body, json, limited, sendMail, passwordWork, storage }) {
  const service = providers(env, network);
  const pending = new Map();
  const cookieName = secure ? '__Host-wraiter-social' : 'wraiter-social';
  const db = store.db;
  const findOwner = db.prepare('SELECT user_id FROM social_identities WHERE provider=? AND issuer=? AND subject=?');
  const methods = db.prepare('SELECT provider FROM social_identities WHERE user_id=? ORDER BY provider');
  const addMethod = db.prepare('INSERT INTO social_identities(provider,issuer,subject,user_id) VALUES(?,?,?,?)');
  const touch = db.prepare("INSERT INTO session_auth VALUES(?,'password',?) ON CONFLICT(hash) DO UPDATE SET confirmed=excluded.confirmed");

  function prune() {
    for (const [k,v] of pending) if (v.until <= Date.now()) pending.delete(k);
  }
  function remember(key, flow, ttl = lifetime) {
    prune();
    if (pending.size >= 4096) throw new CloudError(503, 'Sign-in is busy. Please try again shortly.');
    pending.set(auth.digest(key), { flow, until: Date.now() + ttl });
  }
  function lookup(key, type, site, consume = false) {
    if (!isToken(key)) throw expired();
    const hash = auth.digest(key), entry = pending.get(hash);
    if (!entry || entry.until <= Date.now() || entry.flow.type !== type || entry.flow.origin !== site.origin) throw expired();
    if (consume) pending.delete(hash);
    return entry.flow;
  }
  function browserKey(request) {
    return String(request.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  }
  function redirect(response, location) {
    response.writeHead(303, { Location: location, 'Cache-Control': 'no-store' }); response.end();
  }
  function optionalSession(request) {
    try { return session(request, false); } catch (error) { if (error.code !== 'AUTH_REQUIRED') throw error; return null; }
  }
  function verifyActor(flow, request) {
    const actor = optionalSession(request);
    if ((actor?.hash || null) !== flow.actor) throw new CloudError(409, 'Your WRAITER session changed. Start sign-in again.');
    if (flow.intent === 'link') requireRecent(actor.user);
    return actor;
  }
  function begin(flow, response, site) {
    const key = auth.token();
    Object.assign(flow, { type: 'browser', stage: 'provider', state: auth.token(), verifier: auth.token(), nonce: auth.token() });
    remember(key, flow);
    response.appendHeader('Set-Cookie', cookieName + '=' + key + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=600' + (secure ? '; Secure' : ''));
    return service.authorize(service.config(flow.provider, site, flow.intent), flow);
  }
  function nativeReturn(flow, params) {
    const url = new URL('http://127.0.0.1:' + flow.native.port + '/wraiter-callback');
    url.search = new URLSearchParams({ ...params, state: flow.native.state });
    return url.href;
  }
  const owner = i => findOwner.get(i.provider, i.issuer, i.subject)?.user_id;
  function nextStage(f, canCreate) {
    if (f.intent !== 'signin' || owner(f.identity)) return 'ready';
    if (!canCreate) throw new CloudError(503, 'Account creation is currently unavailable on this site.');
    if (f.identity.verified) { f.email = auth.email(f.identity.email); if (store.user(f.email)) throw collision(); return 'ready'; }
    return 'email';
  }
  function complete(f, request, response, device) {
    const actor = verifyActor(f, request), i = f.identity;
    if (f.intent === 'storage') {
      storage.authorize(actor,f.provider,i,f.storageGrant);
      delete f.storageGrant;
      return {ok:true};
    }
    return store.transaction(() => {
      let id = owner(i);
      if (f.intent === 'signin') {
        if (!id) {
          if (!f.email || !f.emailProven || store.user(f.email)) throw collision();
          const user = store.createUser(f.email, 'social-only');
          store.verify(user.id); addMethod.run(i.provider, i.issuer, i.subject, user.id); id = user.id;
        }
        return issueSession(response, store.userById(id), device, i.provider);
      }
      if (f.intent === 'reauth') {
        if (id !== actor.user.id) throw new CloudError(403, 'Choose the provider account already connected to this WRAITER account.');
        touch.run(actor.hash, Date.now());
      } else {
        if (id && id !== actor.user.id) throw new CloudError(409, 'That provider account is connected to another WRAITER account.');
        if (!id) {
          if (methods.all(actor.user.id).some(m => m.provider === i.provider)) throw new CloudError(409, 'Disconnect the current provider account before connecting another.');
          addMethod.run(i.provider, i.issuer, i.subject, actor.user.id);
        }
      }
      return { ok: true };
    });
  }
  async function handle(request, response, url, site, ip, emailConfigured) {
    const route = url.pathname.slice('/api/social/'.length), post = request.method === 'POST', get = request.method === 'GET';
    if (get && route === 'providers') return json(response, { providers: service.list(site) });
    if (get && route === 'methods') {
      const { user } = session(request);
      return json(response, { providers: service.list(site), linked: methods.all(user.id).map(m => m.provider), fresh: user.authenticated_at > Date.now() - lifetime, passwordless: user.password_hash === 'social-only' });
    }
    if (post && ['password-proof','unlink'].includes(route)) {
      const input = await body(request, 4096), actor = session(request);
      if (route === 'password-proof') {
        limited('social-proof:' + actor.user.id, 6, lifetime);
        if (!await passwordWork(() => auth.checkPassword(input.password, actor.user.password_hash))) throw new CloudError(403, 'The account password is incorrect.');
        if (session(request).user.password_hash !== actor.user.password_hash) throw expired();
        touch.run(actor.hash, Date.now());
      } else {
        requireRecent(actor.user);
        const linked = methods.all(actor.user.id);
        if (!linked.some(m => m.provider === input.provider)) throw new CloudError(400, 'That provider is not connected.');
        if (actor.user.password_hash === 'social-only' && !linked.some(m => m.provider !== input.provider && service.config(m.provider, site))) throw new CloudError(409, 'Connect another provider or set an account password before disconnecting your last sign-in method.');
        store.transaction(() => {
          db.prepare('DELETE FROM social_identities WHERE user_id=? AND provider=?').run(actor.user.id, input.provider);
          db.prepare('DELETE FROM sessions WHERE user_id=? AND hash<>? AND hash IN (SELECT hash FROM session_auth WHERE provider=?)').run(actor.user.id, actor.hash, input.provider);
        });
      }
      return json(response, { ok: true });
    }
    if (post && (route === 'start' || route === 'native/start')) {
      limited('social-start:' + ip, 60, lifetime);
      const input = await body(request, 4096), { provider, intent = 'signin' } = input;
      if (!service.config(provider, site, intent) || !['signin','link','reauth','storage'].includes(intent)) throw new CloudError(400, 'Choose an available sign-in method.');
      const actor = intent === 'signin' ? optionalSession(request) : session(request);
      if (intent === 'link') requireRecent(actor.user);
      const f = { origin: site.origin, provider, intent, actor: actor?.hash || null, next: input.admin === true ? '/?next=admin' : typeof input.document === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(input.document) ? '/?document=' + input.document : '/' };
      if (route === 'start') return json(response, { url: begin(f, response, site) });
      if (!isToken(input.challenge) || !isToken(input.state) || !Number.isInteger(input.port) || input.port < 1024 || input.port > 65535) throw new CloudError(400, 'Invalid desktop sign-in request.');
      f.type = 'ticket'; f.native = { port: input.port, state: input.state, challenge: input.challenge };
      const ticket = auth.token(); remember(ticket, f);
      return json(response, { ticket });
    }
    if (get && route.startsWith('native/begin/')) {
      const f = lookup(route.slice('native/begin/'.length), 'ticket', site, true);
      return redirect(response, begin(f, response, site));
    }
    if (post && route === 'native/redeem') {
      const input = await body(request, 4096), f = lookup(input.code, 'grant', site);
      if (!isToken(input.verifier) || challenge(input.verifier) !== f.native.challenge) throw expired();
      lookup(input.code, 'grant', site, true);
      return json(response, complete(f, request, response, true));
    }
    const key = browserKey(request);
    if (get && route.startsWith('callback/')) {
      let f;
      try { f = lookup(key, 'browser', site); } catch { return redirect(response, '/social/complete?expired'); }
      if (f.stage !== 'provider' || route !== 'callback/' + f.provider || url.searchParams.get('state') !== f.state) return redirect(response, '/social/complete?expired');
      f.stage = 'exchange';
      try {
        const code = url.searchParams.get('code');
        if (url.searchParams.has('error') || !code || code.length > 8192) throw new CloudError(400, 'Provider sign-in was cancelled or declined.');
        f.identity = await service.identify(service.config(f.provider, site, f.intent), f, code);
        lookup(key, 'browser', site);
        if (!f.native) verifyActor(f, request);
        f.stage = nextStage(f, !site.alternate || emailConfigured);
        f.emailProven = !!f.identity.verified;
      } catch (error) {
        f.stage = 'error'; f.message = error instanceof CloudError ? error.message : 'WRAITER could not verify the provider response. Start sign-in again.';
      } finally { delete f.state; delete f.verifier; delete f.nonce; }
      return redirect(response, '/social/complete');
    }
    const f = lookup(key, 'browser', site);
    if (!f.native) verifyActor(f, request);
    if (get && route === 'continue') return json(response, { stage: f.stage, email: f.email || f.identity?.email || '', message: f.message, provider: f.provider, intent: f.intent, desktop: !!f.native,
      ...(f.native && f.stage === 'error' && { cancel: nativeReturn(f, { error: 'declined' }) }) });
    if (post && route === 'email' && ['email','code'].includes(f.stage)) {
      const address = auth.email((await body(request, 2048)).email);
      lookup(key, 'browser', site);
      if (!['email','code'].includes(f.stage)) throw expired();
      if (!emailConfigured) throw new CloudError(503, 'Email confirmation is currently unavailable. Try again later.');
      limited('social-email-ip:' + ip, 12, 3600000); limited('social-email:' + auth.digest(address), 4, 3600000);
      if (Date.now() - (f.sent || 0) < 30000) throw new CloudError(429, 'Wait 30 seconds before requesting another code.');
      const code = String(randomInt(10000000, 100000000));
      Object.assign(f, { stage: 'sending', email: address, otp: auth.digest(key + code), tries: 0, sent: Date.now() });
      try { await sendMail(address, 'social-code', code, site.mail); f.stage = 'code'; }
      catch (error) { f.stage = 'email'; delete f.otp; throw error; }
      return json(response, { stage: 'code', email: address });
    }
    if (post && route === 'finish' && ['code','ready'].includes(f.stage)) {
      const input = await body(request, 2048);
      // Reading the request yielded. Redemption must still belong to this flow.
      lookup(key, 'browser', site);
      if (f.stage === 'code') {
        if (++f.tries > 5) { pending.delete(auth.digest(key)); throw expired(); }
        if (typeof input.code !== 'string' || !/^\d{8}$/.test(input.code) || auth.digest(key + input.code) !== f.otp) throw new CloudError(400, 'The confirmation code is incorrect.');
        f.emailProven = true;
      } else if (f.stage !== 'ready') throw expired();
      pending.delete(auth.digest(key)); delete f.otp;
      if (f.native) {
        const code = auth.token(); f.type = 'grant'; remember(code, f, 60000);
        return json(response, { desktop: true, next: nativeReturn(f, { code }) });
      }
      complete(f, request, response, false);
      return json(response, { intent: f.intent, next: f.next });
    }
    throw new CloudError(400, 'This sign-in cannot continue. Start again in WRAITER.');
  }
  const timer = setInterval(prune, 60000); timer.unref();
  handle.service = service;
  handle.close = () => { clearInterval(timer); pending.clear(); };
  return handle;
}
module.exports = { socialLogin, requireRecent };
