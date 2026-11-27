import { config } from './config.js';
import { connectDatabase } from './db.js';
import { app } from './app.js';
import { ensureUploadDirs } from './services/upload.js';
import { bootstrapAdmin } from './services/bootstrapAdmin.js';

async function main() {
  await ensureUploadDirs();
  await connectDatabase();
  await bootstrapAdmin();

  app.listen(config.port, () => {
    console.log(`Continuous Craft API listening on http://localhost:${config.port}`);
  });
}

main().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
