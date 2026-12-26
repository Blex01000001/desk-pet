import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipItem {
  name: string;
  data?: Buffer | string;
  /** 0 stores the data and 8, the default, compresses it. */
  method?: number;
  flags?: number;
  /** The Unix file mode, recorded as if a Unix tool had made the zip. */
  mode?: number;
  /** Replaces the true size in the headers. */
  claimedSize?: number;
  claimedCrc?: number;
}

const UTF8_NAMES = 0x800;

/** Writes a zip, including ones that no honest tool would make. */
export function makeZip(items: readonly ZipItem[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const item of items) {
    const { method = 8, flags = 0, mode } = item;
    const data = Buffer.from(item.data ?? '');
    const packed = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(item.name);

    // The fields that the local and the central header share.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(UTF8_NAMES | flags, 2);
    shared.writeUInt16LE(method, 4);
    shared.writeUInt32LE(item.claimedCrc ?? crc32(data), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(item.claimedSize ?? data.length, 18);
    shared.writeUInt16LE(name.length, 22);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(mode === undefined ? 20 : (3 << 8) | 20, 4);
    shared.copy(central, 6);
    central.writeUInt32LE(mode === undefined ? 0 : (mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    const local = Buffer.concat([Buffer.from('PK\x03\x04'), shared, name, packed]);
    locals.push(local);
    offset += local.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
