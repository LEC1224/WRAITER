const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { NeuralGrammarModel, allowedEdit, insideDialogue, canDeleteFromVerbGroup } = require('../src/neural-grammar-model.js');

async function loadResources(directory, { ort, Tokenizer = require('@huggingface/tokenizers').Tokenizer }) {
  const json = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
  const tokenizer = new Tokenizer(json('tokenizer.json'), {});
  const config = json('labels.json');
  const verbVocabulary = fs.readFileSync(path.join(directory, 'verb-form-vocab.txt'), 'utf8');
  const model = path.join(directory, 'model.onnx');
  let session;
  if (!ort && process.platform === 'darwin' && process.arch === 'x64') {
    // The pinned runtime supplies WebAssembly for Intel Macs.
    const bundled = path.join(directory, '..', 'grammar-wasm');
    const dist = fs.existsSync(bundled) ? bundled : path.dirname(require.resolve('onnxruntime-web'));
    ort = (await import(pathToFileURL(path.join(dist, 'ort.wasm.bundle.min.mjs')).href)).default;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = fs.readFileSync(path.join(dist, 'ort-wasm-simd-threaded.wasm'));
    session = await ort.InferenceSession.create(fs.readFileSync(model), { executionProviders: ['wasm'] });
  } else {
    ort ||= require('onnxruntime-node');
    session = await ort.InferenceSession.create(model, {
      executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1, graphOptimizationLevel: 'all'
    });
  }
  return { ort, tokenizer, config, verbVocabulary, session };
}

class NeuralGrammarEngine extends NeuralGrammarModel {
  constructor(directory, dependencies = {}) {
    super(() => loadResources(directory, dependencies));
  }
}

module.exports = { NeuralGrammarEngine, allowedEdit, insideDialogue, canDeleteFromVerbGroup };
