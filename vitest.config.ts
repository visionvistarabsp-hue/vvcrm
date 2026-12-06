import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
    globals: true,
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  // Next.js compiles JSX with the automatic runtime; mirror that for tests so
  // component render tests do not need `React` in scope.
  esbuild: {
    jsx: 'automatic',
  },
});