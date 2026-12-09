-- Company-collected milestone payment states and append-only ledger.
--
-- Additive only: legacy MilestoneStatus values stay in the enum so old rows
-- remain readable and are not rewritten. New enum values are added here but are
-- not used in this migration, which keeps the ALTER TYPE statements safe inside
-- Prisma's migration transaction.

ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'awaiting_payment';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'funded';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'completed_pending_approval';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'needs_staff_review';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'disputed';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'released';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'refunded';
ALTER TYPE "MilestoneStatus" ADD VALUE IF NOT EXISTS 'partially_settled';

CREATE TYPE "PaymentLedgerEntryType" AS ENUM (
  'homeowner_funding',
  'contractor_release',
  'contractor_fee',
  'homeowner_refund',
  'adjustment'
);

-- Milestone lifecycle timestamps for the new states. All nullable, so existing
-- rows are untouched.
ALTER TABLE "milestones" ADD COLUMN "fundedAt" TIMESTAMP(3);
ALTER TABLE "milestones" ADD COLUMN "completionSubmittedAt" TIMESTAMP(3);
ALTER TABLE "milestones" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "milestones" ADD COLUMN "releasedAt" TIMESTAMP(3);
ALTER TABLE "milestones" ADD COLUMN "settledAt" TIMESTAMP(3);

CREATE TABLE "payment_ledger_entries" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "milestoneId" TEXT,
  "type" "PaymentLedgerEntryType" NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "reference" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "provider" TEXT NOT NULL DEFAULT 'manual',
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payment_ledger_entries_projectId_createdAt_idx"
  ON "payment_ledger_entries"("projectId", "createdAt");
CREATE INDEX "payment_ledger_entries_milestoneId_createdAt_idx"
  ON "payment_ledger_entries"("milestoneId", "createdAt");
CREATE INDEX "payment_ledger_entries_type_createdAt_idx"
  ON "payment_ledger_entries"("type", "createdAt");

-- One funding, one release, one fee and one refund per milestone. A second
-- posting fails loudly instead of silently double-counting money.
CREATE UNIQUE INDEX "payment_ledger_one_funding_per_milestone"
  ON "payment_ledger_entries"("milestoneId")
  WHERE "type" = 'homeowner_funding';
CREATE UNIQUE INDEX "payment_ledger_one_release_per_milestone"
  ON "payment_ledger_entries"("milestoneId")
  WHERE "type" = 'contractor_release';
CREATE UNIQUE INDEX "payment_ledger_one_fee_per_milestone"
  ON "payment_ledger_entries"("milestoneId")
  WHERE "type" = 'contractor_fee';
CREATE UNIQUE INDEX "payment_ledger_one_refund_per_milestone"
  ON "payment_ledger_entries"("milestoneId")
  WHERE "type" = 'homeowner_refund';

ALTER TABLE "payment_ledger_entries"
  ADD CONSTRAINT "payment_ledger_entries_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_ledger_entries"
  ADD CONSTRAINT "payment_ledger_entries_milestoneId_fkey"
  FOREIGN KEY ("milestoneId") REFERENCES "milestones"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_ledger_entries"
  ADD CONSTRAINT "payment_ledger_entries_recordedById_fkey"
  FOREIGN KEY ("recordedById") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ledger rows are append-only, using the same guard as payments and fees.
CREATE TRIGGER "payment_ledger_entries_immutable_update"
  BEFORE UPDATE ON "payment_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();
CREATE TRIGGER "payment_ledger_entries_immutable_delete"
  BEFORE DELETE ON "payment_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION cc_reject_immutable_mutation();
