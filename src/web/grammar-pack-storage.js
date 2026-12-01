import { grammarPackBytes, grammarPackCache, grammarPackFiles, grammarPackPath } from './grammar-pack-assets.js';

const readyKey = grammarPackPath + 'installed';
const valid = (response, file) => response?.headers.get('X-Wraiter-SHA256') === file.sha256;

export async function inspectPack() {
  if (!globalThis.caches) return { phase: 'unavailable', bytes: 0 };
  if (!await caches.has(grammarPackCache)) return { phase: 'available', bytes: 0 };
  const cache = await caches.open(grammarPackCache);
  const entries = await Promise.all(grammarPackFiles.map(file => cache.match(grammarPackPath + file.name)));
  const bytes = entries.reduce((sum, entry, i) => sum + (valid(entry, grammarPackFiles[i]) ? grammarPackFiles[i].bytes : 0), 0);
  const installed = bytes === grammarPackBytes && Boolean(await cache.match(readyKey));
  return { phase: installed ? 'installed' : bytes ? 'partial' : 'available', bytes };
}

// Each verified response is a resumable unit. Only the final marker enables
// inference, including after a cancelled download or an interrupted browser.
export async function downloadPack(signal, progress) {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const { bytesToHex } = await import('@noble/hashes/utils.js');
  signal.throwIfAborted();
  const cache = await caches.open(grammarPackCache);
  let received = 0;
  for (const file of grammarPackFiles) {
    signal.throwIfAborted();
    const url = grammarPackPath + file.name;
    if (!valid(await cache.match(url), file)) {
      const response = await fetch(url, { signal, mode: 'same-origin', credentials: 'omit', cache: 'no-store' });
      if (!response.ok || !response.body) throw new Error('Could not download ' + file.name + '. Try again.');
      const digest = sha256.create();
      let bytes = 0, integrityError;
      const verify = new TransformStream({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          if (bytes > file.bytes) {
            integrityError = new Error('The grammar download exceeded its expected size.');
            throw integrityError;
          }
          digest.update(chunk);
          progress(received + bytes);
          controller.enqueue(chunk);
        },
        flush() {
          if (bytes !== file.bytes || bytesToHex(digest.digest()) !== file.sha256) {
            integrityError = new Error('The downloaded grammar file failed its integrity check. Try again.');
            throw integrityError;
          }
        }
      });
      const headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(file.bytes), 'X-Wraiter-SHA256': file.sha256 };
      try {
        await cache.put(url, new Response(response.body.pipeThrough(verify, { signal }), { headers }));
      } catch (error) {
        throw integrityError || error;
      }
    }
    received += file.bytes;
    progress(received);
  }
  signal.throwIfAborted();
  await cache.put(readyKey, new Response('installed'));
}

export function withPackLock(action, signal) {
  return navigator.locks?.request
    ? navigator.locks.request(grammarPackCache, { mode: 'exclusive', ...(signal && { signal }) }, action)
    : action();
}
