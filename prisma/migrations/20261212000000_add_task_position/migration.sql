-- Additive, non-destructive migration for Kanban ordering.
-- The existing database was created with `prisma db push`, so this is the first
-- tracked migration. It only adds a column/index and backfills ordering metadata.

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "position" INTEGER NOT NULL DEFAULT 0;

-- Preserve the currently visible order (getProject used createdAt desc).
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "listId"
      ORDER BY "createdAt" DESC, "id" DESC
    ) - 1 AS "idx"
  FROM "tasks"
)
UPDATE "tasks" AS t
SET "position" = ranked."idx"
FROM ranked
WHERE t."id" = ranked."id";

CREATE INDEX IF NOT EXISTS "tasks_listId_position_idx" ON "tasks"("listId", "position");
