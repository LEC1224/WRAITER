const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { exceedsUtf8Limit } = require('../electron/utf8-limit.cjs');

test('document and agent UTF-8 limits match TextEncoder in Node and in a browser without Buffer', () => {
  const browser = { module: { exports: {} } };
  runInNewContext(readFileSync(require.resolve('../electron/utf8-limit.cjs'), 'utf8'), browser);
  const samples = ['', 'plain ASCII', '\u007f\u0080\u07ff\u0800', 'Ångström', '書く', '🚀🚀', 'x\ud800x\udc00', '\ud800\ud800\udc00', 'A🚀書\udfff'.repeat(65)];
  for (const value of samples) {
    const length = new TextEncoder().encode(value).length;
    for (let limit = 0; limit <= length + 2; limit++) {
      assert.equal(exceedsUtf8Limit(value, limit), length > limit);
      assert.equal(browser.module.exports.exceedsUtf8Limit(value, limit), length > limit);
    }
  }
});

test('agent response cap counts the UTF-8 bytes of multibyte tool arguments', () => {
  const { parseReply } = require('../electron/writing-agent-core.cjs');
  const envelope = { message: '', done: false, tools: [{ name: 'search', arguments: { query: '' } }] };
  const overhead = Buffer.byteLength(JSON.stringify(envelope)), budget = 1024 * 1024 - overhead;
  envelope.tools[0].arguments.query = '🚀'.repeat(Math.floor(budget / 4)) + 'a'.repeat(budget % 4);
  assert.deepEqual(parseReply(JSON.stringify(envelope)), envelope);
  envelope.tools[0].arguments.query += 'a';
  assert.throws(() => parseReply(JSON.stringify(envelope)), /invalid action response/);
});
