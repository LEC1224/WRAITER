import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import metadata from './package.json' with { type: 'json' };
import { resolve } from 'node:path';
import { copyFileSync, mkdirSync, cpSync, readFileSync } from 'node:fs';
import webGrammarPack from './tools/web-grammar-pack.mjs';
import privacyPolicy from './tools/privacy-policy.mjs';
function webEntry() {
  let config;
  return {
    name: 'web-entry',
    configResolved(resolved) { config = resolved; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url, 'http://localhost');
        if (/^\/(?:verify\/?|reset\/?)?$/.test(url.pathname)) request.url = '/web.html' + url.search;
        if (url.pathname === '/third-party-notices.txt' && ['GET', 'HEAD'].includes(request.method)) {
          response.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return response.end(request.method === 'HEAD' ? undefined : readFileSync('THIRD-PARTY-NOTICES.md'));
        }
        if (url.pathname === '/privacy.html') request.url = '/src/web/privacy.html' + url.search;
        next();
      });
    },
    closeBundle() {
      if (config.command !== 'build') return;
      const outputDir = config.build.outDir;
      copyFileSync(resolve(outputDir, 'web.html'), resolve(outputDir, 'index.html'));
      copyFileSync('THIRD-PARTY-NOTICES.md', resolve(outputDir, 'third-party-notices.txt'));
      copyFileSync('src/web/privacy.html', resolve(outputDir, 'privacy.html'));
      mkdirSync(resolve(outputDir, 'assets'), { recursive: true });
      copyFileSync('assets/icon.png', resolve(outputDir, 'assets/icon.png'));
      cpSync('assets/thesaurus', resolve(outputDir, 'assets/thesaurus'), { recursive: true });
    }
  };
}

export default defineConfig({
  cacheDir: 'node_modules/.vite-web',
  resolve: { alias: [{ find: /^\.\/offline-grammar-client\.js$/, replacement: resolve('src/web/offline-grammar-client.js') }] },
  define: { 'import.meta.env.VITE_WRAITER_VERSION': JSON.stringify(metadata.version) },
  plugins: [react(), privacyPolicy(), webEntry(), webGrammarPack()],
  optimizeDeps: {
    entries: ['web.html'],
    include: ['story-passages', 'document-core', 'rephrase-options', 'proofreading', 'inline-grammar', 'writing-agent-core'].map(name => 'wraiter/electron/' + name + '.cjs')
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    watch: { ignored: ['release', 'test-output', 'tmp', 'dist', 'dist-web', 'build/offline-grammar', 'build/neural-grammar']
      .map(directory => normalizePath(resolve(directory)) + '/**') },
    proxy: { '/api': 'http://127.0.0.1:3020', '/admin': 'http://127.0.0.1:3020' }
  },
  build: {
    commonjsOptions: { include: [/node_modules/, /electron/], transformMixedEsModules: true },
    outDir: 'dist-web',
    emptyOutDir: true,
    sourcemap: 'hidden',
    chunkSizeWarningLimit: 1800,
    rollupOptions: { input: resolve('web.html') }
  }
});
