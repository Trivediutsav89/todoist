import assert from "node:assert/strict";
import test from "node:test";
import {
  DUMMY_PASSWORD_HASH,
  verifyCredentials,
  type VerifyCredentialsDeps,
} from "../lib/auth-credentials";
import { MemoryRateLimitStore } from "../lib/rate-limit";

const VALID_HASH =
  "$2b$10$C6UzMDM.H6dfI/f/IKcEeuj2TTs/y7lHqvxkG9kY0n8QkoEZW7sH6";

function deps(overrides: Partial<VerifyCredentialsDeps> = {}): VerifyCredentialsDeps {
  return {
    findUser: async (email) =>
      email === "user@example.com"
        ? {
            id: "u1", name: "User", email, passwordHash: VALID_HASH,
            requiresSetup: false, userRoles: [{ role: { name: "USER" } }],
          }
        : null,
    comparePassword: async (password) => password === "ValidPass123!",
    rateLimit: (input) => new MemoryRateLimitStore().consume(
      `auth:login:acct:${input.email}`, 8, 900_000,
    ),
    ...overrides,
  };
}

test("valid credentials return user with roles", async () => {
  const result = await verifyCredentials("User@Example.com", "ValidPass123!", "10.0.0.1", deps());
  assert.equal(result.status, "ok");
  if (result.status === "ok") {
    assert.equal(result.user.id, "u1");
    assert.deepEqual(result.user.roles, ["USER"]);
  }
});

test("invalid credentials and unknown emails return identical generic failure", async () => {
  let dummyCompared = false;
  const d = deps({
    comparePassword: async (password, storedHash) => {
      if (storedHash === DUMMY_PASSWORD_HASH) {
        dummyCompared = true;
        return false;
      }
      return password === "ValidPass123!";
    },
  });
  const known = await verifyCredentials("user@example.com", "WrongPass123!", "10.0.0.2", d);
  const unknown = await verifyCredentials("nobody@example.com", "WrongPass123!", "10.0.0.3", d);
  assert.equal(known.status, "invalid");
  assert.equal(unknown.status, "invalid");
  assert.equal(dummyCompared, true, "dummy bcrypt compare runs for unknown emails (timing equalization)");
});

test("rate-limited login performs no password verification", async () => {
  let compareCalls = 0;
  const store = new MemoryRateLimitStore();
  const d = deps({
    comparePassword: async () => { compareCalls++; return true; },
    rateLimit: (input) => store.consume(`auth:login:acct:${input.email}`, 1, 900_000),
  });
  assert.equal((await verifyCredentials("user@example.com", "ValidPass123!", "10.0.0.4", d)).status, "ok");
  const blocked = await verifyCredentials("user@example.com", "ValidPass123!", "10.0.0.5", d);
  assert.equal(blocked.status, "rate_limited");
  assert.equal(compareCalls, 1);
});

test("accounts requiring setup cannot authenticate even with a matching password", async () => {
  const d = deps({
    findUser: async (email) => ({
      id: "u2", name: "Pending", email, passwordHash: VALID_HASH,
      requiresSetup: true, userRoles: [{ role: { name: "USER" } }],
    }),
  });
  const result = await verifyCredentials("pending@example.com", "ValidPass123!", "10.0.0.6", d);
  assert.equal(result.status, "setup_required");
});

test("unavailable shared store fails closed", async () => {
  const d = deps({
    rateLimit: async () => ({ allowed: false, remaining: 0, resetAt: 0, reason: "unavailable" }),
  });
  assert.equal(
    (await verifyCredentials("user@example.com", "ValidPass123!", "10.0.0.7", d)).status,
    "unavailable",
  );
});
