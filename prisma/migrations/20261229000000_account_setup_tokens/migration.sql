-- Additive, non-destructive migration for secure first-time account setup (V-SEC-04).
-- Removes reliance on a shared default password by adding per-user setup state and
-- single-use, hashed, expiring setup tokens. Existing accounts default to
-- requiresSetup = false and are unaffected.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "requiresSetup" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "account_setup_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_setup_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "account_setup_tokens_tokenHash_key"
  ON "account_setup_tokens"("tokenHash");

CREATE INDEX IF NOT EXISTS "account_setup_tokens_userId_idx"
  ON "account_setup_tokens"("userId");

ALTER TABLE "account_setup_tokens"
  ADD CONSTRAINT "account_setup_tokens_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "account_setup_tokens"
  ADD CONSTRAINT "account_setup_tokens_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
