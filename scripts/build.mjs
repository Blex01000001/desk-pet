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
    entryPoints: [
      'src/preload/index.ts',
      'src/preload/flight.ts',
      'src/preload/cover.ts',
      'src/preload/settings.ts',
      'src/preload/green-screen.ts',
      'src/preload/add-action.ts',
    ],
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
      flight: 'src/renderer/flight/index.ts',
      cover: 'src/renderer/cover/index.ts',
      settings: 'src/renderer/settings/index.ts',
      'green-screen': 'src/renderer/green-screen/index.ts',
      'add-action': 'src/renderer/add-action/index.ts',
    },
    outdir: 'dist/renderer',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome156',
  }),
  cp('src/renderer/index.html', 'dist/renderer/index.html'),
  cp('src/renderer/index.css', 'dist/renderer/index.css'),
  cp('src/renderer/flight/index.html', 'dist/renderer/flight.html'),
  cp('src/renderer/flight/index.css', 'dist/renderer/flight.css'),
  cp('src/renderer/cover/index.html', 'dist/renderer/cover.html'),
  cp('src/renderer/cover/index.css', 'dist/renderer/cover.css'),
  cp('src/renderer/align/index.css', 'dist/renderer/align.css'),
  cp('src/renderer/manage/index.css', 'dist/renderer/manage.css'),
  cp('src/renderer/settings/index.html', 'dist/renderer/settings.html'),
  cp('src/renderer/settings/index.css', 'dist/renderer/settings.css'),
  cp('src/renderer/green-screen/index.html', 'dist/renderer/green-screen.html'),
  cp('src/renderer/green-screen/index.css', 'dist/renderer/green-screen.css'),
  cp('src/renderer/add-action/index.html', 'dist/renderer/add-action.html'),
  cp('src/renderer/add-action/index.css', 'dist/renderer/add-action.css'),
  cp('assets/default-pet', 'dist/default-pet', { recursive: true }),
]);

await writeFile(
  'dist/THIRD_PARTY_NOTICES.txt',
  await thirdPartyNotices(bundledPackages(Object.keys(main.metafile.inputs))),
);
