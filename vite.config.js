import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    allowedHosts: [
      'desktop-35k3nom.tail582305.ts.net',
      '100.70.216.124',
      'localhost',
      '127.0.0.1'
    ],
    proxy: {
      '/api/live-token': {
        target: 'http://127.0.0.1:4174',
        changeOrigin: true,
        headers: { Origin: 'http://127.0.0.1:5173' }
      },
      '/api/attendant/parse': {
        target: 'http://127.0.0.1:4174',
        changeOrigin: true,
        headers: { Origin: 'http://127.0.0.1:5173' }
      },
      '/api': {
        target: 'http://127.0.0.1:4180',
        changeOrigin: true,
        headers: { Origin: 'http://127.0.0.1:5173' }
      }
    }
  }
});
