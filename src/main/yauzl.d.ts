// The parts of yauzl that desk-pet uses. The package has no types of its own.
declare module 'yauzl' {
  import type { Readable } from 'node:stream';

  export interface Entry {
    fileName: string;
    compressionMethod: number;
    crc32: number;
    externalFileAttributes: number;
    uncompressedSize: number;
    versionMadeBy: number;
    isEncrypted(): boolean;
  }

  export interface ZipFile {
    entryCount: number;
    close(): void;
    eachEntry(): AsyncIterableIterator<Entry>;
    openReadStreamPromise(entry: Entry): Promise<Readable>;
  }

  export function openPromise(
    path: string,
    options: { autoClose: boolean; strictFileNames: boolean },
  ): Promise<ZipFile>;
}
