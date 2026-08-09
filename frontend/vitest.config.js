import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// package.json sets "type": "module", so __dirname does not exist here.
// Vite pre-transpiles this file, which hides the mistake at runtime — but it
// is still wrong, and eslint's no-undef catches it.
const srcDir = fileURLToPath(new URL('./src', import.meta.url));

// Vitest runs in jsdom because every suite here touches React components or
// DOM-shaped assertions. The `@` alias must mirror vite.config.js or the
// `@/components/ui/*` imports used throughout the app fail to resolve.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': srcDir } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
  },
});
