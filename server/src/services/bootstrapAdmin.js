import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { prisma } from '../db.js';

export async function bootstrapAdmin({
  email: configuredEmail = config.adminEmail,
  password = config.adminPassword,
  name = config.adminName,
} = {}) {
  if (!configuredEmail || !password) {
    console.warn('Admin bootstrap skipped: ADMIN_EMAIL or ADMIN_PASSWORD is not set.');
    return null;
  }

  const email = configuredEmail.trim().toLowerCase();

  // Bootstrap must never rewrite an existing account. Otherwise a restart with
  // stale credentials could reset an admin password or silently elevate a
  // non-admin account that happens to use the configured email.
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.warn('Admin bootstrap skipped: account already exists; role, status and credentials preserved.');
    return existing;
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'admin',
      status: 'active',
      name: name || null,
    },
  });

  console.log(`Admin account created for ${email}`);
  return user;
}
