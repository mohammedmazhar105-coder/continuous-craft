-- CreateEnum
CREATE TYPE "ScopeStatus" AS ENUM ('incomplete', 'under_review', 'ready');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('invited', 'quoted', 'expired');

-- CreateEnum
CREATE TYPE "QuoteHomeownerDecision" AS ENUM ('undecided', 'selected', 'rejected');

-- CreateEnum
CREATE TYPE "ClarificationStatus" AS ENUM ('open', 'answered');

-- CreateEnum
CREATE TYPE "AgreementStatus" AS ENUM ('draft', 'awaiting_homeowner', 'awaiting_contractor', 'accepted', 'cancelled');

-- AlterTable
ALTER TABLE "briefs" ADD COLUMN     "additionalRequirements" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "bedrooms" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "expectedStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "flatSize" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "homeownerName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "location" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "preferredPackage" "PackageLevel" NOT NULL DEFAULT 'basic',
ADD COLUMN     "projectType" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "propertyType" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "requiredVerificationLevel" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "requiredWork" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "selectedQuoteId" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ALTER COLUMN "title" SET DEFAULT '',
ALTER COLUMN "description" SET DEFAULT '',
ALTER COLUMN "areaSqft" SET DEFAULT 0,
ALTER COLUMN "areaSqft" SET NOT NULL,
ALTER COLUMN "budgetMin" SET DEFAULT 0,
ALTER COLUMN "budgetMin" SET NOT NULL,
ALTER COLUMN "budgetMax" SET DEFAULT 0,
ALTER COLUMN "budgetMax" SET NOT NULL;

-- AlterTable
ALTER TABLE "quotes" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "decisionReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "estimatedDuration" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "exclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "hardwareSpecification" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "homeownerDecision" "QuoteHomeownerDecision" NOT NULL DEFAULT 'undecided',
ADD COLUMN     "invitationId" TEXT,
ADD COLUMN     "labourCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "laminateSpecification" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lineItems" JSONB,
ADD COLUMN     "materialBrand" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "materialCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "materialSpecification" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "packageId" TEXT,
ADD COLUMN     "packageLevel" "PackageLevel",
ADD COLUMN     "plywoodGrade" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "proposedStages" JSONB,
ADD COLUMN     "quoteSnapshot" JSONB,
ADD COLUMN     "scopeSnapshot" JSONB,
ADD COLUMN     "scopeVersionId" TEXT,
ADD COLUMN     "warranty" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "brief_scopes" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ScopeStatus" NOT NULL DEFAULT 'incomplete',
    "contactMethod" TEXT NOT NULL DEFAULT '',
    "contactAt" TIMESTAMP(3),
    "measurements" JSONB,
    "roomRequirements" JSONB,
    "includedWork" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excludedWork" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "materialExpectations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT NOT NULL DEFAULT '',
    "readySnapshot" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_invitations" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "scopeVersionId" TEXT,
    "status" "InvitationStatus" NOT NULL DEFAULT 'invited',
    "invitedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_photos" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "url" TEXT,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_clarifications" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "response" TEXT NOT NULL DEFAULT '',
    "status" "ClarificationStatus" NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "quote_clarifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agreements" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "projectId" TEXT,
    "version" INTEGER NOT NULL,
    "previousVersionId" TEXT,
    "homeownerId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "createdById" TEXT,
    "scopeVersionId" TEXT,
    "scopeSnapshot" JSONB,
    "quoteSnapshot" JSONB,
    "packageSnapshot" JSONB,
    "homeownerDetails" JSONB,
    "contractorDetails" JSONB,
    "agreedAmount" DECIMAL(14,2) NOT NULL,
    "timeline" TEXT NOT NULL DEFAULT '',
    "stageSnapshot" JSONB,
    "warranty" TEXT NOT NULL DEFAULT '',
    "exclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cancellationConditions" TEXT NOT NULL DEFAULT '',
    "issueResolution" TEXT NOT NULL DEFAULT '',
    "paymentTerms" TEXT NOT NULL DEFAULT '',
    "homeownerFeeRate" DECIMAL(5,4) NOT NULL DEFAULT 0.05,
    "contractorFeeRate" DECIMAL(5,4) NOT NULL DEFAULT 0.10,
    "feeTerms" TEXT NOT NULL DEFAULT '',
    "status" "AgreementStatus" NOT NULL DEFAULT 'draft',
    "homeownerAcceptedAt" TIMESTAMP(3),
    "contractorAcceptedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT NOT NULL DEFAULT '',
    "amendmentReason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agreements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "brief_scopes_briefId_status_idx" ON "brief_scopes"("briefId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "brief_scopes_briefId_version_key" ON "brief_scopes"("briefId", "version");

