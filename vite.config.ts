import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const root = import.meta.dirname;

// Extension pages + background worker. The content script is built separately
// (vite.content.config.ts) because content scripts cannot load ES module chunks.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome130',
    rollupOptions: {
      input: {
        dashboard: resolve(root, 'dashboard.html'),
        // Same app as the dashboard in editor layout; the only page websites may load (in the overlay).
        editor: resolve(root, 'editor.html'),
        sidepanel: resolve(root, 'sidepanel.html'),
        background: resolve(root, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
