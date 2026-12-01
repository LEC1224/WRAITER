import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { grammarPackPath } from '../src/web/grammar-pack-assets.js';
import metadata from '../src/neural-grammar-assets.json' with { type: 'json' };
import preparation from './prepare-neural-grammar.cjs';
import verification from './verified-dependency.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const modelDir = path.join(root, 'build', 'neural-grammar');

async function resources() {
  await preparation.prepare();
  const wasm = require.resolve('onnxruntime-web/' + metadata.wasm.name);
  if (!await verification.matchesFile(wasm, metadata.wasm.sha256, metadata.wasm.bytes)) {
    throw new Error('The WebAssembly runtime does not match the pinned English grammar pack.');
  }
  const names = [...metadata.files.filter(file => file.name !== 'README.md').map(file => file.name),
    'MODEL-CARD.md', 'Apache-2.0.txt', 'RoBERTa-MIT.txt', 'NEURAL-NOTICE.txt'];
  return new Map([...names.map(name => [name, path.join(modelDir, name)]),
    [metadata.wasm.name, wasm], ['THIRD-PARTY-NOTICES.txt', path.join(root, 'THIRD-PARTY-NOTICES.md')]]);
}

export default function webGrammarPack() {
  let config, preparing;
  const files = () => preparing ||= resources().catch(error => { preparing = null; throw error; });
  return {
    name: 'local-english-grammar-pack',
    configResolved(resolved) { config = resolved; },
    async closeBundle() {
      if (config.command !== 'build') return;
      const target = path.join(config.build.outDir, grammarPackPath.slice(1));
      await fs.mkdir(target, { recursive: true });
      await Promise.all([...(await files())].map(([name, source]) => fs.copyFile(source, path.join(target, name))));
    },
    configureServer(server) {
      server.middlewares.use(grammarPackPath, async (request, response, next) => {
        try {
          const name = new URL(request.url, 'http://localhost').pathname.slice(1);
          const file = (await files()).get(name);
          if (!file || !['GET', 'HEAD'].includes(request.method)) return next();
          response.setHeader('Content-Length', (await fs.stat(file)).size);
          response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
          if (request.method === 'HEAD') return response.end();
          await pipeline(createReadStream(file), response);
        } catch (error) { next(error); }
      });
    }
  };
}
