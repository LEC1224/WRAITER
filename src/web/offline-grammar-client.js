import workerURL from '../offline-grammar-worker.js?worker&url';
import { checkOffline as checkWithWorker } from '../offline-grammar-client.js';
export * from '../offline-grammar-client.js';

let scriptReady;

export async function checkOffline(texts, language, version, signal) {
  signal?.throwIfAborted();
  // A module Worker can report a failed script fetch as a page exception in
  // WebKit. Finish the same-origin, immutable download before starting it.
  // Cached scripts still work when the connection drops between edits.
  scriptReady ??= fetch(workerURL, { cache: 'force-cache' }).then(async response => {
    if (!response.ok) throw new Error('The local grammar checker could not be loaded.');
    await response.blob();
  }).catch(error => { scriptReady = undefined; throw error; });
  await scriptReady;
  signal?.throwIfAborted();
  return checkWithWorker(texts, language, version, signal);
}
