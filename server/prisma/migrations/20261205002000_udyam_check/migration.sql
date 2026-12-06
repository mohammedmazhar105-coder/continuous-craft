-- Admin-only Udyam check state. The Udyam number stays optional and private;
-- this flag records which admin checked the number and when. It is deliberately
-- separate from verificationLevel and the approved public snapshot.

ALTER TABLE "contractor_profiles" ADD COLUMN "udyamChecked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "contractor_profiles" ADD COLUMN "udyamCheckedById" TEXT;
ALTER TABLE "contractor_profiles" ADD COLUMN "udyamCheckedAt" TIMESTAMP(3);

CREATE INDEX "contractor_profiles_udyamCheckedById_idx" ON "contractor_profiles"("udyamCheckedById");

ALTER TABLE "contractor_profiles"
  ADD CONSTRAINT "contractor_profiles_udyamCheckedById_fkey"
  FOREIGN KEY ("udyamCheckedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
