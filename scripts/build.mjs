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
    entryPoints: ['src/preload/index.ts', 'src/preload/align.ts', 'src/preload/settings.ts'],
    outdir: 'dist/preload',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  build({
    entryPoints: {
      index: 'src/renderer/index.ts',
      align: 'src/renderer/align/index.ts',
      settings: 'src/renderer/settings/index.ts',
    },
    outdir: 'dist/renderer',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome156',
  }),
  cp('src/renderer/index.html', 'dist/renderer/index.html'),
  cp('src/renderer/index.css', 'dist/renderer/index.css'),
  cp('src/renderer/controls.css', 'dist/renderer/controls.css'),
  cp('src/renderer/align/index.html', 'dist/renderer/align.html'),
  cp('src/renderer/align/index.css', 'dist/renderer/align.css'),
  cp('src/renderer/settings/index.html', 'dist/renderer/settings.html'),
  cp('src/renderer/settings/index.css', 'dist/renderer/settings.css'),
  cp('assets/default-pet', 'dist/default-pet', { recursive: true }),
]);

await writeFile(
  'dist/THIRD_PARTY_NOTICES.txt',
  await thirdPartyNotices(bundledPackages(Object.keys(main.metafile.inputs))),
);
