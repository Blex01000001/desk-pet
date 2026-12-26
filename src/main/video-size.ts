import { open, type FileHandle } from 'node:fs/promises';
import type { Size } from './geometry.ts';

// The parts of a WebM file on the way to the size of its picture.
const SEGMENT = 0x18538067;
const TRACKS = 0x1654ae6b;
const TRACK = 0xae;
const VIDEO = 0xe0;
const PIXEL_WIDTH = 0xb0;
const PIXEL_HEIGHT = 0xba;
/** Holds the frames. The tracks always come first. */
const CLUSTER = 0x1f43b675;

/** An id takes up to 4 bytes and a length up to 8. */
const MAX_HEADER = 12;
const MAX_TRACKS_LENGTH = 1024 * 1024;

interface Element {
  id: number;
  /** Where the content begins. */
  start: number;
  /** Where the content ends. Infinite when the file does not say. */
  end: number;
}

/** Reads how many pixels a WebM video has. Returns null when that cannot be told. */
export async function readVideoSize(filePath: string): Promise<Size | null> {
  try {
    const file = await open(filePath, 'r');
    try {
      const tracks = await findTracks(file);
      return tracks === null ? null : findSize(tracks);
    } finally {
      await file.close();
    }
  } catch (error) {
    console.warn(`Could not read the size of "${filePath}":`, error);
    return null;
  }
}

async function findTracks(file: FileHandle): Promise<Buffer | null> {
  const header = Buffer.alloc(MAX_HEADER);
  for (let position = 0; ; ) {
    const { bytesRead } = await file.read(header, 0, MAX_HEADER, position);
    const element = readElement(header.subarray(0, bytesRead), 0);
    if (element === null || element.id === CLUSTER) return null;
    const length = element.end - element.start;
    if (element.id === TRACKS) {
      if (length > MAX_TRACKS_LENGTH) return null;
      const content = Buffer.alloc(length);
      const read = await file.read(content, 0, length, position + element.start);
      return content.subarray(0, read.bytesRead);
    }
    // Everything after the first header is inside the segment.
    position += element.id === SEGMENT ? element.start : element.end;
  }
}

function findSize(tracks: Buffer): Size | null {
  for (const track of children(tracks, TRACK)) {
    for (const video of children(track, VIDEO)) {
      const [width] = children(video, PIXEL_WIDTH).map(readNumber);
      const [height] = children(video, PIXEL_HEIGHT).map(readNumber);
      if (width && height) return { width, height };
    }
  }
  return null;
}

/** Returns the content of every element with this id directly inside `parent`. */
function children(parent: Buffer, id: number): Buffer[] {
  const found: Buffer[] = [];
  for (let position = 0; position < parent.length; ) {
    const element = readElement(parent, position);
    if (element === null) break;
    if (element.id === id) found.push(parent.subarray(element.start, element.end));
    position = element.end;
  }
  return found;
}

function readElement(data: Buffer, position: number): Element | null {
  const idLength = numberLength(data[position]);
  const lengthAt = position + idLength;
  const lengthLength = numberLength(data[lengthAt]);
  const start = lengthAt + lengthLength;
  if (idLength > 4 || lengthLength > 8 || start > data.length) return null;

  // The leading bit of a length only tells how many bytes it takes.
  let length = data[lengthAt]! & (0xff >> lengthLength);
  let isUnknown = length === 0xff >> lengthLength;
  for (const byte of data.subarray(lengthAt + 1, start)) {
    length = length * 256 + byte;
    isUnknown &&= byte === 0xff;
  }
  return {
    id: data.readUIntBE(position, idLength),
    start,
    end: isUnknown ? Infinity : start + length,
  };
}

/** The leading zero bits of the first byte tell how many bytes follow it. */
function numberLength(first: number | undefined): number {
  return first === undefined ? Infinity : Math.clz32(first) - 23;
}

function readNumber(content: Buffer): number {
  return content.reduce((value, byte) => value * 256 + byte, 0);
}
