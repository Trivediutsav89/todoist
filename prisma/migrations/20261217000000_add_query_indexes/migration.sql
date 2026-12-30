-- Additive, non-destructive indexes for read paths that filter by user or
-- order activity by timestamp. Apply with `prisma migrate deploy`.
-- NOTE: not yet applied to the production database.

CREATE INDEX IF NOT EXISTS "project_members_userId_idx"
  ON "project_members"("userId");

CREATE INDEX IF NOT EXISTS "task_history_changedAt_idx"
  ON "task_history"("changedAt");

CREATE INDEX IF NOT EXISTS "tasks_assignedToId_status_idx"
  ON "tasks"("assignedToId", "status");

CREATE INDEX IF NOT EXISTS "tasks_assignedToId_dueDate_idx"
  ON "tasks"("assignedToId", "dueDate");
