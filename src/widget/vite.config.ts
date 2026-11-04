import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

// Three builds share dist/ (emptyOutDir is off; the package build script cleans dist first):
// - default:  widget.esm.js / widget.cjs.js for npm; fabric is split via dynamic import()
// - iife:     widget.js for <script> embeds; IIFE cannot code-split, so fabric is excluded and
//             loaded at runtime from the server as widget-annotate.js (annotate/fabric-loader.ts)
// - annotate: widget-annotate.js, fabric as the BugPinFabric global
export default defineConfig(({ mode }) => {
  const build = {
    outDir: 'dist',
    emptyOutDir: false,
    minify: 'oxc',
    cssCodeSplit: false,
    sourcemap: false,
  } as const;

  if (mode === 'annotate') {
    return {
      build: {
        ...build,
        lib: {
          entry: 'annotate/fabric-global.ts',
          name: 'BugPinFabric',
          fileName: () => 'widget-annotate.js',
          formats: ['iife'],
        },
      },
    };
  }

  const iife = mode === 'iife';
  return {
    plugins: [preact(), tailwindcss()],
    root: '.',
    resolve: {
      alias: {
        '@shared': path.resolve(import.meta.dirname, '../shared'),
      },
    },
    define: {
      __BUGPIN_IIFE__: JSON.stringify(iife),
    },
    build: {
      ...build,
      lib: {
        entry: 'index.ts',
        name: 'BugPin',
        fileName: (format) => {
          if (format === 'iife') return 'widget.js';
          if (format === 'es') return 'widget.esm.js';
          return 'widget.cjs.js';
        },
        formats: iife ? ['iife'] : ['es', 'cjs'],
      },
    },
  };
});
