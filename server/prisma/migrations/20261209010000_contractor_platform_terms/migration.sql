-- Additive: store one-time contractor platform terms acceptance.
ALTER TABLE "contractor_profiles"
  ADD COLUMN "platformTermsVersion" TEXT,
  ADD COLUMN "platformTermsAcceptedAt" TIMESTAMP(3);