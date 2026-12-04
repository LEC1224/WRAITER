const https = require('node:https');
const timers = require('node:timers/promises');

const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
const retryableErrors = new Set(['EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ERR_STREAM_PREMATURE_CLOSE']);
const maxAttempts = 5;
const maxRetryDelayMs = 120_000;

function retryAfterMs(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

async function downloadOnce(url, redirects = 0) {
  if (url.protocol !== 'https:' || redirects > 8) throw new Error('Invalid dependency download redirect.');
  const response = await new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'User-Agent': 'WRAITER-local-grammar-build' } }, resolve);
    request.setTimeout(120_000, () => request.destroy(Object.assign(new Error('Download timed out.'), { code: 'ETIMEDOUT' })));
    request.on('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    response.resume();
    if (!response.headers.location) throw new Error('Missing dependency download redirect location.');
    return downloadOnce(new URL(response.headers.location, url), redirects + 1);
  }
  if (response.statusCode !== 200) {
    response.resume();
    throw Object.assign(new Error(`HTTP ${response.statusCode}`), {
      statusCode: response.statusCode, retryAfter: response.headers['retry-after']
    });
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response) {
    length += chunk.length;
    if (length > 180 * 1024 * 1024) throw new Error('Dependency download is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

async function download(source) {
  const url = new URL(source);
  const label = url.host + url.pathname;
  for (let attempt = 1; ; attempt++) {
    try {
      return await downloadOnce(url);
    } catch (error) {
      const retryable = retryableStatuses.has(error.statusCode) || retryableErrors.has(error.code);
      const minimumDelay = retryAfterMs(error.retryAfter);
      if (!retryable || attempt === maxAttempts || minimumDelay > maxRetryDelayMs) {
        const retryAfter = error.retryAfter ? ` (Retry-After: ${error.retryAfter})` : '';
        throw new Error(`Could not download ${label} on attempt ${attempt}: ${error.message}${retryAfter}`, { cause: error });
      }
      const backoff = 2000 * 2 ** (attempt - 1);
      const wait = Math.min(maxRetryDelayMs, Math.max(minimumDelay, backoff) + Math.floor(Math.random() * 1000));
      console.warn(`${label}: ${error.message}. Retrying in ${Math.ceil(wait / 1000)}s (attempt ${attempt + 1}/${maxAttempts}).`);
      await timers.setTimeout(wait);
    }
  }
}

module.exports = { download };
