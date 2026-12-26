/** A refused character pack or video, with a reason in words the user can understand. */
export class ImportError extends Error {
  override name = 'ImportError';
}
