"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { hash } from "bcryptjs";
import { z } from "zod";
import { hasAdminRole } from "@/lib/authz";
import { normalizeEmail } from "@/lib/rate-limit";
import { logAdminFailure } from "@/lib/admin-log";
import {
  createAccountSetupToken,
  hashUnusablePlaceholder,
  newPasswordSchema,
} from "@/lib/account-setup";

const adminUserSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().email("Invalid email address").max(100),
  // Empty string from the form means "generate a single-use setup token".
  password: z
    .preprocess(
      (value) => (typeof value === "string" && value.length === 0 ? undefined : value),
      newPasswordSchema.optional(),
    ),
  role: z.enum(["ADMIN", "USER"]),
});

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || !session.user.roles?.includes("ADMIN")) return null;
  if (!(await hasAdminRole(session.user.id))) return null;
  return session.user;
}

export async function getUsers(page = 1, limit = 10) {
  const user = await requireAdmin();
  if (!user) return null;

  const skip = (page - 1) * limit;

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      skip,
      take: limit,
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        updatedAt: true,
        userRoles: {
          include: { role: true },
        },
        _count: {
          select: {
            createdProjects: true,
            assignedTasks: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.count(),
  ]);

  return {
    users,
    total,
    totalPages: Math.ceil(total / limit),
    currentPage: page,
  };
}

export async function updateUserRole(
  userId: string,
  action: "promote" | "demote",
) {
  const session = await requireAdmin();
  if (!session) return { error: "Unauthorized" };

  if (userId === session.id) return { error: "Cannot change own role" };

  const adminRole = await prisma.role.findUnique({ where: { name: "ADMIN" } });
  if (!adminRole) return { error: "Admin role not found" };

  try {
    if (action === "promote") {
      // Check if already admin
      const existing = await prisma.userRole.findUnique({
        where: {
          userId_roleId: {
            userId,
            roleId: adminRole.id,
          },
        },
      });
      if (existing) return { success: true };

      await prisma.userRole.create({
        data: { userId, roleId: adminRole.id },
      });
    } else {
      // Demote
      await prisma.userRole.deleteMany({
        where: {
          userId,
          roleId: adminRole.id,
        },
      });
    }
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    logAdminFailure("updateUserRole", userId, error);
    return { error: "Failed to update role" };
  }
}

export async function deleteUser(userId: string) {
  const session = await requireAdmin();
  if (!session) return { error: "Unauthorized" };

  if (userId === session.id) return { error: "Cannot delete self" };

  try {
    await prisma.user.delete({ where: { id: userId } });
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    logAdminFailure("deleteUser", userId, error);
    return { error: "Failed to delete user" };
  }
}

export async function createAdminUser(input: unknown) {
  const session = await requireAdmin();
  if (!session) return { error: "Unauthorized" };

  const parsed = adminUserSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const email = normalizeEmail(parsed.data.email);

  try {
    const existing = await prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      return { error: "A user with this email already exists" };
    }

    const role = await prisma.role.findUnique({
      where: { name: parsed.data.role },
    });

    if (!role) {
      return { error: "Role not found" };
    }

    // No shared default password: either the admin sets a strong password or
    // the account is created in requiresSetup state with an unusable random hash.
    const requiresSetup = !parsed.data.password;
    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email,
        passwordHash: requiresSetup
          ? await hashUnusablePlaceholder()
          : await hash(parsed.data.password!, 10),
        requiresSetup,
      },
    });

    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
      },
    });

    // Setup token is returned once to the authorized admin for out-of-band delivery.
    // It is never logged, stored in plaintext, or included in ordinary user listings.
    let setupToken: string | undefined;
    if (requiresSetup) {
      const issued = await createAccountSetupToken(user.id, session.id);
      if (!issued.ok) {
        console.error("[admin] Failed to create setup token for user:", user.id);
        return { error: "Failed to create account setup token" };
      }
      setupToken = issued.token;
    }

    revalidatePath("/admin");
    return setupToken ? { success: true, setupToken } : { success: true };
  } catch (error) {
    logAdminFailure("createAdminUser", email, error);
    return { error: "Failed to create user" };
  }
}

export async function updateAdminUser(
  userId: string,
  input: unknown,
) {
  const session = await requireAdmin();
  if (!session) return { error: "Unauthorized" };

  const parsed = adminUserSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });

    if (existing && existing.id !== userId) {
      return { error: "Another user already uses this email" };
    }

    const role = await prisma.role.findUnique({
      where: { name: parsed.data.role },
    });

    if (!role) {
      return { error: "Role not found" };
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        ...(parsed.data.password
          ? { passwordHash: await hash(parsed.data.password, 10) }
          : {}),
      },
    });

    const adminRole = await prisma.role.findUnique({ where: { name: "ADMIN" } });
    if (!adminRole) return { error: "Admin role not found" };

    await prisma.userRole.deleteMany({
      where: {
        userId,
        roleId: adminRole.id,
      },
    });

    if (parsed.data.role === "ADMIN") {
      await prisma.userRole.create({
        data: {
          userId,
          roleId: adminRole.id,
        },
      });
    }

    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    logAdminFailure("updateAdminUser", userId, error);
    return { error: "Failed to update user" };
  }
}
