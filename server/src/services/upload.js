import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { config } from '../config.js';

const ALLOWED_FORMATS = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const ALLOWED_TYPES = new Set(ALLOWED_FORMATS.keys());
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_WIDTH = 1600;
const MAX_DIMENSION = 8000;
const MAX_PIXELS = 20_000_000;
const WEBP_QUALITY = 82;

export class UploadError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UploadError';
    this.status = 400;
  }
}

export async function ensureUploadDirs() {
  await fs.mkdir(config.uploadDir, { recursive: true });
  await fs.mkdir(config.privateUploadDir, { recursive: true });
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_INPUT_BYTES, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_TYPES.has(file.mimetype)) {
      return callback(new UploadError('Only JPG, PNG and WebP images are allowed'));
    }
    return callback(null, true);
  },
}).single('photo');

export async function removeUpload(storagePath) {
  if (!storagePath) return;
  const target = path.resolve(storagePath);
  const roots = [path.resolve(config.uploadDir), path.resolve(config.privateUploadDir)];
  const allowed = roots.some(
    (root) => target === root || target.startsWith(`${root}${path.sep}`)
  );
  if (!allowed) return;
  await fs.rm(target, { force: true });
}

// Saves an upload and removes the file again if the follow-up database write
// throws. This prevents failed transactions from leaving orphaned files.
export async function saveUploadAndCommit(file, options, commit) {
  const saved = await saveUpload(file, options);
  try {
    return await commit(saved);
  } catch (error) {
    await removeUpload(saved.storagePath).catch(() => {});
    throw error;
  }
}

export async function saveUpload(file, { isPrivate = false } = {}) {
  if (!file?.buffer) throw new UploadError('No photo file received');
  if (!ALLOWED_TYPES.has(file.mimetype)) throw new UploadError('Unsupported image type');
  if (file.size > MAX_INPUT_BYTES) throw new UploadError('Image must be 5 MB or smaller');

  let pipeline;
  try {
    pipeline = sharp(file.buffer, { failOn: 'error' }).rotate();
    const metadata = await pipeline.metadata();
    if (!metadata.width || !metadata.height) throw new UploadError('Image could not be read');
    if (metadata.format !== ALLOWED_FORMATS.get(file.mimetype)) {
      throw new UploadError('Image content does not match the declared type');
    }
    if (metadata.width > MAX_DIMENSION || metadata.height > MAX_DIMENSION) {
      throw new UploadError('Image dimensions exceed the allowed limit');
    }
    if (metadata.width * metadata.height > MAX_PIXELS) {
      throw new UploadError('Image pixel count exceeds the allowed limit');
    }

    const resized = await pipeline
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();

    const filename = `${crypto.randomUUID()}.webp`;
    const targetDir = isPrivate ? config.privateUploadDir : config.uploadDir;
    const storagePath = path.join(targetDir, filename);
    await fs.writeFile(storagePath, resized);

    return {
      storagePath,
      url: isPrivate ? null : `/uploads/${filename}`,
      mimeType: 'image/webp',
      size: resized.length,
      width: metadata.width > MAX_WIDTH ? MAX_WIDTH : metadata.width,
      height: metadata.height,
    };
  } catch (error) {
    if (error instanceof UploadError) throw error;
    throw new UploadError('Image could not be processed');
  }
}
