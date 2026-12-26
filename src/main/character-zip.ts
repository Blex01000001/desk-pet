import { stat } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { openPromise, type Entry, type ZipFile } from 'yauzl';
import { parseCharacterConfig } from './character-config.ts';
import { MAX_VIDEO_SIZE, MAX_VIDEOS, startsLikeWebm, VIDEO_EXTENSION } from './character-files.ts';
import { ImportError } from './import-error.ts';
import { isCharacterId, isSafeZipPath } from './names.ts';

const MB = 1024 * 1024;
export const MAX_ZIP_SIZE = 300 * MB;
const MAX_VIDEOS_SIZE = 400 * MB;
const MAX_FILE_SIZE = MAX_VIDEO_SIZE;
const MAX_CONFIG_SIZE = 1 * MB;
const MAX_ALIGNMENT_SIZE = 1 * MB;
const MAX_ENTRIES = 2000;

// Enough of a file to recognize a WebM video.
const SIGNATURE_LENGTH = 4;

const CONFIG_SUFFIX = '-config.json';
/** Ends the name of the file that says how the actions line up. Packs may lack it. */
export const ALIGNMENT_SUFFIX = '-alignment.json';

const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db']);
const STORED = 0;
const DEFLATED = 8;

export interface ZipVideo {
  action: string;
  /** The folder inside the animation folder. Null for a video that is in none. */
  folder: string | null;
}

/** A checked zip. Its files are only read on request, while it is open. */
export interface CharacterZip {
  id: string;
  config: Buffer;
  /** The text of the alignment file. Null when the pack has none. */
  alignment: string | null;
  videos: ZipVideo[];
  readVideo(action: string): Promise<Buffer>;
}

/**
 * Opens a character pack and passes it to `use` once every check that does not
 * need the disk has succeeded. Throws an ImportError when the pack is refused.
 */
export async function withCharacterZip<T>(
  zipPath: string,
  use: (zip: CharacterZip) => Promise<T>,
): Promise<T> {
  if ((await stat(zipPath)).size > MAX_ZIP_SIZE) {
    throw new ImportError('角色包超過 300 MB。');
  }
  const zipFile = await readable(
    openPromise(zipPath, { autoClose: false, strictFileNames: true }),
  );
  try {
    return await use(await checkZip(zipFile));
  } finally {
    zipFile.close();
  }
}

async function checkZip(zipFile: ZipFile): Promise<CharacterZip> {
  const files = await listFiles(zipFile);

  const configs = files.filter((entry) => entry.fileName.endsWith(CONFIG_SUFFIX));
  const [configEntry] = configs;
  if (configEntry === undefined) {
    throw new ImportError('找不到設定檔，角色包裡要有一個「角色 id-config.json」。');
  }
  if (configs.length > 1) throw new ImportError('角色包裡有多個設定檔，一次只能匯入一個角色。');

  const folderEnd = configEntry.fileName.lastIndexOf('/') + 1;
  const folder = configEntry.fileName.slice(0, folderEnd);
  const id = configEntry.fileName.slice(folderEnd, -CONFIG_SUFFIX.length);
  if (!isCharacterId(id)) {
    throw new ImportError(
      '角色 id 不符合規定：只能用英文字母、數字、「_」和「-」，以字母或數字開頭，最長 64 字元。',
    );
  }

  const config = await readEntry(zipFile, configEntry, MAX_CONFIG_SIZE, '設定檔超過 1 MB。');
  try {
    parseCharacterConfig(config.toString('utf8'));
  } catch {
    throw new ImportError('設定檔不是正確的 JSON，無法讀取。');
  }

  const alignmentName = `${folder}${id}${ALIGNMENT_SUFFIX}`;
  const alignmentEntry = files.find((entry) => entry.fileName === alignmentName);
  const alignment =
    alignmentEntry === undefined
      ? null
      : await readEntry(zipFile, alignmentEntry, MAX_ALIGNMENT_SIZE, '對齊資料超過 1 MB。');

  const videos = findVideos(files, `${folder}${id}-animation/`);
  for (const [action, { entry }] of videos) {
    if (!(await entryStartsLikeWebm(zipFile, entry))) {
      throw new ImportError(`「${action}.webm」不是 WebM 影片。`);
    }
  }

  return {
    id,
    config,
    alignment: alignment?.toString('utf8') ?? null,
    videos: [...videos].map(([action, { folder }]) => ({ action, folder })),
    readVideo: (action) =>
      readEntry(zipFile, videos.get(action)!.entry, MAX_FILE_SIZE, '角色包裡有超過 64 MB 的檔案。'),
  };
}

