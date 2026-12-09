import { defineConfig } from 'vite';

// Content script: one self-contained IIFE, injected on demand with chrome.scripting.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome130',
    lib: {
      entry: 'src/content/index.ts',
      formats: ['iife'],
      name: 'OpenApplyContent',
      fileName: () => 'content.js',
    },
  },
});
