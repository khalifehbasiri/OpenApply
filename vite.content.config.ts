import { defineConfig } from 'vite';

// Page scripts are self-contained IIFEs (content scripts cannot load ES module chunks).
// Default: content.js, injected on demand by the side panel.
// --mode launcher: launcher.js, the floating button registered by the service worker.
export default defineConfig(({ mode }) => {
  const launcher = mode === 'launcher';
  return {
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      target: 'chrome130',
      lib: {
        entry: launcher ? 'src/content/launcher.ts' : 'src/content/index.ts',
        formats: ['iife'],
        name: launcher ? 'OpenApplyLauncher' : 'OpenApplyContent',
        fileName: () => (launcher ? 'launcher.js' : 'content.js'),
      },
    },
  };
});
