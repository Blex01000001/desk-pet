import path from 'node:path';

export const APP_SCHEME = 'app';
export const APP_HOST = 'desk-pet';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export interface AppFile {
  path: string;
  contentType: string;
}

/**
 * Maps an app:// URL to a file inside `root`. Returns null for any other host,
 * for a file type the app does not serve, and for a path outside `root`.
 */
export function resolveAppFile(root: string, requestUrl: string): AppFile | null {
  let relativePath: string;
  try {
    const url = new URL(requestUrl);
    if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
    relativePath = decodeURIComponent(url.pathname).slice(1);
  } catch {
    return null;
  }

  const contentType = CONTENT_TYPES[path.extname(relativePath)];
  if (contentType === undefined || relativePath.includes('\0')) return null;

  const resolvedRoot = path.resolve(root);
  const filePath = path.resolve(resolvedRoot, relativePath);
  if (!filePath.startsWith(resolvedRoot + path.sep)) return null;

  return { path: filePath, contentType };
}
