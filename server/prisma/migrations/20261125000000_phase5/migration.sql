-- Phase 5: private milestone proof storage. Additive only; Phase 4 agreement
-- snapshots and append-only payment/fee triggers are deliberately untouched.

-- CreateTable
CREATE TABLE "milestone_proofs" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "uploadedById" TEXT,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "milestone_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "milestone_proofs_milestoneId_createdAt_idx" ON "milestone_proofs"("milestoneId", "createdAt");

-- AddForeignKey
ALTER TABLE "milestone_proofs" ADD CONSTRAINT "milestone_proofs_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "milestones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_proofs" ADD CONSTRAINT "milestone_proofs_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
