const http = require('node:http');
const { randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const token = () => randomBytes(32).toString('base64url');
const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

async function browserLogin({ start, open, signal, origin }) {
  const state = token(), verifier = token();
  let settle, host;
  const received = new Promise(resolve => { settle = resolve; });
  const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 5000 }, (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://127.0.0.1'); } catch { res.writeHead(400); res.end(); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (req.method !== 'GET' || req.headers.host !== host || url.pathname !== '/wraiter-callback' || url.searchParams.get('state') !== state) {
      res.writeHead(404); res.end(); return;
    }
    const code = url.searchParams.get('code');
    const success = valid(code) && !url.searchParams.has('error');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
    res.once('finish', () => settle(success ? code : null));
    res.end('<!doctype html><meta charset="utf-8"><title>WRAITER</title><h1>Return to WRAITER</h1><p>' + (success ? 'Continue in the desktop app. You can close this tab.' : 'Sign-in ended. You can close this tab and try again in the desktop app.') + '</p>');
  });
  const cancel = () => settle(null);
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 600000); timer.unref();
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port; host = '127.0.0.1:' + port;
    signal.throwIfAborted();
    const { ticket } = await start({ state, port, challenge: createHash('sha256').update(verifier).digest('base64url') });
    if (!valid(ticket)) throw new Error('The server could not start a desktop sign-in.');
    signal.throwIfAborted();
    await open(origin + '/api/social/native/begin/' + ticket);
    const code = await received;
    if (!code) throw new Error('Desktop sign-in was cancelled or expired.');
    return { code, verifier };
  } finally {
    clearTimeout(timer); signal.removeEventListener('abort', cancel);
    server.close(); server.closeAllConnections();
  }
}
module.exports = { browserLogin };
