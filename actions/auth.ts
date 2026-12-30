"use server";

import { headers } from "next/headers";
import { compare, hash } from "bcryptjs";
import { Prisma } from "@/lib/generated/prisma/client";
import { auth, signIn, signOut } from "@/auth";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/validations";
import { AuthError } from "next-auth";
import { z } from "zod";
import {
  enforceAuthRateLimit,
  getClientIp,
  normalizeEmail,
} from "@/lib/rate-limit";
import { consumeAccountSetupToken, newPasswordSchema } from "@/lib/account-setup";

const setupSchema = z
  .object({
    token: z.string().min(1),
    password: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

async function clientIp(): Promise<string> {
  try {
    return getClientIp(new Headers(await headers()));
  } catch {
    return "unknown";
  }
}

export async function login(
  _prevState: { error?: string } | undefined,
  formData: FormData,
) {
  const raw = {
    email: formData.get("email") as string,
    password: formData.get("password") as string,
  };

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    // Credential throttling and setup gating are enforced in auth.ts authorize(),
    // the single choke point for both this action and direct NextAuth callbacks.
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      switch (error.type) {
        case "CredentialsSignin":
          return { error: "Invalid email or password" };
        default:
          return { error: "Something went wrong. Please try again." };
      }
    }
    throw error; // Re-throw for redirect errors (Next.js uses NEXT_REDIRECT)
  }
}

export async function register(
  _prevState: { error?: string } | undefined,
  formData: FormData,
) {
  const raw = {
    name: formData.get("name") as string,
    email: formData.get("email") as string,
    password: formData.get("password") as string,
    confirmPassword: formData.get("confirmPassword") as string,
  };

  const parsed = z
    .object({
      name: z.string().min(2, "Name must be at least 2 characters").max(100),
      email: z.string().email("Invalid email address").max(100),
      password: newPasswordSchema,
      confirmPassword: z.string(),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const email = normalizeEmail(parsed.data.email);
  const rate = await enforceAuthRateLimit({
    scope: "register",
    ip: await clientIp(),
    email,
  });
  if (!rate.allowed) {
    return { error: "Too many attempts. Please try again later." };
  }

  try {
    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (existing) return null;
      const created = await tx.user.create({
        data: {
          name: parsed.data.name,
          email,
          passwordHash: await hash(parsed.data.password, 10),
          requiresSetup: false,
        },
      });
      const userRole = await tx.role.findUnique({ where: { name: "USER" } });
      if (userRole) {
        await tx.userRole.create({
          data: { userId: created.id, roleId: userRole.id },
        });
      }
      return created;
    });

    // Generic message prevents account enumeration.
    if (!user) return { error: "Unable to register with these details." };

    await signIn("credentials", {
      email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "Unable to register with these details." };
    }
    if (error instanceof AuthError) {
      return { error: "Registration failed. Please try again." };
    }
    throw error;
  }
}

/** Redeems a single-use account setup token and sets the user's own password. */
export async function completeAccountSetup(
  _prevState: { error?: string; success?: boolean } | undefined,
  formData: FormData,
) {
  const parsed = setupSchema.safeParse({
    token: (formData.get("token") as string)?.trim() ?? "",
    password: formData.get("password") as string,
    confirmPassword: formData.get("confirmPassword") as string,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const rate = await enforceAuthRateLimit({
    scope: "setup",
    ip: await clientIp(),
  });
  if (!rate.allowed) {
    return { error: "Too many attempts. Please try again later." };
  }

  const result = await consumeAccountSetupToken(parsed.data.token, parsed.data.password);
  if (!result.ok) return { error: result.error };
  return { success: true };
}

/** Authenticated password change with current-password verification and throttling. */
export async function changePassword(
  _prevState: { error?: string; success?: boolean } | undefined,
  formData: FormData,
) {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) {
    return { error: "Unauthorized" };
  }

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword") as string,
    newPassword: formData.get("newPassword") as string,
    confirmPassword: formData.get("confirmPassword") as string,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const rate = await enforceAuthRateLimit({
    scope: "password",
    ip: await clientIp(),
    email: session.user.email,
  });
  if (!rate.allowed) {
    return { error: "Too many attempts. Please try again later." };
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { passwordHash: true },
  });
  if (!user) return { error: "Unauthorized" };

  const validCurrent = await compare(parsed.data.currentPassword, user.passwordHash);
  if (!validCurrent) return { error: "Current password is incorrect" };

  await prisma.user.update({
    where: { id: session.user.id },
    data: {
      passwordHash: await hash(parsed.data.newPassword, 10),
      requiresSetup: false,
    },
  });
  return { success: true };
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}
