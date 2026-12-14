CREATE TYPE "AssignmentState" AS ENUM ('ASSIGNED', 'ACCEPTED', 'REJECTED', 'REASSIGNED', 'UNASSIGNED');

CREATE TABLE "IncidentAssignmentHistory" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "teamId" TEXT,
    "actorId" TEXT NOT NULL,
    "state" "AssignmentState" NOT NULL,
    "rejectionReason" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "IncidentAssignmentHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IncidentAssignmentHistory_incidentId_assignedAt_idx" ON "IncidentAssignmentHistory"("incidentId", "assignedAt");
CREATE INDEX "IncidentAssignmentHistory_assigneeId_state_idx" ON "IncidentAssignmentHistory"("assigneeId", "state");

ALTER TABLE "IncidentAssignmentHistory" ADD CONSTRAINT "IncidentAssignmentHistory_incidentId_fkey"
  FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IncidentAssignmentHistory" ADD CONSTRAINT "IncidentAssignmentHistory_assigneeId_fkey"
  FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IncidentAssignmentHistory" ADD CONSTRAINT "IncidentAssignmentHistory_teamId_fkey"
  FOREIGN KEY ("teamId") REFERENCES "SupportTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IncidentAssignmentHistory" ADD CONSTRAINT "IncidentAssignmentHistory_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
