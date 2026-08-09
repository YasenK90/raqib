import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Vitest runs in jsdom because every suite here touches React components or
// DOM-shaped assertions. The `@` alias must mirror vite.config.js or the
// `@/components/ui/*` imports used throughout the app fail to resolve.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
  },
});
