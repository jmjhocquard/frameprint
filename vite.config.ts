import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Backs the privacy claim in production: the page may not send data to any other origin. */
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: [
          "default-src 'self'",
          // HarfBuzz, which sets the type, is WebAssembly from this origin. This allows compiling
          // it, and still no script written as text.
          "script-src 'self' 'wasm-unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          'media-src blob:',
          // The sampled pictures, which the page itself writes as data URLs. They send nothing.
          "img-src 'self' data:",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; '),
      },
    },
  ],
};

export default defineConfig({
  // GitHub Pages serves the app from /frameprint/.
  base: '/frameprint/',
  plugins: [react(), contentSecurityPolicy],
  build: {
    license: { fileName: 'licenses.md' },
    rolldownOptions: {
      output: {
        // The libraries change less often than the app, so browsers can keep them for longer. The
        // page names both files: nothing is left to load, and to fail, once it is open. The type
        // libraries come by themselves: HarfBuzz starts as soon as its file is run.
        codeSplitting: {
          groups: [{ name: 'libraries', test: /node_modules(?!.*(?:harfbuzzjs|brotli))/ }],
        },
      },
    },
  },
  server: { port: 4331, strictPort: true },
  preview: { port: 4331, strictPort: true },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
