import { createHash, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@/lib/generated/prisma/client";

/**
 * Secure first-time account setup (V-SEC-04 replacement for the shared "user1234"
 * default password). Setup tokens are 256-bit CSPRNG values; only their SHA-256
 * hash is persisted, they expire, are single-use, and are bound to one user.
 */

export const SETUP_TOKEN_TTL_MS = 24 * 60 * 60_000;

const WEAK_PASSWORDS = new Set([
  "user1234",
  "admin123",
  "password123",
  "password123!",
  "qwerty12345",
  "letmein12345",
  "welcome12345",
]);

export const newPasswordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(128, "Password must be at most 128 characters")
  .refine(
    (value) =>
      [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length >= 3,
    "Password must include at least 3 of: lowercase, uppercase, digit, symbol",
  )
  .refine((value) => !WEAK_PASSWORDS.has(value.toLowerCase()), "Password is too common");

export function generateSetupToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSetupToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isSetupTokenValidFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Generates an unguessable placeholder hash for accounts awaiting setup. */
export async function hashUnusablePlaceholder(): Promise<string> {
  return hash(randomBytes(32).toString("base64url"), 10);
}

export type CreateSetupTokenResult =
  | { ok: true; token: string; expiresAt: Date }
  | { ok: false; error: string };

/** Creates a single-use token, invalidating any prior unused tokens for the user. */
export async function createAccountSetupToken(
  userId: string,
  createdById?: string | null,
  db: PrismaClient = prisma,
): Promise<CreateSetupTokenResult> {
  const existing = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!existing) return { ok: false, error: "User not found" };

  const token = generateSetupToken();
  const tokenHash = hashSetupToken(token);
  const expiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS);

  await db.$transaction(async (tx) => {
    await tx.accountSetupToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.accountSetupToken.create({
      data: { userId, createdById: createdById ?? null, tokenHash, expiresAt },
    });
    await tx.user.update({
      where: { id: userId },
      data: { requiresSetup: true, passwordHash: await hashUnusablePlaceholder() },
    });
  });

  return { ok: true, token, expiresAt };
}

export type ConsumeSetupTokenResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "expired" | "used" | "weak_password" | "error"; error: string };

/** Atomically redeems a setup token and sets the user's own password (cost 10). */
export async function consumeAccountSetupToken(
  rawToken: string,
  newPassword: string,
  db: PrismaClient = prisma,
): Promise<ConsumeSetupTokenResult> {
  if (!isSetupTokenValidFormat(rawToken)) {
    return { ok: false, reason: "invalid", error: "Invalid or expired setup link" };
  }
  const parsed = newPasswordSchema.safeParse(newPassword);
  if (!parsed.success) {
    return { ok: false, reason: "weak_password", error: parsed.error.issues[0].message };
  }
  const tokenHash = hashSetupToken(rawToken);
  const passwordHash = await hash(parsed.data, 10);

  try {
    return await db.$transaction(async (tx) => {
      const record = await tx.accountSetupToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, usedAt: true, expiresAt: true },
      });
      if (!record) {
        return { ok: false as const, reason: "invalid" as const, error: "Invalid or expired setup link" };
      }
      if (record.usedAt) {
        return { ok: false as const, reason: "used" as const, error: "This setup link has already been used" };
      }
      if (record.expiresAt.getTime() <= Date.now()) {
        return { ok: false as const, reason: "expired" as const, error: "This setup link has expired" };
      }
      // Conditional update enforces single-use even under concurrent redemption.
      const claimed = await tx.accountSetupToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) {
        return { ok: false as const, reason: "used" as const, error: "This setup link has already been used" };
      }
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, requiresSetup: false },
      });
      return { ok: true as const, userId: record.userId };
    });
  } catch {
    return { ok: false, reason: "error", error: "Unable to complete account setup" };
  }
}
