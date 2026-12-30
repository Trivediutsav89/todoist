import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { hash } from "bcryptjs";

/**
 * Strict isolated test database helper.
 * Refuses to run unless DATABASE_URL (or TEST_DATABASE_URL) points at the
 * local todo_isolated_test database on loopback. Never touches Neon.
 */
export function getIsolatedTestUrl(): string {
  const urlString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  if (!urlString) throw new Error("Isolated test DATABASE_URL is not set");
  const url = new URL(urlString);
  const validHost = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  const validDb = url.pathname.replace(/^\//, "") === "todo_isolated_test";
  if (!validHost || !validDb || /neon\.tech|vercel|supabase|aws/i.test(url.hostname)) {
    throw new Error(
      `REFUSING to run tests against non-isolated database: host=${url.hostname} db=${url.pathname}`,
    );
  }
  return urlString;
}

// Force the process-wide Prisma client (lib/prisma.ts) onto the isolated test DB.
process.env.DATABASE_URL = getIsolatedTestUrl();

let client: PrismaClient | undefined;

export function getIsolatedPrisma(): PrismaClient {
  if (client) return client;
  client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: getIsolatedTestUrl(), ssl: false }),
  });
  return client;
}

export async function disconnectIsolatedPrisma(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = undefined;
  }
}

export async function resetIsolatedData(): Promise<void> {
  const db = getIsolatedPrisma();
  await db.accountSetupToken.deleteMany();
  await db.taskHistory.deleteMany();
  await db.taskComment.deleteMany();
  await db.task.deleteMany();
  await db.taskList.deleteMany();
  await db.projectMember.deleteMany();
  await db.project.deleteMany();
  await db.userRole.deleteMany();
  await db.user.deleteMany();
  await db.role.deleteMany();
}

export async function ensureRoles(): Promise<{ adminId: string; userId: string }> {
  const db = getIsolatedPrisma();
  const admin = await db.role.upsert({
    where: { name: "ADMIN" },
    update: {},
    create: { name: "ADMIN" },
  });
  const user = await db.role.upsert({
    where: { name: "USER" },
    update: {},
    create: { name: "USER" },
  });
  return { adminId: admin.id, userId: user.id };
}

export async function createTestUser(
  email: string,
  role?: "ADMIN" | "USER",
  opts: { requiresSetup?: boolean; password?: string } = {},
): Promise<{ id: string; email: string; password: string }> {
  const db = getIsolatedPrisma();
  const password = opts.password ?? "IsolatedTestPass123!";
  const roles = await ensureRoles();
  const user = await db.user.create({
    data: {
      name: email.split("@")[0],
      email,
      passwordHash: await hash(password, 10),
      requiresSetup: opts.requiresSetup ?? false,
    },
  });
  if (role) {
    await db.userRole.create({
      data: { userId: user.id, roleId: role === "ADMIN" ? roles.adminId : roles.userId },
    });
  }
  return { id: user.id, email: user.email, password };
}
