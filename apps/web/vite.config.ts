import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Same-origin in the browser, so the session cookie and origin check just work.
      '/api': { target: 'http://127.0.0.1:4000' },
    },
  },
});
