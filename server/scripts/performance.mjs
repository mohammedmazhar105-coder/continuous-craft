import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import bcrypt from 'bcryptjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..');
const evidencePath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(os.tmpdir(), 'cc-performance-report.json');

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

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[index].toFixed(3));
}

function summarise(samples, durationMs, cpuStart, memStart) {
  const cpuEnd = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  const errors = samples.filter((sample) => sample.status >= 400 || sample.error).length;
  const statusCounts = {};
  for (const sample of samples) {
    const key = sample.error ? `clientError:${sample.error}` : String(sample.status);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
  }
  return {
    requests: samples.length,
    durationMs,
    rps: Number((samples.length / (durationMs / 1000)).toFixed(2)),
    httpErrors: errors,
    errorRatePercent: samples.length ? Number(((errors / samples.length) * 100).toFixed(2)) : 0,
    statusCounts,
    latencyMs: {
      p50: percentile(samples.map((sample) => sample.ms), 50),
      p95: percentile(samples.map((sample) => sample.ms), 95),
      p99: percentile(samples.map((sample) => sample.ms), 99),
    },
    cpuMs: Number(((cpuEnd.user + cpuEnd.system) / 1000).toFixed(3)),
    memoryDeltaBytes: memEnd.rss - memStart.rss,
    heapDeltaBytes: memEnd.heapUsed - memStart.heapUsed,
  };
}

const port = await freePort();
const dataDir = path.join(os.tmpdir(), `cc-perf-pg-${process.pid}`);
const uploadDir = path.join(os.tmpdir(), `cc-perf-uploads-${process.pid}`);
const privateUploadDir = path.join(os.tmpdir(), `cc-perf-private-uploads-${process.pid}`);
const databaseName = 'continuous_craft_perf';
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

