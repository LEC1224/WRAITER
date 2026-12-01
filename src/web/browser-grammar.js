import { grammarPackBytes, grammarPackCache } from './grammar-pack-assets.js';
import { downloadPack, inspectPack, withPackLock } from './grammar-pack-storage.js';

const aborted = () => new DOMException('Grammar check cancelled.', 'AbortError');

export function createBrowserGrammar() {
  const listeners = new Set(), availability = new Set(), pending = new Map();
  const channel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel(grammarPackCache) : null;
  let state = { phase: 'checking', bytes: 0, total: grammarPackBytes, error: '' };
  let installed = false, disposed = false, revision = 0, reading, mutation, controller;
  let worker, sequence = 0, idle;

  function show(patch) {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  }
  function stopWorker(error = aborted()) {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
    for (const job of pending.values()) job.reject(error);
    pending.clear();
  }
  async function refresh(error = '') {
    const observed = revision;
    let result;
    try { result = await inspectPack(); }
    catch { result = { phase: 'unavailable', bytes: 0 }; }
    if (disposed || observed !== revision) return;
    const changed = installed !== (result.phase === 'installed');
    installed = result.phase === 'installed';
    if (changed && !installed) stopWorker();
    show({ ...result, error });
    if (changed) for (const listener of availability) listener();
  }
  function ready() {
    if (state.phase !== 'checking') return Promise.resolve();
    return reading ||= refresh().finally(() => { reading = null; });
  }
  if (channel) channel.onmessage = () => { if (!mutation && !disposed) void refresh(); };

  function change(action, downloading) {
    if (mutation || disposed) return mutation;
    revision++;
    const current = new AbortController();
    controller = current;
    show({ phase: downloading ? 'downloading' : 'removing', error: '' });
    mutation = (async () => {
      let error = '';
      try {
        await withPackLock(action, current.signal);
      } catch (reason) {
        if (!current.signal.aborted) error = reason.name === 'QuotaExceededError'
          ? 'There is not enough browser storage for the English grammar pack.'
          : reason.message || 'The grammar download could not be completed.';
      } finally {
        await refresh(error);
        if (!disposed) channel?.postMessage('changed');
        controller = null;
        mutation = null;
      }
    })();
    return mutation;
  }
  function install() {
    if (installed) return Promise.resolve();
    let last = 0;
    return change(() => downloadPack(controller.signal, bytes => {
      const now = performance.now();
      if (now - last >= 100 || bytes === grammarPackBytes) { last = now; show({ bytes }); }
    }), true);
  }
  function getWorker() {
    if (worker) return worker;
    const target = new Worker(new URL('./neural-grammar-worker.js', import.meta.url), { type: 'module' });
    worker = target;
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      if (!job) return;
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data.results);
    };
    worker.onerror = event => {
      event.preventDefault();
      if (worker === target) stopWorker(new Error('The local English grammar worker could not start.'));
    };
    return worker;
  }
  async function check({ texts, language }, signal) {
    signal?.throwIfAborted();
    if (!Array.isArray(texts) || texts.length > 16 || texts.some(text => typeof text !== 'string' || text.length > 3500) ||
        texts.reduce((length, text) => length + text.length, 0) > 12000) throw new Error('Invalid local grammar passage.');
    if (!/^en(?:-|$)/i.test(language) || !texts.length) return texts.map(() => []);
    await ready();
    signal?.throwIfAborted();
    if (disposed) throw aborted();
    if (!installed) return texts.map(() => []);
    if (pending.size >= 32) throw new Error('The local English grammar worker is busy.');
    clearTimeout(idle);
    const target = getWorker(), id = ++sequence;
    let cancel, timeout;
    return new Promise((resolve, reject) => {
      cancel = () => { if (target === worker) target.postMessage({ cancel: id }); reject(signal.reason || aborted()); };
      timeout = setTimeout(() => stopWorker(new Error('The local English grammar worker timed out.')), 120000);
      pending.set(id, { resolve, reject });
      signal?.addEventListener('abort', cancel, { once: true });
      target.postMessage({ id, texts });
    }).finally(() => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      pending.delete(id);
      if (!pending.size && worker) idle = setTimeout(() => stopWorker(), 90000);
    });
  }
  return {
    check,
    subscribe(listener) { listeners.add(listener); listener(state); void ready(); return () => listeners.delete(listener); },
    onAvailability(listener) { availability.add(listener); return () => availability.delete(listener); },
    install,
    cancel() { controller?.abort(); },
    remove() { return change(() => caches.delete(grammarPackCache), false); },
    dispose() {
      disposed = true;
      controller?.abort(); stopWorker(); channel?.close();
      listeners.clear(); availability.clear();
    }
  };
}
