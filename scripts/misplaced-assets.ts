const ALLOWED_DIRECTORY = 'assets/default-pet/';
const ARCHIVE = /\.(zip|7z|rar)$/i;
const ARTWORK =
  /\.(png|apng|jpe?g|gif|webp|avif|bmp|svg|ico|psd|webm|mp4|mov|mkv|avi)$/i;

/** Returns the repository paths that hold artwork or archives where none belong. */
export function findMisplacedAssets(paths: readonly string[]): string[] {
  return paths.filter(
    (path) =>
      ARCHIVE.test(path) ||
      (ARTWORK.test(path) && !path.startsWith(ALLOWED_DIRECTORY)),
  );
}
