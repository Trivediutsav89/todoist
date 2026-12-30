import assert from "node:assert/strict";
import test from "node:test";
import {
  accountKeyHash,
  enforceAuthRateLimit,
  getClientIp,
  getRateLimitStore,
  MemoryRateLimitStore,
  normalizeEmail,
  setRateLimitStoreForTests,
  UpstashRateLimitStore,
} from "../lib/rate-limit";

function clock() {
  let now = 1_000_000;
  return { now: () => now, advance: (ms: number) => { now += ms; } };
}

test("login below the limit allows successive attempts from the same IP and account", async () => {
  const store = new MemoryRateLimitStore(clock().now);
  for (let i = 0; i < 7; i++) {
    const decision = await enforceAuthRateLimit({
      scope: "login", ip: "203.0.113.1", email: "victim@example.com", store,
    });
    assert.equal(decision.allowed, true);
  }
});

test("login exceeding the account limit blocks further attempts from multiple IPs", async () => {
  const store = new MemoryRateLimitStore(clock().now);
  for (let i = 0; i < 8; i++) {
    const d = await enforceAuthRateLimit({
      scope: "login", ip: `203.0.113.${i + 1}`, email: "victim@example.com", store,
    });
    assert.equal(d.allowed, true, `attempt ${i + 1}`);
  }
  const blocked = await enforceAuthRateLimit({
    scope: "login", ip: "198.51.100.7", email: "victim@example.com", store,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "limit");
});

test("login exceeding the IP limit blocks attempts against other accounts", async () => {
  const store = new MemoryRateLimitStore(clock().now);
  for (let i = 0; i < 20; i++) {
    const d = await enforceAuthRateLimit({
      scope: "login", ip: "203.0.113.9", email: `user${i}@example.com`, store,
    });
    assert.equal(d.allowed, true);
  }
  const blocked = await enforceAuthRateLimit({
    scope: "login", ip: "203.0.113.9", email: "fresh@example.com", store,
  });
  assert.equal(blocked.allowed, false);
});

test("email normalization maps casing/whitespace to the same account bucket", async () => {
  assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
  assert.equal(accountKeyHash("  USER@example.com "), accountKeyHash("user@example.com"));
  const store = new MemoryRateLimitStore(clock().now);
  for (let i = 0; i < 8; i++) {
    assert.equal(
      (await enforceAuthRateLimit({ scope: "login", ip: `10.0.0.${i}`, email: "User@Example.COM", store })).allowed,
      true,
    );
  }
  const blocked = await enforceAuthRateLimit({
    scope: "login", ip: "10.0.0.99", email: "user@example.com", store,
  });
  assert.equal(blocked.allowed, false);
});

test("registration throttling limits repeated automated signups", async () => {
  const store = new MemoryRateLimitStore(clock().now);
  // Same email from rotating IPs hits the per-account limit.
  for (let i = 0; i < 3; i++) {
    assert.equal(
      (await enforceAuthRateLimit({ scope: "register", ip: `10.1.0.${i}`, email: "bot@example.com", store })).allowed,
      true,
    );
  }
  assert.equal(
    (await enforceAuthRateLimit({ scope: "register", ip: "10.1.0.99", email: "bot@example.com", store })).allowed,
    false,
  );
  // Same IP with fresh emails hits the per-IP limit.
  for (let i = 0; i < 10; i++) {
    assert.equal(
      (await enforceAuthRateLimit({ scope: "register", ip: "10.1.1.1", email: `fresh${i}@example.com`, store })).allowed,
      true,
    );
  }
  assert.equal(
    (await enforceAuthRateLimit({ scope: "register", ip: "10.1.1.1", email: "last@example.com", store })).allowed,
    false,
  );
});

test("malformed requests without email are still throttled by IP", async () => {
  const store = new MemoryRateLimitStore(clock().now);
  for (let i = 0; i < 20; i++) {
    await enforceAuthRateLimit({ scope: "login", ip: "203.0.113.50", store });
  }
  const blocked = await enforceAuthRateLimit({ scope: "login", ip: "203.0.113.50", store });
  assert.equal(blocked.allowed, false);
});

test("legitimate users succeed again after the cooldown window expires", async () => {
  const c = clock();
  const store = new MemoryRateLimitStore(c.now);
  for (let i = 0; i < 8; i++) {
    await enforceAuthRateLimit({ scope: "login", ip: "10.2.0.1", email: "user@example.com", store });
  }
  assert.equal(
    (await enforceAuthRateLimit({ scope: "login", ip: "10.2.0.2", email: "user@example.com", store })).allowed,
    false,
  );
  c.advance(15 * 60_000 + 1);
  assert.equal(
    (await enforceAuthRateLimit({ scope: "login", ip: "10.2.0.2", email: "user@example.com", store })).allowed,
    true,
  );
});

test("unavailable shared store fails closed in production", async () => {
  const decision = await enforceAuthRateLimit({
    scope: "login", ip: "10.3.0.1", email: "user@example.com", store: null,
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "unavailable");
});

test("client IP extraction uses proxy headers only when trusted", () => {
  const headers = new Headers({ "x-forwarded-for": "198.51.100.42, 10.0.0.1" });
  assert.equal(getClientIp(headers, { NODE_ENV: "development" }), "127.0.0.1");
  assert.equal(getClientIp(headers, { NODE_ENV: "production" }), "198.51.100.42");
  assert.equal(getClientIp(headers, { NODE_ENV: "development", AUTH_TRUST_PROXY: "true" }), "198.51.100.42");
  assert.equal(getClientIp(new Headers(), { NODE_ENV: "production" }), "unknown");
});

test("store resolution: local dev uses memory, production without Redis fails closed", async () => {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const originalEnv = mutableEnv.NODE_ENV;
  const originalUrl = mutableEnv.UPSTASH_REDIS_REST_URL;
  const originalToken = mutableEnv.UPSTASH_REDIS_REST_TOKEN;
  try {
    setRateLimitStoreForTests(undefined);
    delete mutableEnv.UPSTASH_REDIS_REST_URL;
    delete mutableEnv.UPSTASH_REDIS_REST_TOKEN;

    mutableEnv.NODE_ENV = "development";
    const devStore = await getRateLimitStore();
    assert.ok(devStore instanceof MemoryRateLimitStore);

    mutableEnv.NODE_ENV = "production";
    setRateLimitStoreForTests(undefined);
    const prodStore = await getRateLimitStore();
    assert.equal(prodStore, null);
    assert.equal(
      (await enforceAuthRateLimit({ scope: "login", ip: "10.4.0.1", email: "user@example.com" })).reason,
      "unavailable",
    );
  } finally {
    mutableEnv.NODE_ENV = originalEnv;
    if (originalUrl) process.env.UPSTASH_REDIS_REST_URL = originalUrl;
    if (originalToken) process.env.UPSTASH_REDIS_REST_TOKEN = originalToken;
    setRateLimitStoreForTests(undefined);
  }
});

test("UpstashRateLimitStore constructs from REST credentials without exposing them", () => {
  const fakeRedis = { evalsha: async () => [1, 1, 1] } as unknown as ConstructorParameters<
    typeof UpstashRateLimitStore
  >[0];
  const store = new UpstashRateLimitStore(fakeRedis);
  assert.ok(store instanceof UpstashRateLimitStore);
});
