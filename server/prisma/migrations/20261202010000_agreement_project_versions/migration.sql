-- Batch 2 / A-08: every agreement version can point at the same project.
-- Previously projectId was unique, so only the first accepted version was
-- linked. Payment recording needs the latest accepted version, which means
-- amendments must stay associated with the same project.

DROP INDEX "agreements_projectId_key";

CREATE INDEX "agreements_projectId_idx" ON "agreements"("projectId");
