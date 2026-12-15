ALTER TABLE "IncidentAssignmentHistory"
  ADD COLUMN IF NOT EXISTS "reason" TEXT,
  ADD COLUMN IF NOT EXISTS "previousAssigneeId" TEXT,
  ADD COLUMN IF NOT EXISTS "previousTeamId" TEXT;
