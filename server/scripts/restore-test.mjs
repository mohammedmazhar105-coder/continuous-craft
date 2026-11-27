import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..');
const dumpPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : 'C:/Users/fa479/AppData/Local/Temp/opencode/cc-phase8-backup-20261126-221634/db/continuous_craft-20261126-221634.custom.dump';
const expectedSha = '80c0f9b5c8df007e5ec697568cd0771780a65e63c1a39303f225f0fc645ce684';
const pgRestore = process.env.PG_RESTORE || 'C:/Program Files/PostgreSQL/18/bin/pg_restore.exe';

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
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} exited with ${code}`))));
  });
}

const port = await freePort();
const dataDir = path.join(os.tmpdir(), `cc-restore-pg-${process.pid}`);
const databaseName = 'continuous_craft_restore_test';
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

const report = {
  createdAt: new Date().toISOString(),
  dumpPath,
  expectedSha,
  scope: 'isolated restoration test only; original database untouched',
  checks: {},
  success: false,
};

try {
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.mkdir(dataDir, { recursive: true });

  const dump = await fs.readFile(dumpPath);
  const actualSha = crypto.createHash('sha256').update(dump).digest('hex');
  report.checks.dumpHash = { expected: expectedSha, actual: actualSha, passed: actualSha === expectedSha };
  report.checks.dumpMagic = { value: dump.subarray(0, 5).toString('ascii'), passed: dump.subarray(0, 5).toString('ascii') === 'PGDMP' };
  if (!report.checks.dumpHash.passed || !report.checks.dumpMagic.passed) {
    throw new Error('Dump integrity verification failed');
  }

  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase(databaseName);

  await run(pgRestore, [
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-privileges',
    '--host=127.0.0.1',
    '--port=' + port,
    '--username=postgres',
    '--dbname=' + databaseName,
    dumpPath,
  ], { ...process.env, PGPASSWORD: 'postgres' });
  report.checks.pgRestore = { passed: true };

  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'continuous-craft-restore-test-secret',
    NODE_ENV: 'test',
    CSRF_ENABLED: 'false',
  };
  Object.assign(process.env, env);
  const moduleUrl = (name) => pathToFileURL(path.join(root, 'src', name)).href;
  const { config } = await import(moduleUrl('config.js'));
  if (config.databaseUrl !== databaseUrl) throw new Error(`Refusing to inspect non-isolated database: ${config.databaseUrl}`);
  const { prisma } = await import(moduleUrl('db.js'));

  const tables = await prisma.$queryRaw`
    SELECT count(*)::int AS count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  `;
  report.checks.tableCount = { count: tables[0].count, passed: tables[0].count >= 28 };

  const counts = {
    users: await prisma.user.count(),
    contractorProfiles: await prisma.contractorProfile.count(),
    briefs: await prisma.brief.count(),
    briefScopes: await prisma.briefScope.count(),
    quotes: await prisma.quote.count(),
    projects: await prisma.project.count(),
    milestones: await prisma.milestone.count(),
    agreements: await prisma.agreement.count(),
    payments: await prisma.payment.count(),
    fees: await prisma.fee.count(),
    auditLogs: await prisma.auditLog.count(),
  };
  const admins = await prisma.user.findMany({
    where: { role: 'admin' },
    select: { id: true, status: true },
  });
  report.checks.data = {
    counts,
    adminCount: admins.length,
    adminStatuses: admins.map((admin) => admin.status),
    passed: counts.users === 1
      && Object.entries(counts).every(([key, value]) => key === 'users' || value === 0)
      && admins.length === 1
      && admins[0].status === 'active',
  };

  const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  await run(process.execPath, [prismaCli, 'migrate', 'status'], env);
  report.checks.migrationStatus = { passed: true };

  const roundTrip = await prisma.$queryRaw`SELECT 1 AS ok`;
  report.checks.queryRoundTrip = { ok: roundTrip[0].ok === 1, passed: roundTrip[0].ok === 1 };

  report.success = Object.values(report.checks).every((check) => check.passed !== false);
} catch (error) {
  report.error = String(error?.stack || error);
} finally {
  try {
    const { prisma } = await import(pathToFileURL(path.join(root, 'src', 'db.js')).href);
    await prisma.$disconnect();
  } catch {}
  await postgres.stop().catch(() => {});
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.success ? 0 : 1);
}
