import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Bind IPv4 loopback explicitly. The default host resolves to ::1 only on
    // this machine, so Chrome requests to 127.0.0.1:5173 were refused.
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
    },
  },
});
