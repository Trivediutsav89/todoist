import { compare } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  enforceAuthRateLimit,
  normalizeEmail,
  type RateLimitDecision,
} from "@/lib/rate-limit";

/** Fixed cost-10 hash used to equalize timing when an account does not exist. */
export const DUMMY_PASSWORD_HASH =
  "$2b$10$C6UzMDM.H6dfI/f/IKcEeuj2TTs/y7lHqvxkG9kY0n8QkoEZW7sH6";

export interface AuthUserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  requiresSetup?: boolean;
  userRoles: { role: { name: string } }[];
}

export interface VerifyCredentialsDeps {
  findUser: (email: string) => Promise<AuthUserRecord | null>;
  comparePassword: (password: string, storedHash: string) => Promise<boolean>;
  rateLimit: (input: {
    scope: "login";
    ip: string;
    email: string;
  }) => Promise<RateLimitDecision>;
}

export type VerifyCredentialsResult =
  | { status: "ok"; user: { id: string; name: string; email: string; roles: string[] } }
  | { status: "invalid" | "rate_limited" | "unavailable" | "setup_required" };

export const defaultCredentialDeps: VerifyCredentialsDeps = {
  findUser: async (email) => {
    const normalized = normalizeEmail(email);
    const user = await prisma.user.findUnique({
      where: { email: normalized },
      include: { userRoles: { include: { role: true } } },
    });
    if (user) return user;
    // Compatibility with legacy accounts stored with non-normalized casing.
    if (normalized !== email) {
      return prisma.user.findUnique({
        where: { email },
        include: { userRoles: { include: { role: true } } },
      });
    }
    return null;
  },
  comparePassword: compare,
  rateLimit: (input) => enforceAuthRateLimit(input),
};

/**
 * Single credential-verification choke point for both Server Action login and
 * direct NextAuth /api/auth/callback/credentials POSTs.
 * Enforces distributed IP + account throttling before any bcrypt work.
 */
export async function verifyCredentials(
  emailRaw: string,
  password: string,
  ip: string,
  deps: VerifyCredentialsDeps = defaultCredentialDeps,
): Promise<VerifyCredentialsResult> {
  const email = normalizeEmail(emailRaw);
  const decision = await deps.rateLimit({ scope: "login", ip, email });
  if (!decision.allowed) {
    return { status: decision.reason === "unavailable" ? "unavailable" : "rate_limited" };
  }

  const user = await deps.findUser(email);
  const isValid = await deps.comparePassword(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (!user || !isValid) return { status: "invalid" };
  if (user.requiresSetup) return { status: "setup_required" };

  return {
    status: "ok",
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      roles: user.userRoles.map((ur) => ur.role.name),
    },
  };
}
