const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const timers = require('node:timers/promises');
const { download } = require('../tools/offline-grammar-download.cjs');

const source = 'https://example.test/grammar.jar';

async function serve(t, respond) {
  const requests = [], delays = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    respond(req, res, requests.length);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.mock.method(https, 'get', (url, options, callback) => http.get(origin + url.pathname + url.search, options, callback));
  t.mock.method(timers, 'setTimeout', async ms => { delays.push(ms); });
  return { requests, delays };
}

test('grammar downloads recover from 429 and 503 and honor both forms of Retry-After', async t => {
  const now = Date.UTC(2026, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const { delays } = await serve(t, (_req, res, attempt) => {
    if (attempt === 1) res.writeHead(429, { 'Retry-After': '7' }).end();
    else if (attempt === 2) res.writeHead(503, { 'Retry-After': new Date(now + 12_000).toUTCString() }).end();
    else res.end('complete');
  });
  assert.deepEqual(await download(source), Buffer.from('complete'));
  assert.equal(delays.length, 2);
  assert.ok(delays[0] >= 7000 && delays[0] < 8000);
  assert.ok(delays[1] >= 12_000 && delays[1] < 13_000);
});

test('an interrupted body restarts at the pinned URL and discards the partial bytes', async t => {
  const { requests } = await serve(t, (req, res, attempt) => {
    if (req.url === '/grammar.jar') res.writeHead(302, { Location: '/asset' }).end();
    else if (attempt === 2) {
      res.writeHead(200, { 'Content-Length': '20' });
      res.write('partial', () => res.destroy());
    } else res.end('replacement');
  });
  assert.deepEqual(await download(source), Buffer.from('replacement'));
  assert.deepEqual(requests, ['/grammar.jar', '/asset', '/grammar.jar', '/asset']);
});

test('a persistent outage backs off and reports the failed dependency at the retry limit', async t => {
  const { requests, delays } = await serve(t, (_req, res) => res.writeHead(503).end());
  await assert.rejects(download(source), /example\.test\/grammar\.jar on attempt 5: HTTP 503/);
  assert.equal(requests.length, 5);
  assert.equal(delays.length, 4);
  for (const [index, minimum] of [2000, 4000, 8000, 16000].entries()) {
    assert.ok(delays[index] >= minimum && delays[index] < minimum + 1000);
  }
});

test('permanent errors, excessive Retry-After and insecure redirects stop immediately', async t => {
  const { requests, delays } = await serve(t, (_req, res, attempt) => {
    if (attempt === 1) res.writeHead(404).end();
    else if (attempt === 2) res.writeHead(429, { 'Retry-After': '3600' }).end();
    else res.writeHead(302, { Location: 'http://example.test/insecure' }).end();
  });
  await assert.rejects(download(source), /attempt 1: HTTP 404/);
  await assert.rejects(download(source), /attempt 1: HTTP 429 \(Retry-After: 3600\)/);
  await assert.rejects(download(source), /Invalid dependency download redirect/);
  assert.equal(requests.length, 3);
  assert.deepEqual(delays, []);
});
