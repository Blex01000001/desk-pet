import { cp, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { bundledPackages, thirdPartyNotices } from './third-party-notices.ts';

await rm('dist', { recursive: true, force: true });

const [main] = await Promise.all([
  build({
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist/main/index.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
    metafile: true,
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
  cp('assets/default-pet', 'dist/default-pet', { recursive: true }),
]);

await writeFile(
  'dist/THIRD_PARTY_NOTICES.txt',
  await thirdPartyNotices(bundledPackages(Object.keys(main.metafile.inputs))),
);
