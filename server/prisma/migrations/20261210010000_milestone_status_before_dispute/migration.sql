-- Additive: remember the milestone state that was replaced by `disputed` so
-- resolving an issue can restore it. Existing rows stay NULL.
ALTER TABLE "milestones" ADD COLUMN "statusBeforeDispute" "MilestoneStatus";
