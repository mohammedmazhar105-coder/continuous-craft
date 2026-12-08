import path from 'node:path';
import { config } from '../config.js';

// Resolve a stored private path and refuse anything outside the configured
// private upload root. Both relative and absolute stored paths are supported.
export function resolvePrivateFilePath(storagePath, root = config.privateUploadDir) {
  if (typeof storagePath !== 'string' || storagePath.trim() === '') return null;
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, storagePath);
  if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path.sep}`)) {
    return null;
  }
  return target;
}

export function sendPrivateFile(res, next, record, notFound) {
  const target = resolvePrivateFilePath(record.storagePath);
  if (!target) return notFound();
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Type', record.mimeType || 'application/octet-stream');
  return res.sendFile(target, (error) => {
    if (error && !res.headersSent) next(error);
  });
}
