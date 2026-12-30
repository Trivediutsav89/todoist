import { Prisma } from "@/lib/generated/prisma/client";

export type AdminAction = "updateUserRole" | "deleteUser" | "createAdminUser" | "updateAdminUser";

/**
 * Structured, PII-safe server-side logging for admin action failures.
 * Never logs raw error messages (Prisma messages can include field values such
 * as emails), passwords, tokens, or request payloads.
 */
export function logAdminFailure(
  action: AdminAction,
  targetUserId: string,
  error: unknown,
): void {
  const code =
    error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error("[admin] operation failed", {
    action,
    targetUserId,
    errorName,
    ...(code ? { code } : {}),
  });
}
