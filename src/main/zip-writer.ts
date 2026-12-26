import type { FileHandle } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

const VERSION = 20;
const UTF8_NAMES = 0x800;

/**
 * Writes a zip one file at a time. Nothing is compressed, because videos hardly
 * get smaller. Zips of 4 GB or 65,536 files need a newer format than this one.
 */
export class ZipWriter {
  readonly #file: FileHandle;
  readonly #time: number;
  readonly #directory: Buffer[] = [];
  #count = 0;
  #offset = 0;

  /** `date` is recorded as the time of every file in the zip. */
  constructor(file: FileHandle, date: Date) {
    this.#file = file;
    this.#time = dosTime(date);
  }

  /** `name` separates folders with "/". */
  async add(name: string, content: Buffer): Promise<void> {
    const encodedName = Buffer.from(name);

    // The fields that the local and the central header share. The method, 0,
    // stands for content that is not compressed.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(VERSION, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt32LE(this.#time, 6);
    shared.writeUInt32LE(crc32(content), 10);
    shared.writeUInt32LE(content.length, 14);
    shared.writeUInt32LE(content.length, 18);
    shared.writeUInt16LE(encodedName.length, 22);

    const central = Buffer.alloc(46);
    central.write('PK\x01\x02', 'latin1');
    central.writeUInt16LE(VERSION, 4);
    shared.copy(central, 6);
    central.writeUInt32LE(this.#offset, 42);
    this.#directory.push(central, encodedName);
    this.#count++;

    await this.#write(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, encodedName]));
    await this.#write(content);
  }

  /** Completes the zip. The file stays open. */
  async finish(): Promise<void> {
    const directory = Buffer.concat(this.#directory);
    const end = Buffer.alloc(22);
    end.write('PK\x05\x06', 'latin1');
    end.writeUInt16LE(this.#count, 8);
    end.writeUInt16LE(this.#count, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(this.#offset, 16);
    await this.#write(Buffer.concat([directory, end]));
  }

  async #write(content: Buffer): Promise<void> {
    // Goes on at the current position of the file, and writes everything.
    await this.#file.writeFile(content);
    this.#offset += content.length;
  }
}

/** The time in the low half and the date in the high half, as zips record them. */
function dosTime(date: Date): number {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return ((day << 16) | time) >>> 0;
}
