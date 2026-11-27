-- Phase 6 + Phase 7 additive schema.
-- Existing Phase 4/5 tables, snapshots, financial records and SQL triggers are
-- preserved. No destructive ALTERs are used.

-- User preferences and extended issue/review metadata.
ALTER TABLE "users" ADD COLUMN "notificationPrefs" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "issues" ADD COLUMN "assignedAdminId" TEXT;
ALTER TABLE "issues" ADD COLUMN "decision" TEXT NOT NULL DEFAULT '';
ALTER TABLE "issues" ADD COLUMN "decisionReason" TEXT NOT NULL DEFAULT '';
ALTER TABLE "issues" ADD COLUMN "resolvedById" TEXT;
ALTER TABLE "issues" ADD COLUMN "resolvedAt" TIMESTAMP(3);

ALTER TABLE "reviews" ADD COLUMN "submittedAt" TIMESTAMP(3);
ALTER TABLE "reviews" ADD COLUMN "moderatedAt" TIMESTAMP(3);
ALTER TABLE "reviews" ADD COLUMN "moderatedById" TEXT;
ALTER TABLE "reviews" ADD COLUMN "moderationReason" TEXT NOT NULL DEFAULT '';

-- Saved contractors.
CREATE TABLE "saved_contractors" (
    "id" TEXT NOT NULL,
    "homeownerId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_contractors_pkey" PRIMARY KEY ("id")
);

-- Internal project messaging.
CREATE TABLE "message_threads" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "homeownerId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "message_threads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- Internal notification centre. No external delivery provider is configured.
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "link" TEXT NOT NULL DEFAULT '',
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- Contractor verification L1/L2/L3 review history.
CREATE TABLE "verification_reviews" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "checklist" JSONB,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_reviews_pkey" PRIMARY KEY ("id")
);

-- Admin-managed platform settings. Financial settings never rewrite existing
-- agreement snapshots or fee records.
CREATE TABLE "platform_settings" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

-- Contractor acknowledgement of a recorded direct UPI reference.
CREATE TABLE "payment_confirmations" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_confirmations_pkey" PRIMARY KEY ("id")
);

-- Indexes supporting dashboard, reporting and queue queries.
CREATE UNIQUE INDEX "saved_contractors_homeownerId_contractorId_key" ON "saved_contractors"("homeownerId", "contractorId");
CREATE INDEX "saved_contractors_homeownerId_createdAt_idx" ON "saved_contractors"("homeownerId", "createdAt");

CREATE INDEX "message_threads_homeownerId_updatedAt_idx" ON "message_threads"("homeownerId", "updatedAt");
CREATE INDEX "message_threads_contractorId_updatedAt_idx" ON "message_threads"("contractorId", "updatedAt");
CREATE INDEX "message_threads_projectId_idx" ON "message_threads"("projectId");

CREATE INDEX "messages_threadId_createdAt_idx" ON "messages"("threadId", "createdAt");
CREATE INDEX "messages_senderId_createdAt_idx" ON "messages"("senderId", "createdAt");

CREATE INDEX "notifications_recipientId_readAt_createdAt_idx" ON "notifications"("recipientId", "readAt", "createdAt");
CREATE INDEX "notifications_recipientId_createdAt_idx" ON "notifications"("recipientId", "createdAt");

CREATE INDEX "verification_reviews_contractorId_createdAt_idx" ON "verification_reviews"("contractorId", "createdAt");
CREATE INDEX "verification_reviews_reviewerId_createdAt_idx" ON "verification_reviews"("reviewerId", "createdAt");

CREATE UNIQUE INDEX "platform_settings_key_key" ON "platform_settings"("key");

CREATE UNIQUE INDEX "payment_confirmations_paymentId_contractorId_key" ON "payment_confirmations"("paymentId", "contractorId");
CREATE INDEX "payment_confirmations_paymentId_createdAt_idx" ON "payment_confirmations"("paymentId", "createdAt");

CREATE INDEX "issues_assignedAdminId_status_idx" ON "issues"("assignedAdminId", "status");
CREATE INDEX "issues_status_updatedAt_idx" ON "issues"("status", "updatedAt");
CREATE INDEX "reviews_contractorId_status_createdAt_idx" ON "reviews"("contractorId", "status", "createdAt");
CREATE INDEX "reviews_status_createdAt_idx" ON "reviews"("status", "createdAt");
CREATE INDEX "projects_status_createdAt_idx" ON "projects"("status", "createdAt");
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
CREATE INDEX "status_history_entityType_changedAt_idx" ON "status_history"("entityType", "changedAt");

-- Foreign keys.
ALTER TABLE "issues" ADD CONSTRAINT "issues_assignedAdminId_fkey" FOREIGN KEY ("assignedAdminId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "issues" ADD CONSTRAINT "issues_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "saved_contractors" ADD CONSTRAINT "saved_contractors_homeownerId_fkey" FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_contractors" ADD CONSTRAINT "saved_contractors_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "contractor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_homeownerId_fkey" FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "messages" ADD CONSTRAINT "messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "message_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "messages" ADD CONSTRAINT "messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "verification_reviews" ADD CONSTRAINT "verification_reviews_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "contractor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "verification_reviews" ADD CONSTRAINT "verification_reviews_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "payment_confirmations" ADD CONSTRAINT "payment_confirmations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_confirmations" ADD CONSTRAINT "payment_confirmations_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Audit history is append-only. Uses the existing immutable-mutation function
-- from the initial migration rather than introducing a second implementation.
CREATE TRIGGER audit_logs_immutable_update
BEFORE UPDATE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();

CREATE TRIGGER audit_logs_immutable_delete
BEFORE DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();

CREATE TRIGGER status_history_immutable_update
BEFORE UPDATE ON "status_history"
FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();

CREATE TRIGGER status_history_immutable_delete
BEFORE DELETE ON "status_history"
FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();
