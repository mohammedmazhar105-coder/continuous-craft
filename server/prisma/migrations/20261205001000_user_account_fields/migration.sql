-- Persist the phone number supplied at registration and track whether an
-- administrator-issued temporary password must be replaced. Forward-only:
-- existing accounts keep a null phone and are not forced to change a password.

ALTER TABLE "users" ADD COLUMN "phone" TEXT;
ALTER TABLE "users" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
