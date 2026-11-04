import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // Hidden source maps: readable client stack traces in Sentry without
    // serving maps publicly.
    sourcemap: 'hidden',
    rollupOptions: {
      output: {
        // Split the dependency mass out of the app chunk: vendor code changes
        // rarely, so it stays cached across app-code deploys. react-vendor
        // (react, react-dom, router, scheduler) and supabase are separated
        // because they version on different cadences than the rest.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          // Recharts is only imported by two lazy chart components — carve it
          // out of the vendor chunk so the eager initial load drops ~360KB.
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'charts';
          if (id.includes('@supabase')) return 'supabase';
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|@remix-run|scheduler)\//.test(id)) {
            return 'react-vendor';
          }
          return 'vendor';
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        // Defaults to the project's backend port (3000); override with
        // VITE_API_TARGET when the API runs elsewhere (e.g. :3001 locally).
        target: process.env.VITE_API_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
