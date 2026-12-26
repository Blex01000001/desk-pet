import { execFileSync } from 'node:child_process';
import { findMisplacedAssets } from './misplaced-assets.ts';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const misplaced = findMisplacedAssets(tracked);

if (misplaced.length > 0) {
  console.error('Artwork and archives may only be tracked in assets/default-pet/:');
  for (const path of misplaced) console.error(`  ${path}`);
  process.exitCode = 1;
}
