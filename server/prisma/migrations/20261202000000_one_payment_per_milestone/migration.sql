-- Batch 2 / A-03: enforce at most one payment per milestone.
--
-- Payment rows are append-only financial records. Refuse to guess how to
-- resolve pre-existing duplicates; fail the migration with a clear message so
-- they can be corrected with an explicit compensating entry first.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "payments"
    GROUP BY "milestoneId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce one payment per milestone: duplicate payments already exist. Add a correcting record before migrating.';
  END IF;
END
$$;

CREATE UNIQUE INDEX "payments_milestoneId_key" ON "payments"("milestoneId");
