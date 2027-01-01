import { defineConfig } from 'vite';
import { resolve } from 'path';

const api = `http://127.0.0.1:${process.env.API_PORT || 8000}`; // where dashboard/server.py is listening

export default defineConfig({
  resolve: {
    dedupe: ['three'],
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api/data': {
        target: api,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/data/, '/data'),
      },
      '/api/stream': {
        target: api,
        changeOrigin: true,
      },
      '/api/tiles': {
        target: api,
        changeOrigin: true,
      },
      '/api/intel': {
        target: api,
        changeOrigin: true,
      },
      '/api/webcam': {
        target: api,
        changeOrigin: true,
      },
    },
  },
  preview: { allowedHosts: process.env.ATLAS_HOST ? [process.env.ATLAS_HOST] : [] }, // set by scripts/share.sh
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
    include: ['globe.gl', 'three', 'maplibre-gl', '3d-tiles-renderer', '3d-tiles-renderer/three/plugins'],
    esbuildOptions: { target: 'es2022' }, // satellite.js needs it
  },
});
