"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { hashSync } from "bcryptjs";
import { z } from "zod";

const adminUserSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  role: z.enum(["ADMIN", "USER"]),
});

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.roles?.includes("ADMIN")) return null;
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
      include: {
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
  } catch {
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
  } catch {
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

  try {
    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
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

    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash: hashSync(parsed.data.password || "user1234", 10),
      },
    });

    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
      },
    });

    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Failed to create user:", error);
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
          ? { passwordHash: hashSync(parsed.data.password, 10) }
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
    console.error("Failed to update user:", error);
    return { error: "Failed to update user" };
  }
}
