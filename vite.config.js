import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import privacyPolicy from './tools/privacy-policy.mjs';
export default defineConfig({
  base: './',
  plugins: [react(), privacyPolicy()],
  server: { watch: { ignored: ['**/test-output/**', '**/release/**'] } },
  build: { outDir: 'dist', sourcemap: 'hidden', chunkSizeWarningLimit: 1800 }
});