let server;
const report = {
  createdAt: new Date().toISOString(),
  scope: 'isolated local embedded PostgreSQL and in-process API server only; no production or shared staging traffic',
  tool: 'Node built-in fetch/performance measurement harness',
  seed: {},
  scenarios: {},
  databaseQueries: {},
};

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

  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'continuous-craft-performance-secret',
    CLIENT_ORIGIN: 'http://localhost:5173',
    NODE_ENV: 'test',
    UPLOAD_DIR: uploadDir,
    PRIVATE_UPLOAD_DIR: privateUploadDir,
    CSRF_ENABLED: 'false',
  };
  // config.js loads .env; set these first so neither Prisma CLI nor Prisma Client
  // can fall back to the development database.
  Object.assign(process.env, env);
  const moduleUrl = (name) => pathToFileURL(path.join(root, 'src', name)).href;
  const { config } = await import(moduleUrl('config.js'));
  if (config.databaseUrl !== databaseUrl || config.isProduction) {
    throw new Error(`Refusing to benchmark against a non-isolated database: ${config.databaseUrl}`);
  }

  const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  await run(process.execPath, [prismaCli, 'migrate', 'deploy'], env);

  const { prisma } = await import(moduleUrl('db.js'));
  const { app } = await import(moduleUrl('app.js'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const passwordHash = await bcrypt.hash('TestPassword123!', 12);
  const stamp = new Date();

  const admin = await prisma.user.create({
    data: { email: 'perf-admin@test.local', passwordHash, role: 'admin', status: 'active', name: 'Perf Admin' },
  });
  const homeowner = await prisma.user.create({
    data: { email: 'perf-homeowner@test.local', passwordHash, role: 'homeowner', status: 'active', name: 'Perf Homeowner' },
  });
  const contractorUser = await prisma.user.create({
    data: { email: 'perf-contractor@test.local', passwordHash, role: 'contractor', status: 'active', name: 'Perf Contractor' },
  });
  const contractorProfile = await prisma.contractorProfile.create({
    data: {
      userId: contractorUser.id,
      businessName: 'Perf Interiors',
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      yearsWorking: 5,
      teamSize: 8,
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 2,
      phone: '9000000000',
      upiId: 'perf@upi',
      approvedSnapshot: { businessName: 'Perf Interiors', areasServed: ['Test Area'] },
    },
  });

  for (let index = 0; index < 30; index += 1) {
    const user = await prisma.user.create({
      data: {
        email: `perf-contractor-${index}@test.local`,
        passwordHash,
        role: 'contractor',
        status: 'active',
        name: `Perf Contractor ${index}`,
      },
    });
    await prisma.contractorProfile.create({
      data: {
        userId: user.id,
        businessName: `Perf Interiors ${index}`,
        areasServed: ['Test Area'],
        specialities: ['Modular kitchens'],
        yearsWorking: 4,
        teamSize: 6,
        status: 'active',
        approvalStatus: 'approved',
        verificationLevel: 1,
        phone: '9000000000',
        approvedSnapshot: { businessName: `Perf Interiors ${index}` },
      },
    });
  }

  let firstMilestoneId;
  for (let index = 0; index < 30; index += 1) {
    const profile = index === 0
      ? contractorProfile
      : await prisma.contractorProfile.findFirst({ where: { businessName: `Perf Interiors ${index - 1}` } });
    const brief = await prisma.brief.create({
      data: {
        homeownerId: homeowner.id,
        title: `Perf brief ${index}`,
        status: 'closed',
        submittedAt: stamp,
        closedAt: stamp,
      },
    });
    const scope = await prisma.briefScope.create({
      data: { briefId: brief.id, version: 1, status: 'ready', readySnapshot: { title: 'Scope' } },
    });
    const quote = await prisma.quote.create({
      data: {
        briefId: brief.id,
        contractorId: profile.id,
        scopeVersionId: scope.id,
        amount: 100000 + index,
        labourCost: 40000,
        materialCost: 60000 + index,
        scope: 'Synthetic performance scope',
        approvalStatus: 'approved',
        proposedStages: [{ name: 'Stage one', sequence: 1, amount: 100000 + index }],
        approvedSnapshot: { amount: 100000 + index },
      },
    });
    const project = await prisma.project.create({
      data: {
        briefId: brief.id,
        quoteId: quote.id,
        contractorId: profile.id,
        homeownerId: homeowner.id,
        status: 'active',
      },
    });
    const milestone = await prisma.milestone.create({
      data: { projectId: project.id, title: 'Stage one', sequence: 1, amount: 100000 + index, status: 'in_progress' },
    });
    if (!firstMilestoneId) firstMilestoneId = milestone.id;
    await prisma.agreement.create({
      data: {
        briefId: brief.id,
        quoteId: quote.id,
        projectId: project.id,
        version: 1,
        homeownerId: homeowner.id,
        contractorId: profile.userId,
        agreedAmount: 100000 + index,
        status: 'accepted',
        acceptedAt: stamp,
        homeownerFeeRate: 0.05,
        contractorFeeRate: 0.1,
        feeTerms: 'Proposed homeowner fee: 5%. Proposed contractor fee: 10%.',
      },
    });
  }
  await prisma.brief.updateMany({ where: { homeownerId: homeowner.id }, data: { selectedQuoteId: null } });

  report.seed = {
    users: await prisma.user.count(),
    contractorProfiles: await prisma.contractorProfile.count(),
    projects: await prisma.project.count(),
    milestones: await prisma.milestone.count(),
    agreements: await prisma.agreement.count(),
  };

  async function request(pathname, { cookie, method = 'GET', body, form, delayMs = 0 } = {}) {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const startedAt = performance.now();
    try {
      const response = await fetch(`${baseUrl}${pathname}`, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : form,
      });
      await response.arrayBuffer();
      return {
        status: response.status,
        ms: performance.now() - startedAt,
        cookie: response.headers.get('set-cookie'),
      };
    } catch (error) {
      return { status: 0, ms: performance.now() - startedAt, error: error.message };
    }
  }

  async function login(email) {
    const response = await request('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'TestPassword123!' },
    });
    if (response.status !== 200) throw new Error(`login failed for ${email}: ${response.status}`);
    return response.cookie.split(';')[0];
  }

  const cookies = {
    admin: await login('perf-admin@test.local'),
    homeowner: await login('perf-homeowner@test.local'),
    contractor: await login('perf-contractor@test.local'),
  };

  const mixedPaths = [
    ['/api/health', undefined],
    ['/api/public/contractors', undefined],
    ['/api/homeowner/dashboard', cookies.homeowner],
    ['/api/contractor/projects', cookies.contractor],
    ['/api/admin/dashboard', cookies.admin],
  ];

  async function scenario(name, { vus, durationMs, paths = mixedPaths, delayMs = 0 }) {
    const samples = [];
    const cpuStart = process.cpuUsage();
    const memStart = process.memoryUsage();
    const startedAt = Date.now();
    let cursor = 0;
    const workers = Array.from({ length: vus }, async () => {
      while (Date.now() - startedAt < durationMs) {
        const [pathname, cookie] = paths[cursor++ % paths.length];
        samples.push(await request(pathname, { cookie, delayMs }));
      }
    });
    await Promise.all(workers);
    report.scenarios[name] = {
      virtualUsers: vus,
      targetDurationMs: durationMs,
      simulatedClientDelayMs: delayMs,
      ...summarise(samples, Date.now() - startedAt, cpuStart, memStart),
    };
  }

  await scenario('load', { vus: 10, durationMs: 8000 });
  await scenario('stress', { vus: 50, durationMs: 8000 });
  await scenario('spike', { vus: 75, durationMs: 5000 });
  await scenario('endurance', { vus: 10, durationMs: 20000 });
  await scenario('mobileLikeDelay', { vus: 5, durationMs: 5000, delayMs: 150 });

  const uploadSamples = [];
  const uploadCpuStart = process.cpuUsage();
  const uploadMemStart = process.memoryUsage();
  const uploadStartedAt = Date.now();
  for (let index = 0; index < 10; index += 1) {
    const form = new FormData();
    form.append('caption', `Perf proof ${index}`);
    form.append('photo', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), 'proof.png');
    uploadSamples.push(await request(`/api/contractor/milestones/${firstMilestoneId}/proof`, { cookie: cookies.contractor, method: 'POST', form }));
  }
  report.scenarios.upload = {
    virtualUsers: 1,
    targetDurationMs: Date.now() - uploadStartedAt,
    simulatedClientDelayMs: 0,
    ...summarise(uploadSamples, Date.now() - uploadStartedAt, uploadCpuStart, uploadMemStart),
  };

  async function measureQuery(name, query, iterations = 30) {
    const samples = [];
    for (let index = 0; index < iterations; index += 1) {
      const startedAt = performance.now();
      await query();
      samples.push(performance.now() - startedAt);
    }
    report.databaseQueries[name] = {
      iterations,
      p50Ms: Number(percentile(samples, 50).toFixed(3)),
      p95Ms: Number(percentile(samples, 95).toFixed(3)),
      p99Ms: Number(percentile(samples, 99).toFixed(3)),
    };
  }
  await measureQuery('countUsers', () => prisma.user.count());
  await measureQuery('publicContractors', () => prisma.contractorProfile.findMany({ where: { approvalStatus: 'approved', status: 'active' }, take: 50 }));
  await measureQuery('projectList', () => prisma.project.findMany({ take: 50 }));

  report.bottlenecks = Object.entries(report.scenarios)
    .sort((a, b) => (b[1].latencyMs.p99 || 0) - (a[1].latencyMs.p99 || 0))
    .slice(0, 3)
    .map(([name, result]) => ({ scenario: name, p99Ms: result.latencyMs.p99, errorRatePercent: result.errorRatePercent }));
  report.success = true;
} catch (error) {
  report.success = false;
  report.error = String(error?.stack || error);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  try {
    const { prisma } = await import(pathToFileURL(path.join(root, 'src', 'db.js')).href);
    await prisma.$disconnect();
  } catch {}
  await postgres.stop().catch(() => {});
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(uploadDir, { recursive: true, force: true }).catch(() => {});
  await fs.rm(privateUploadDir, { recursive: true, force: true }).catch(() => {});
  await fs.writeFile(evidencePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ success: report.success, evidencePath, scenarios: Object.keys(report.scenarios) }, null, 2));
  process.exit(report.success ? 0 : 1);
}
