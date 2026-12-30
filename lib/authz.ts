import { prisma } from "@/lib/prisma";

/**
 * Check the ADMIN role in the database instead of trusting the JWT claim.
 * A role change therefore takes effect on the next request rather than when
 * the session token expires.
 */
export async function hasAdminRole(userId: string): Promise<boolean> {
  const role = await prisma.userRole.findFirst({
    where: {
      userId,
      role: { name: "ADMIN" },
    },
    select: { id: true },
  });

  return Boolean(role);
}

/**
 * Re-validate an admin claim already present in the session token.
 * Non-admins skip the database lookup entirely.
 */
export async function resolveAdminAccess(
  userId: string,
  tokenRoles?: string[],
): Promise<boolean> {
  if (!tokenRoles?.includes("ADMIN")) return false;
  return hasAdminRole(userId);
}
