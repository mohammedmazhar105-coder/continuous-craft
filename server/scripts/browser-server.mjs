import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import bcrypt from 'bcryptjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4000;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const value = server.address().port;
      server.close(() => resolve(value));
    });
  });
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} exited with ${code}`))));
  });
}

const pgPort = await freePort();
const dataDir = path.join(os.tmpdir(), `cc-browser-pg-${process.pid}`);
const uploadDir = path.join(os.tmpdir(), `cc-browser-uploads-${process.pid}`);
const privateUploadDir = path.join(os.tmpdir(), `cc-browser-private-uploads-${process.pid}`);
const databaseName = 'continuous_craft_browser';
const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/${databaseName}?schema=public`;

const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: pgPort,
  user: 'postgres',
  password: 'postgres',
  persistent: false,
  autoRehydrateSymlinks: true,
  onLog: () => {},
  onError: (message) => console.error('[postgres]', message),
});

const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  JWT_SECRET: 'continuous-craft-browser-secret',
  CLIENT_ORIGIN: 'http://127.0.0.1:5173',
  NODE_ENV: 'development',
  UPLOAD_DIR: uploadDir,
  PRIVATE_UPLOAD_DIR: privateUploadDir,
  CSRF_ENABLED: 'true',
};
Object.assign(process.env, env);

let server;
async function shutdown() {
  if (server) await new Promise((resolve) => server.close(resolve));
  await postgres.stop().catch(() => {});
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(uploadDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(privateUploadDir, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}

try {
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.rm(uploadDir, { recursive: true, force: true });
  await fs.rm(privateUploadDir, { recursive: true, force: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.mkdir(privateUploadDir, { recursive: true });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase(databaseName);

  const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  await run(process.execPath, [prismaCli, 'migrate', 'deploy'], env);

  const moduleUrl = (name) => pathToFileURL(path.join(root, 'src', name)).href;
  const { config } = await import(moduleUrl('config.js'));
  if (config.databaseUrl !== databaseUrl) throw new Error(`Refusing browser test against non-isolated DB: ${config.databaseUrl}`);
  const { prisma } = await import(moduleUrl('db.js'));
  const { app } = await import(moduleUrl('app.js'));

  const passwordHash = await bcrypt.hash('BrowserTest123!', 12);
  for (const [email, role, name] of [
    ['browser-admin@test.local', 'admin', 'Browser Admin'],
    ['browser-homeowner@test.local', 'homeowner', 'Browser Homeowner'],
    ['browser-contractor@test.local', 'contractor', 'Browser Contractor'],
  ]) {
    const user = await prisma.user.create({ data: { email, passwordHash, role, status: 'active', name } });
    if (role === 'contractor') {
      await prisma.contractorProfile.create({
        data: {
          userId: user.id,
          businessName: 'Browser Interiors',
          areasServed: ['Test Area'],
          specialities: ['Modular kitchens'],
          yearsWorking: 5,
          teamSize: 6,
          status: 'active',
          approvalStatus: 'approved',
          verificationLevel: 1,
          phone: '9000000000',
          approvedSnapshot: { businessName: 'Browser Interiors', areasServed: ['Test Area'] },
        },
      });
    }
  }

  server = app.listen(port, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  console.log(JSON.stringify({
    ready: true,
    api: `http://127.0.0.1:${port}`,
    database: databaseName,
    credentials: {
      admin: 'browser-admin@test.local',
      homeowner: 'browser-homeowner@test.local',
      contractor: 'browser-contractor@test.local',
      password: 'BrowserTest123!',
    },
  }, null, 2));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await new Promise(() => {});
} catch (error) {
  console.error(error);
  await shutdown();
} finally {
  // Unreachable while the server is intentionally kept alive.
}
