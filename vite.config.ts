import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api/data': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/data/, '/data'),
      },
      '/api/stream': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/api/tiles': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/api/intel': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/api/webcam': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'globe': ['globe.gl', 'three'],
          'ground': ['maplibre-gl'],
        },
      },
    },
  },
  optimizeDeps: {
    include: ['globe.gl', 'three', 'maplibre-gl'],
    esbuildOptions: { target: 'es2022' }, // satellite.js needs it
  },
});