-- CreateIndex
CREATE INDEX "brief_invitations_contractorId_status_idx" ON "brief_invitations"("contractorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "brief_invitations_briefId_contractorId_key" ON "brief_invitations"("briefId", "contractorId");

-- CreateIndex
CREATE INDEX "brief_photos_briefId_createdAt_idx" ON "brief_photos"("briefId", "createdAt");

-- CreateIndex
CREATE INDEX "quote_clarifications_quoteId_status_idx" ON "quote_clarifications"("quoteId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_projectId_key" ON "agreements"("projectId");

-- CreateIndex
CREATE INDEX "agreements_homeownerId_status_idx" ON "agreements"("homeownerId", "status");

-- CreateIndex
CREATE INDEX "agreements_contractorId_status_idx" ON "agreements"("contractorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_briefId_version_key" ON "agreements"("briefId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_quoteId_version_key" ON "agreements"("quoteId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "briefs_selectedQuoteId_key" ON "briefs"("selectedQuoteId");

-- CreateIndex
CREATE INDEX "briefs_status_submittedAt_idx" ON "briefs"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "projects_briefId_idx" ON "projects"("briefId");

-- CreateIndex
CREATE UNIQUE INDEX "quotes_invitationId_key" ON "quotes"("invitationId");

-- CreateIndex
CREATE INDEX "quotes_briefId_homeownerDecision_idx" ON "quotes"("briefId", "homeownerDecision");

-- AddForeignKey
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_selectedQuoteId_fkey" FOREIGN KEY ("selectedQuoteId") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_scopes" ADD CONSTRAINT "brief_scopes_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_scopes" ADD CONSTRAINT "brief_scopes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_invitations" ADD CONSTRAINT "brief_invitations_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_invitations" ADD CONSTRAINT "brief_invitations_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "contractor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_invitations" ADD CONSTRAINT "brief_invitations_scopeVersionId_fkey" FOREIGN KEY ("scopeVersionId") REFERENCES "brief_scopes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_invitations" ADD CONSTRAINT "brief_invitations_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_photos" ADD CONSTRAINT "brief_photos_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_photos" ADD CONSTRAINT "brief_photos_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "brief_invitations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_scopeVersionId_fkey" FOREIGN KEY ("scopeVersionId") REFERENCES "brief_scopes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_clarifications" ADD CONSTRAINT "quote_clarifications_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_clarifications" ADD CONSTRAINT "quote_clarifications_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "briefs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_scopeVersionId_fkey" FOREIGN KEY ("scopeVersionId") REFERENCES "brief_scopes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_previousVersionId_fkey" FOREIGN KEY ("previousVersionId") REFERENCES "agreements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_homeownerId_fkey" FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check constraints
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_requiredVerificationLevel_check" CHECK ("requiredVerificationLevel" BETWEEN 0 AND 3);
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_budget_check" CHECK ("budgetMax" >= "budgetMin");
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_amount_split_check" CHECK ("amount" = "labourCost" + "materialCost");
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_fee_rates_check" CHECK ("homeownerFeeRate" >= 0 AND "contractorFeeRate" >= 0);

-- Only one quote can be selected for a brief.
CREATE UNIQUE INDEX "quotes_one_selected_per_brief" ON "quotes"("briefId") WHERE "homeownerDecision" = 'selected';

-- Accepted agreements are immutable. Amendments create a new version instead.
CREATE OR REPLACE FUNCTION "reject_accepted_agreement_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Accepted agreements are immutable';
  END IF;
  IF OLD."status" = 'accepted' THEN
    RAISE EXCEPTION 'Accepted agreements are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "agreements_immutable_update"
BEFORE UPDATE ON "agreements"
FOR EACH ROW EXECUTE FUNCTION "reject_accepted_agreement_mutation"();

CREATE TRIGGER "agreements_immutable_delete"
BEFORE DELETE ON "agreements"
FOR EACH ROW EXECUTE FUNCTION "reject_accepted_agreement_mutation"();
