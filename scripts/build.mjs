import { cp, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });

await Promise.all([
  build({
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist/main/index.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  build({
    entryPoints: ['src/preload/index.ts'],
    outfile: 'dist/preload/index.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  build({
    entryPoints: ['src/renderer/index.ts'],
    outfile: 'dist/renderer/index.js',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome156',
  }),
  cp('src/renderer/index.html', 'dist/renderer/index.html'),
  cp('src/renderer/index.css', 'dist/renderer/index.css'),
  cp('assets/default-pet', 'dist/renderer/default-pet', { recursive: true }),
]);
