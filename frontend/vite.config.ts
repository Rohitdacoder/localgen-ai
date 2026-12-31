import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Browser communicates exclusively through the LocalGen AI gateway (127.0.0.1:3001).
// Never configure a proxy target directly to ComfyUI (127.0.0.1:8188).
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
