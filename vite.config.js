import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import compression from 'compression'
import zlib from 'zlib'


const compressAssets = () => ({
  name: 'compress-assets',
  configureServer(server) {
    server.middlewares.use(compression({
      threshold: 1024,
      brotli: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }
    }));
  },
});

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  // The repo .env sets NODE_ENV=development for the local server. Force the
  // production React build for client bundles so React dev code is not shipped.
  if (command === 'build') process.env.NODE_ENV = 'production';
  return {
  define: command === 'build' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : undefined,
  plugins: [react(), tailwindcss(), compressAssets()],
  resolve: {
    alias: {
      // jsPDF's optional HTML-to-canvas path is not used. Point it at the
      // canvas library the app already ships so the old copy stays out.
      html2canvas: 'html2canvas-pro'
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/@clerk/')) return 'vendor-clerk';
          if (normalized.includes('/node_modules/react-toastify/')) return 'vendor-toast';
        },
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:5002',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  };
});
