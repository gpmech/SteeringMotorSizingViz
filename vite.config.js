import { defineConfig } from 'vite';

export default defineConfig({
  assetsInclude: ['**/*.wasm'], // Tell Vite to treat .wasm as raw static assets
  build: {
    target: 'esnext'
  },
  optimizeDeps: {
    exclude: ['opencascade.js'] // Prevent Vite from pre-bundling opencascade internals
  }
});