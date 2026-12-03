import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';

// Manual maintenance only: dry-run is the default and this script is never
// scheduled or invoked by the application. Pass --apply to delete eligible
// orphan files after reviewing the dry-run output.
const apply = process.argv.includes('--apply');
const ageDays = Number(process.env.ORPHAN_UPLOAD_AGE_DAYS || 7);
if (!Number.isFinite(ageDays) || ageDays < 0) {
  throw new Error('ORPHAN_UPLOAD_AGE_DAYS must be a non-negative number');
}
const cutoff = Date.now() - ageDays * 24 * 60 * 60 * 1000;

async function referencedFiles() {
  const [portfolio, briefPhotos, proofs] = await Promise.all([
    prisma.portfolioItem.findMany({ select: { storagePath: true } }),
    prisma.briefPhoto.findMany({ select: { storagePath: true } }),
    prisma.milestoneProof.findMany({ select: { storagePath: true } }),
  ]);
  return new Set(
    [...portfolio, ...briefPhotos, ...proofs]
      .map((row) => row.storagePath)
      .filter(Boolean)
      .map((value) => path.resolve(value))
  );
}

async function filesIn(root) {
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.resolve(root, entry.name));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function main() {
  const referenced = await referencedFiles();
  const roots = [config.uploadDir, config.privateUploadDir];
  let orphaned = 0;
  let eligible = 0;

  for (const root of roots) {
    for (const file of await filesIn(root)) {
      if (referenced.has(file)) continue;
      orphaned += 1;
      const stats = await fs.stat(file);
      if (stats.mtimeMs > cutoff) continue;
      eligible += 1;
      if (apply) {
        await fs.rm(file, { force: true });
        console.log(`deleted ${file}`);
      } else {
        console.log(`[dry-run] would delete ${file}`);
      }
    }
  }

  console.log(
    `${apply ? 'Deleted' : 'Would delete'} ${eligible} orphan file(s) older than ${ageDays} day(s); ${orphaned} total orphan file(s) found.`
  );
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to delete the listed files.');
  }
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
