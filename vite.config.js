import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'admin',
  plugins: [react()],
  server: { port: 5176, proxy: { '/api': 'http://127.0.0.1:3004' } },
  build: { outDir: '../dist/admin', emptyOutDir: true },
});
