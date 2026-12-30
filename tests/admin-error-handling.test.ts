import "./helpers/isolated-db"; // must run first: pins Prisma to isolated DB
import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../lib/generated/prisma/client";
import { logAdminFailure } from "../lib/admin-log";
import {
  disconnectIsolatedPrisma,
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

test("admin failure logging is structured and never leaks PII, passwords or tokens", () => {
  const original = console.error;
  const captured: unknown[][] = [];
  console.error = (...args: unknown[]) => { captured.push(args); };
  try {
    const sensitiveError = new Error(
      "Unique constraint failed on email=secret@example.com password=SuperSecret123! token=abc123token",
    );
    logAdminFailure("updateUserRole", "usr_123", sensitiveError);
    assert.equal(captured.length, 1);
    assert.equal(captured[0][0], "[admin] operation failed");
    const payload = captured[0][1] as Record<string, unknown>;
    assert.equal(payload.action, "updateUserRole");
    assert.equal(payload.targetUserId, "usr_123");
    assert.equal(payload.errorName, "Error");
    const serialized = JSON.stringify(captured);
    assert.equal(serialized.includes("secret@example.com"), false);
    assert.equal(serialized.includes("SuperSecret123!"), false);
    assert.equal(serialized.includes("abc123token"), false);
  } finally {
    console.error = original;
  }
});

test("Prisma error codes are logged without raw messages", () => {
  const original = console.error;
  const captured: unknown[][] = [];
  console.error = (...args: unknown[]) => { captured.push(args); };
  try {
    const err = new Prisma.PrismaClientKnownRequestError(
      "Foreign key constraint failed on user@example.com",
      { code: "P2003", clientVersion: "7.10.1" },
    );
    logAdminFailure("deleteUser", "usr_456", err);
    const payload = captured[0][1] as Record<string, unknown>;
    assert.equal(payload.code, "P2003");
    assert.equal(payload.errorName, "PrismaClientKnownRequestError");
    assert.equal(JSON.stringify(captured).includes("user@example.com"), false);
  } finally {
    console.error = original;
  }
});

test("real isolated-DB failure paths produce the same Prisma codes handled by admin actions", async () => {
  const db = getIsolatedPrisma();
  // updateUserRole promote path: userRole.create with nonexistent userId -> P2003
  const adminRole = await db.role.create({ data: { name: "ADMIN" } });
  await assert.rejects(
    db.userRole.create({ data: { userId: "nonexistent-user", roleId: adminRole.id } }),
    (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003",
  );
  // deleteUser path: user.delete with nonexistent id -> P2025
  await assert.rejects(
    db.user.delete({ where: { id: "nonexistent-user" } }),
    (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025",
  );
});
