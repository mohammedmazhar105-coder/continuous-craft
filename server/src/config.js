import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

dotenv.config({ path: path.join(root, '.env') });

function required(name, fallback = undefined) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function secretEntropy(value) {
  const counts = new Map();
  for (const character of value) {
    counts.set(character, (counts.get(character) || 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return { entropy, unique: counts.size };
}

function requiredSecret(name, mustDifferFrom = []) {
  const value = required(name);
  const { entropy, unique } = secretEntropy(value);
  if (value.length < 32 || unique < 10 || entropy < 3) {
    throw new Error(`${name} must be a long, high-entropy random value (at least 32 characters)`);
  }
  for (const otherName of mustDifferFrom) {
    if (value === process.env[otherName]) {
      throw new Error(`${name} must be different from ${otherName}`);
    }
  }
  return value;
}

function isIpOrCidr(value) {
  return /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(value)
    || /^[0-9a-fA-F:]+(\/\d{1,3})?$/.test(value);
}

export function parseTrustProxy(value, { allowTrue = false } = {}) {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') {
    if (!allowTrue) {
      throw new Error('TRUST_PROXY=true requires TRUST_PROXY_TRUE_CONFIRMED=true');
    }
    return true;
  }
  if (/^\d+$/.test(value)) return Number(value);

  const entries = String(value)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length > 0 && entries.every(isIpOrCidr)) {
    return entries.length === 1 ? entries[0] : entries;
  }
  throw new Error('TRUST_PROXY must be false, true, a hop count, or known IP/CIDR entries');
}

export const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: requiredSecret('JWT_SECRET'),
  rateLimitHmacSecret: requiredSecret('RATE_LIMIT_HMAC_SECRET', ['JWT_SECRET']),
  parseTrustProxy,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY, {
    allowTrue: process.env.TRUST_PROXY_TRUE_CONFIRMED === 'true',
  }),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || '',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(root, 'uploads')),
  privateUploadDir: path.resolve(process.env.PRIVATE_UPLOAD_DIR || path.join(root, 'private-uploads')),
  csrfEnabled: process.env.CSRF_ENABLED !== 'false',
  isProduction: process.env.NODE_ENV === 'production',
};
