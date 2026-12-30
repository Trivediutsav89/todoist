import "./helpers/isolated-db"; // must run first: pins process-wide Prisma to isolated DB
import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../lib/generated/prisma/client";
import { hasAdminRole, resolveAdminAccess } from "../lib/authz";
import {
  createTestUser,
  disconnectIsolatedPrisma,
  ensureRoles,
  getIsolatedPrisma,
  resetIsolatedData,
} from "./helpers/isolated-db";

test.before(async () => {
  getIsolatedPrisma();
  await resetIsolatedData();
});

test.after(async () => {
  await disconnectIsolatedPrisma();
});

test("role/permission matrix: DB-backed admin check rejects stale and non-admin tokens", async () => {
  const admin = await createTestUser("admin-matrix@example.com", "ADMIN");
  const member = await createTestUser("member-matrix@example.com", "USER");
  const outsider = await createTestUser("outsider-matrix@example.com");

  assert.equal(await hasAdminRole(admin.id), true);
  assert.equal(await hasAdminRole(member.id), false);
  assert.equal(await resolveAdminAccess(admin.id, ["ADMIN"]), true);
  assert.equal(await resolveAdminAccess(admin.id, ["USER"]), false, "non-admin token skips DB");
  assert.equal(await resolveAdminAccess(member.id, ["ADMIN"]), false, "stale admin claim is denied");
  assert.equal(await resolveAdminAccess(outsider.id, undefined), false);

  // Demotion takes effect immediately on the next DB check.
  const db = getIsolatedPrisma();
  const { adminId } = await ensureRoles();
  await db.userRole.deleteMany({ where: { userId: admin.id, roleId: adminId } });
  assert.equal(await resolveAdminAccess(admin.id, ["ADMIN"]), false);
});

test("project ownership and membership checks gate resource access", async () => {
  const db = getIsolatedPrisma();
  const owner = await createTestUser("owner@example.com", "USER");
  const member = await createTestUser("member@example.com", "USER");
  const outsider = await createTestUser("outsider2@example.com", "USER");

  const project = await db.project.create({
    data: { id: "proj_matrix_1", name: "Matrix Project", createdById: owner.id },
  });
  const list = await db.taskList.create({
    data: { projectId: project.id, name: "To Do" },
  });
  await db.projectMember.create({ data: { projectId: project.id, userId: member.id } });
  const task = await db.task.create({
    data: { listId: list.id, title: "Matrix Task", assignedToId: owner.id, position: 0 },
  });

  const canAccess = async (userId: string, tokenRoles: string[]) =>
    (await db.project.findFirst({
      where: {
        id: project.id,
        OR: [
          { createdById: userId },
          { members: { some: { userId } } },
        ],
      },
      select: { id: true },
    })) !== null || (await resolveAdminAccess(userId, tokenRoles));

  assert.equal(await canAccess(owner.id, ["USER"]), true);
  assert.equal(await canAccess(member.id, ["USER"]), true);
  assert.equal(await canAccess(outsider.id, ["USER"]), false);

  // Task assignment must belong to project members (application-level invariant).
  const assignable = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: outsider.id } },
  });
  assert.equal(assignable, null);
  const ownerAssignment = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: owner.id } },
  });
  // Owner is represented via createdById, not necessarily a project_members row.
  assert.equal(ownerAssignment, null);
  assert.equal(task.listId, list.id);
});

test("unique email constraint prevents duplicate creation races", async () => {
  const db = getIsolatedPrisma();
  const email = "race@example.com";
  const passwordHash = "dummy-hash-for-constraint-test";
  const results = await Promise.allSettled([
    db.user.create({ data: { name: "A", email, passwordHash } }),
    db.user.create({ data: { name: "B", email, passwordHash } }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.ok(failed.reason instanceof Prisma.PrismaClientKnownRequestError);
  assert.equal(failed.reason.code, "P2002");
});

test("foreign-key constraints reject invalid references", async () => {
  const db = getIsolatedPrisma();
  await assert.rejects(
    db.project.create({ data: { name: "Bad FK", createdById: "nonexistent-user" } }),
    (err: unknown) =>
      err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003",
  );
});

test("transaction rolls back all writes when a later step fails", async () => {
  const db = getIsolatedPrisma();
  const owner = await createTestUser("rollback@example.com", "USER");
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.project.create({ data: { id: "proj_rollback", name: "Rollback", createdById: owner.id } });
      throw new Error("simulated failure");
    }),
    /simulated failure/,
  );
  const project = await db.project.findUnique({ where: { id: "proj_rollback" } });
  assert.equal(project, null);
});

test("PostgreSQL advisory lock serializes concurrent transactions per project", async () => {
  const db = getIsolatedPrisma();
  const order: string[] = [];
  const run = (label: string) =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"proj_lock_test"})::bigint)`;
      order.push(`${label}:enter`);
      await new Promise((r) => setTimeout(r, 30));
      order.push(`${label}:exit`);
    });
  await Promise.all([run("A"), run("B")]);
  assert.equal(order.length, 4);
  assert.equal(order[0].endsWith(":enter"), true);
  assert.equal(order[1].endsWith(":exit"), true, "second transaction waits for lock release");
});

test("strict guard refuses Neon or non-isolated database URLs", async () => {
  const { getIsolatedTestUrl } = await import("./helpers/isolated-db");
  const original = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL = "postgresql://user:pass@ep-cool-1.aws.neon.tech/neondb?sslmode=require";
    delete process.env.TEST_DATABASE_URL;
    assert.throws(() => getIsolatedTestUrl(), /REFUSING to run tests/);
  } finally {
    process.env.DATABASE_URL = original;
  }
});
