import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import privacyPolicy from './tools/privacy-policy.mjs';
export default defineConfig({
  base: './',
  plugins: [react(), privacyPolicy()],
  optimizeDeps: { entries: ['index.html', 'tests/*.html'] },
  server: { watch: { ignored: ['**/test-output/**', '**/release/**'] } },
  build: { outDir: 'dist', sourcemap: 'hidden', chunkSizeWarningLimit: 1800 }
});
