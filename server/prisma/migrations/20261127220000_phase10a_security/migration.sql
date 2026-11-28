-- Phase 10A shared login throttling and server-side session revocation.
-- Forward-only: no destructive changes to existing append-only workflow tables.

CREATE TABLE "login_throttles" (
    "scope" TEXT NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "blockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "login_throttles_pkey" PRIMARY KEY ("scope","subjectHash")
);

CREATE INDEX "login_throttles_blockedUntil_idx" ON "login_throttles"("blockedUntil");
CREATE INDEX "login_throttles_updatedAt_idx" ON "login_throttles"("updatedAt");

CREATE TABLE "auth_sessions" (
    "jti" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "csrfHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("jti")
);

CREATE INDEX "auth_sessions_userId_idx" ON "auth_sessions"("userId");
CREATE INDEX "auth_sessions_expiresAt_idx" ON "auth_sessions"("expiresAt");
CREATE INDEX "auth_sessions_revokedAt_idx" ON "auth_sessions"("revokedAt");

ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
