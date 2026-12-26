import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const INTRODUCTION = `desk-pet is released under the MIT License. It includes the software below.

Electron, Chromium and Node.js: see LICENSE.electron.txt and
LICENSES.chromium.html next to this file.

The installer and the uninstaller contain NSIS (zlib/libpng license,
https://nsis.sourceforge.io/License) and plug-ins for it. Two of them are under
the GNU LGPL, whose text is in LICENSE.LGPL-2.1.txt next to this file. Both are
used unchanged, and their source code is available from their authors:

- StdUtils, Copyright (C) 2004-2018 LoRd_MuldeR, LGPL 2.1 or later
  https://github.com/lordmulder/stdutils/
- Nsis7z, Copyright (c) 1999-2016 Igor Pavlov, Nik Medved, Marek Mizanin,
  Stuart Welch, under the 7-Zip license (LGPL)
  https://nsis.sourceforge.io/Nsis7z_plug-in
`;

/** Finds the npm packages among the files that went into a bundle. */
export function bundledPackages(inputs: readonly string[]): string[] {
  const names = inputs.flatMap((input) => {
    const [, name] = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input) ?? [];
    return name === undefined ? [] : [name];
  });
  return [...new Set(names)].sort();
}

/** Lists the packages with their full license texts. */
export async function thirdPartyNotices(packages: readonly string[]): Promise<string> {
  const sections = await Promise.all(packages.map(describe));
  return [INTRODUCTION, ...sections].join(`\n${'='.repeat(78)}\n\n`);
}

async function describe(name: string): Promise<string> {
  const directory = path.join('node_modules', name);
  const { version, license } = JSON.parse(
    await readFile(path.join(directory, 'package.json'), 'utf8'),
  );
  const licenseFile = (await readdir(directory)).find((file) => /^licen[cs]e/i.test(file));
  if (licenseFile === undefined) throw new Error(`${name} has no license file.`);
  const text = await readFile(path.join(directory, licenseFile), 'utf8');
  return `${name} ${version} (${license})\n\n${text.trim()}\n`;
}
