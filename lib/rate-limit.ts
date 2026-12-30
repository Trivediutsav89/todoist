import { createHash } from "node:crypto";

/**
 * Shared, serverless-safe authentication rate limiting.
 *
 * Production uses Upstash Redis REST via @upstash/ratelimit (sliding window),
 * so limits are shared across every Vercel/Node instance. When the shared store
 * is not configured in production, authentication endpoints fail closed instead
 * of silently becoming unrestricted. An in-memory store exists only for local
 * development and deterministic tests.
 */

export type RateLimitScope = "login" | "register" | "setup" | "password";

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  reason?: "limit" | "unavailable";
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision>;
}

export class RateLimitError extends Error {
  constructor(message = "Too many attempts. Please try again later.") {
    super(message);
    this.name = "RateLimitError";
  }
}

export const RATE_LIMIT_CONFIG: Record<
  RateLimitScope,
  { ip: { limit: number; windowMs: number }; account: { limit: number; windowMs: number } }
> = {
  login: {
    ip: { limit: 20, windowMs: 15 * 60_000 },
    account: { limit: 8, windowMs: 15 * 60_000 },
  },
  register: {
    ip: { limit: 10, windowMs: 60 * 60_000 },
    account: { limit: 3, windowMs: 60 * 60_000 },
  },
  setup: {
    ip: { limit: 10, windowMs: 15 * 60_000 },
    account: { limit: 5, windowMs: 15 * 60_000 },
  },
  password: {
    ip: { limit: 10, windowMs: 15 * 60_000 },
    account: { limit: 5, windowMs: 15 * 60_000 },
  },
};

/** Normalize email before using it as an account throttling key. */
export function normalizeEmail(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}

/** Hash the normalized email so raw addresses are not persisted in the rate-limit store. */
export function accountKeyHash(email: string): string {
  return createHash("sha256").update(normalizeEmail(email)).digest("hex").slice(0, 32);
}

/** Deterministic in-memory sliding-window store (local dev and isolated tests only). */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const now = this.now();
    const cutoff = now - windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= limit) {
      const resetAt = recent[0] + windowMs;
      this.hits.set(key, recent);
      return { allowed: false, remaining: 0, resetAt, reason: "limit" };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
      resetAt: now + windowMs,
    };
  }

  reset(): void {
    this.hits.clear();
  }
}

/** Upstash Redis sliding-window store shared across serverless instances. */
export class UpstashRateLimitStore implements RateLimitStore {
  private readonly redis: import("@upstash/redis").Redis;
  private readonly limiters = new Map<string, import("@upstash/ratelimit").Ratelimit>();

  constructor(redis: import("@upstash/redis").Redis) {
    this.redis = redis;
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const cacheKey = `${limit}:${windowMs}`;
    let limiter = this.limiters.get(cacheKey);
    if (!limiter) {
      const { Ratelimit } = await import("@upstash/ratelimit");
      const seconds = Math.max(1, Math.ceil(windowMs / 1000));
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(limit, `${seconds} s`),
        prefix: "todoist:auth",
        analytics: false,
      });
      this.limiters.set(cacheKey, limiter);
    }
    const result = await limiter.limit(key);
    return {
      allowed: result.success,
      remaining: result.remaining,
      resetAt: result.reset,
      reason: result.success ? undefined : "limit",
    };
  }
}

let cachedStore: RateLimitStore | null | undefined;
let warnedLocal = false;

/**
 * Resolve the active store:
 * - Upstash REST env present -> shared Redis store
 * - Production without Upstash -> null (caller MUST fail closed)
 * - Local development without Upstash -> deterministic in-memory store
 */
export async function getRateLimitStore(): Promise<RateLimitStore | null> {
  if (cachedStore !== undefined) return cachedStore;
  const env = process.env;
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    const { Redis } = await import("@upstash/redis");
    cachedStore = new UpstashRateLimitStore(
      new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN }),
    );
    return cachedStore;
  }
  if (env.NODE_ENV === "production") {
    cachedStore = null;
    console.error(
      "[auth/rate-limit] FAIL-CLOSED: UPSTASH_REDIS_REST_URL/TOKEN are not configured in production; authentication requests will be denied.",
    );
    return null;
  }
  if (!warnedLocal) {
    warnedLocal = true;
    console.warn(
      "[auth/rate-limit] Using local in-memory store (development only). Configure Upstash Redis for shared production limits.",
    );
  }
  cachedStore = new MemoryRateLimitStore();
  return cachedStore;
}

/** Test/override hook for injecting a deterministic store. */
export function setRateLimitStoreForTests(store: RateLimitStore | null | undefined): void {
  cachedStore = store;
}

/** Extract client IP from trusted proxy headers; never trust arbitrary headers. */
export function getClientIp(headers: Headers, env: NodeJS.ProcessEnv = process.env): string {
  const trustProxy = env.AUTH_TRUST_PROXY === "true" || env.NODE_ENV === "production";
  if (trustProxy) {
    const realIp = headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
    const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    return "unknown";
  }
  return "127.0.0.1";
}

export interface EnforceRateLimitInput {
  scope: RateLimitScope;
  ip: string;
  email?: string | null;
  store?: RateLimitStore | null;
}

/**
 * Enforce both IP and normalized-account sliding windows.
 * Returns { allowed:false, reason:"unavailable" } (fail closed) when no shared
 * store is available in production. Never logs credentials or email values.
 */
export async function enforceAuthRateLimit(
  input: EnforceRateLimitInput,
): Promise<RateLimitDecision> {
  const store = input.store !== undefined ? input.store : await getRateLimitStore();
  if (!store) {
    console.error(`[auth/rate-limit] Shared rate-limit store unavailable for scope=${input.scope}; failing closed.`);
    return { allowed: false, remaining: 0, resetAt: 0, reason: "unavailable" };
  }
  const config = RATE_LIMIT_CONFIG[input.scope];
  const ipDecision = await store.consume(
    `auth:${input.scope}:ip:${input.ip}`,
    config.ip.limit,
    config.ip.windowMs,
  );
  if (!ipDecision.allowed) return ipDecision;

  if (input.email) {
    const keyHash = accountKeyHash(input.email);
    return store.consume(
      `auth:${input.scope}:acct:${keyHash}`,
      config.account.limit,
      config.account.windowMs,
    );
  }
  return ipDecision;
}