/** Checks every entry and returns the files, without the ones systems add. */
async function listFiles(zipFile: ZipFile): Promise<Entry[]> {
  if (zipFile.entryCount > MAX_ENTRIES) throw new ImportError('角色包裡的檔案超過 2000 個。');

  const files: Entry[] = [];
  const seen = new Set<string>();
  for await (const entry of readableEntries(zipFile)) {
    const { fileName } = entry;
    if (!isSafeZipPath(fileName)) throw new ImportError('角色包裡有不安全的檔案路徑。');
    // Windows does not tell upper and lower case apart.
    const key = fileName.toLowerCase();
    if (seen.has(key)) throw new ImportError('角色包裡有重複的檔案。');
    seen.add(key);

    if (entry.isEncrypted()) throw new ImportError('不支援加密的角色包。');
    if (!isRegularFileOrFolder(entry)) {
      throw new ImportError('角色包裡有捷徑連結或特殊檔案。');
    }
    if (entry.compressionMethod !== STORED && entry.compressionMethod !== DEFLATED) {
      throw new ImportError('角色包使用不支援的壓縮方式，請用一般的 zip 壓縮。');
    }
    if (entry.uncompressedSize > MAX_FILE_SIZE) {
      throw new ImportError('角色包裡有超過 64 MB 的檔案。');
    }

    const segments = fileName.split('/');
    const isSystemFile = segments[0] === '__MACOSX' || SYSTEM_FILES.has(segments.at(-1)!);
    if (!fileName.endsWith('/') && !isSystemFile) files.push(entry);
  }
  return files;
}

/** Finds the videos in `root` and in the folders directly inside it, by action. */
function findVideos(
  files: readonly Entry[],
  root: string,
): Map<string, { entry: Entry; folder: string | null }> {
  const videos = new Map<string, { entry: Entry; folder: string | null }>();
  const names = new Set<string>();
  let totalSize = 0;
  for (const entry of files) {
    if (!entry.fileName.startsWith(root) || !entry.fileName.endsWith(VIDEO_EXTENSION)) continue;
    const segments = entry.fileName.slice(root.length, -VIDEO_EXTENSION.length).split('/');
    const action = segments.pop()!;
    if (action === '' || segments.length > 1) continue;
    // The config file names actions without their folder.
    if (names.has(action.toLowerCase())) {
      throw new ImportError(`有兩個影片都叫「${action}.webm」，放在不同資料夾也不能同名。`);
    }
    names.add(action.toLowerCase());
    videos.set(action, { entry, folder: segments[0] ?? null });
    totalSize += entry.uncompressedSize;
  }
  if (videos.size === 0) {
    throw new ImportError('找不到動畫，「角色 id-animation」資料夾裡至少要有一個 .webm 影片。');
  }
  if (videos.size > MAX_VIDEOS) throw new ImportError('角色包裡的影片超過 300 個。');
  if (totalSize > MAX_VIDEOS_SIZE) throw new ImportError('動畫解壓後合計超過 400 MB。');
  return videos;
}

/** Unix tools record the file type, which gives away links and devices. */
function isRegularFileOrFolder(entry: Entry): boolean {
  const UNIX = 3;
  const MACOS = 19;
  const system = entry.versionMadeBy >>> 8;
  if (system !== UNIX && system !== MACOS) return true;
  const type = (entry.externalFileAttributes >>> 16) & 0o170000;
  return type === 0 || type === 0o100000 || type === 0o040000;
}

async function entryStartsLikeWebm(zipFile: ZipFile, entry: Entry): Promise<boolean> {
  return readable(
    (async () => {
      const stream = await zipFile.openReadStreamPromise(entry);
      let start = Buffer.alloc(0);
      // Leaving the loop early closes the stream.
      for await (const chunk of stream) {
        start = Buffer.concat([start, chunk as Buffer]);
        if (start.length >= SIGNATURE_LENGTH) break;
      }
      return startsLikeWebm(start);
    })(),
  );
}

/**
 * Reads a whole entry. The bytes are counted while they are unpacked, because
 * the size stated in a zip can be false.
 */
async function readEntry(
  zipFile: ZipFile,
  entry: Entry,
  maxSize: number,
  tooLarge: string,
): Promise<Buffer> {
  return readable(
    (async () => {
      const stream = await zipFile.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        size += (chunk as Buffer).length;
        if (size > maxSize) throw new ImportError(tooLarge);
        chunks.push(chunk as Buffer);
      }
      const content = Buffer.concat(chunks, size);
      if (crc32(content) !== entry.crc32) throw new Error(`${entry.fileName} is damaged.`);
      return content;
    })(),
  );
}

async function* readableEntries(zipFile: ZipFile): AsyncGenerator<Entry> {
  const entries = zipFile.eachEntry();
  while (true) {
    const next = await readable(entries.next());
    if (next.done) return;
    yield next.value;
  }
}

/** Turns the technical errors of a damaged or malformed zip into a clear one. */
async function readable<T>(reading: Promise<T>): Promise<T> {
  try {
    return await reading;
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('這個 zip 已損壞或不符合規格，無法讀取。', { cause: error });
  }
}
