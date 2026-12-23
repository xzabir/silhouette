import { defineConfig } from 'vitest/config';

// One config, two builds:
//   vite build --mode lib   the library (src/index.ts -> dist/index.js)
//   vite build              the studio page (index.html -> dist-demo/)
// `npm run dev` serves the studio; `npm test` runs Vitest against the
// same module resolution the library ships with. The studio builds
// with a relative base so it works from the GitHub Pages project
// subpath.
export default defineConfig(({ mode }) => ({
  base: './',
  build:
    mode === 'lib'
      ? {
          outDir: 'dist',
          emptyOutDir: true,
          sourcemap: true,
          lib: {
            entry: 'src/index.ts',
            formats: ['es' as const],
            fileName: () => 'index.js',
          },
        }
      : {
          outDir: 'dist-demo',
          emptyOutDir: true,
        },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
  },
}));
