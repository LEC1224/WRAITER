import metadata from '../neural-grammar-assets.json' with { type: 'json' };

export const grammarPackVersion = metadata.revision.slice(0, 12) + '-ort-' + metadata.wasm.version;
export const grammarPackPath = '/assets/english-grammar/' + grammarPackVersion + '/';
export const grammarPackCache = 'wraiter-english-grammar-' + grammarPackVersion;
export const grammarPackFiles = [
  ...metadata.files.filter(file => file.name !== 'README.md' && file.name !== 'model.onnx'),
  metadata.wasm,
  metadata.files.find(file => file.name === 'model.onnx')
];
export const grammarPackBytes = grammarPackFiles.reduce((sum, file) => sum + file.bytes, 0);
