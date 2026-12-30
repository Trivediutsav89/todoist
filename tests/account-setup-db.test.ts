import assert from "node:assert/strict";
import test from "node:test";
import { compare } from "bcryptjs";
import {
  consumeAccountSetupToken,
  createAccountSetupToken,
  hashSetupToken,
  newPasswordSchema,
} from "../lib/account-setup";
import { verifyCredentials } from "../lib/auth-credentials";
import { MemoryRateLimitStore } from "../lib/rate-limit";
import {
  createTestUser,
  disconnectIsolatedPrisma,
  getIsolatedPrisma,
  resetIsolatedData,
} from "./helpers/isolated-db";

const rateLimit = () =>
  async (input: { scope: "login"; ip: string; email: string }) =>
    new MemoryRateLimitStore().consume(`test:${input.email}`, 100, 60_000);

test.before(async () => {
  getIsolatedPrisma(); // enforces the strict test-DB guard
  await resetIsolatedData();
});

test.after(async () => {
  await disconnectIsolatedPrisma();
});

test("setup token is hashed at rest, single-use, expiring, and bound to one user", async () => {
  const db = getIsolatedPrisma();
  const admin = await createTestUser("admin-setup@example.com", "ADMIN");
  const target = await createTestUser("target-setup@example.com", "USER", { requiresSetup: true });

  // Authentication is blocked while requiresSetup is true.
  const blocked = await verifyCredentials(target.email, target.password, "127.0.0.1", {
    findUser: async (email) => db.user.findUnique({
      where: { email },
      include: { userRoles: { include: { role: true } } },
    }),
    comparePassword: compare,
    rateLimit: rateLimit(),
  });
  assert.equal(blocked.status, "setup_required");

  const issued = await createAccountSetupToken(target.id, admin.id);
  assert.equal(issued.ok, true);
  if (!issued.ok) return;
  assert.notEqual(issued.token, hashSetupToken(issued.token));

  const stored = await db.accountSetupToken.findFirstOrThrow({ where: { userId: target.id } });
  assert.equal(stored.tokenHash, hashSetupToken(issued.token));
  assert.equal(stored.createdById, admin.id);
  assert.equal(stored.usedAt, null);
  assert.ok(stored.expiresAt.getTime() > Date.now());

  // Weak password is rejected and token remains unused.
  const weak = await consumeAccountSetupToken(issued.token, "user1234");
  assert.equal(weak.ok, false);
  if (!weak.ok) assert.equal(weak.reason, "weak_password");

  const newPassword = "StrongSetupPass2026!";
  const redeemed = await consumeAccountSetupToken(issued.token, newPassword);
  assert.equal(redeemed.ok, true);
  if (redeemed.ok) assert.equal(redeemed.userId, target.id);

  const updated = await db.user.findUniqueOrThrow({ where: { id: target.id } });
  assert.equal(updated.requiresSetup, false);
  assert.equal(await compare(newPassword, updated.passwordHash), true);
  const afterToken = await db.accountSetupToken.findUniqueOrThrow({ where: { id: stored.id } });
  assert.notEqual(afterToken.usedAt, null);

  // Reuse is blocked.
  const reuse = await consumeAccountSetupToken(issued.token, "AnotherStrongPass2026!");
  assert.equal(reuse.ok, false);
  if (!reuse.ok) assert.equal(reuse.reason, "used");

  // User can now authenticate.
  const allowed = await verifyCredentials(target.email, newPassword, "127.0.0.1", {
    findUser: async (email) => db.user.findUnique({
      where: { email },
      include: { userRoles: { include: { role: true } } },
    }),
    comparePassword: compare,
    rateLimit: rateLimit(),
  });
  assert.equal(allowed.status, "ok");
});

test("invalid and expired tokens are rejected", async () => {
  const db = getIsolatedPrisma();
  const user = await createTestUser("expired@example.com", "USER", { requiresSetup: true });
  const invalid = await consumeAccountSetupToken("not-a-valid-token", "StrongPass2026!");
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.reason, "invalid");

  const issued = await createAccountSetupToken(user.id);
  assert.equal(issued.ok, true);
  if (!issued.ok) return;
  await db.accountSetupToken.updateMany({
    where: { userId: user.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await consumeAccountSetupToken(issued.token, "StrongPass2026!");
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.reason, "expired");
  const unchanged = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(unchanged.requiresSetup, true);
});

test("issuing a new token invalidates prior unused tokens", async () => {
  const user = await createTestUser("reissue@example.com", "USER", { requiresSetup: true });
  const first = await createAccountSetupToken(user.id);
  const second = await createAccountSetupToken(user.id);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  const oldResult = await consumeAccountSetupToken(first.token, "StrongPass2026!");
  assert.equal(oldResult.ok, false);
  const newResult = await consumeAccountSetupToken(second.token, "StrongPass2026!");
  assert.equal(newResult.ok, true);
});

test("password strength policy rejects shared defaults and simple values", () => {
  for (const weak of ["user1234", "admin123", "password", "short1!", "alllowercaseonly123"]) {
    assert.equal(newPasswordSchema.safeParse(weak).success, false, weak);
  }
  for (const strong of ["StrongSetupPass2026!", "C0rrect-Horse-Battery#42"]) {
    assert.equal(newPasswordSchema.safeParse(strong).success, true, strong);
  }
});
