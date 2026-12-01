import { Tokenizer } from '@huggingface/tokenizers';
import ort from 'onnxruntime-web/wasm';
import { NeuralGrammarModel } from '../neural-grammar-model.js';
import { grammarPackCache, grammarPackPath, grammarPackFiles } from './grammar-pack-assets.js';

const engine = new NeuralGrammarModel(async () => {
  const cache = await caches.open(grammarPackCache);
  async function asset(name) {
    const file = await cache.match(grammarPackPath + name);
    if (!file) throw new Error('The English grammar download is incomplete. Download it again in Settings.');
    return file;
  }
  const tokenizer = new Tokenizer(await (await asset('tokenizer.json')).json(), {});
  const config = await (await asset('labels.json')).json();
  const verbVocabulary = await (await asset('verb-form-vocab.txt')).text();
  const wasm = grammarPackFiles.find(file => file.name.endsWith('.wasm'));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await (await asset(wasm.name)).arrayBuffer();
  const model = await (await asset('model.onnx')).arrayBuffer();
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
  return { ort, tokenizer, config, verbVocabulary, session };
});

const jobs = new Map();
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.cancel) {
    const job = jobs.get(data.cancel);
    if (job) job.cancelled = true;
    return;
  }
  const { id, texts } = data;
  const job = { cancelled: false };
  jobs.set(id, job);
  queue = queue.then(async () => {
    try {
      const results = [];
      for (const text of texts) {
        if (job.cancelled) return;
        results.push(await engine.check(text, () => job.cancelled));
      }
      if (!job.cancelled) self.postMessage({ id, results });
    } catch (error) {
      if (!job.cancelled) self.postMessage({ id, error: error.message || 'The English grammar check failed.' });
    } finally { jobs.delete(id); }
  });
};
