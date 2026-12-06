import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testsDir, '..');
const coverage = process.argv.includes('--coverage');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} ${args.join(' ')} exited with ${code}`));
    });
  });
}

const port = await freePort();
const dataDir = path.join(os.tmpdir(), `cc-test-pg-${process.pid}`);
const uploadDir = path.join(os.tmpdir(), `cc-test-uploads-${process.pid}`);
const privateUploadDir = path.join(os.tmpdir(), `cc-test-private-uploads-${process.pid}`);
const databaseName = 'continuous_craft_test';
const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/${databaseName}?schema=public`;

const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  port,
  user: 'postgres',
  password: 'postgres',
  persistent: false,
  autoRehydrateSymlinks: true,
  onLog: () => {},
  onError: (message) => console.error('[postgres]', message),
});

let failed = false;

try {
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.rm(uploadDir, { recursive: true, force: true });
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.rm(privateUploadDir, { recursive: true, force: true });
  await fs.mkdir(privateUploadDir, { recursive: true });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase(databaseName);

  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'cc-test-jwt-2026-f4d9a1c7e3b8d2605fa6c0b9e1d7a4f2c8e6b3a9',
    RATE_LIMIT_HMAC_SECRET: 'cc-test-ratelimit-2026-b7e2f9a4d1c80635e9f4a2b7d0c6e831a5f9b4d2',
    TRUST_PROXY: '1',
    CLIENT_ORIGIN: 'http://localhost:5173',
    NODE_ENV: 'test',
    UPLOAD_DIR: uploadDir,
    PRIVATE_UPLOAD_DIR: privateUploadDir,
    CSRF_ENABLED: 'false',
  };
  const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  await run(process.execPath, [prismaCli, 'migrate', 'deploy'], env);
  await run(process.execPath, [prismaCli, 'generate'], env);

  const only = process.env.CC_TEST_FILE || '';
  const testFiles = (await fs.readdir(testsDir))
    .filter((name) => name.endsWith('.test.js'))
    .filter((name) => !only || name.includes(only))
    .map((name) => path.join(testsDir, name));

  const testArgs = [
    ...(coverage ? ['--experimental-test-coverage'] : []),
    '--test',
    '--test-concurrency=1',
    ...testFiles,
  ];
  await run(process.execPath, testArgs, env);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await postgres.stop().catch(() => {});
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(uploadDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(privateUploadDir, { recursive: true, force: true }).catch(() => {});
}

// embedded-postgres leaves a child handle open on Windows.
process.exit(failed ? 1 : 0);
