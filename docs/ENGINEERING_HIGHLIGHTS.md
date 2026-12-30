# Todo System — Engineering Highlights & Verified Evidence

**Verification date:** 2026-12-29 (local / isolated environments only).
**Evidence boundary:** All numbers below come from local builds, deterministic test stores, isolated local PostgreSQL, and microbenchmarks. **No staging or production verification** (Upstash Redis, Vercel WAF, Neon TLS chain) was performed.

---

## 1. Headline achievements

| # | Achievement | Verified result | Evidence |
|---|---|---|---|
| 1 | Eliminate critical production dependency advisories | `pnpm audit --prod` **8 critical / 41 high / 70 moderate / 10 low (129 entries) → 0 critical / 2 high / 0 moderate / 0 low (2 entries)** via staged compatible upgrades, no overrides or Prisma 8 migration | `engineering-audit/20`, `26`, `29` |
| 2 | Distributed authentication throttling | Upstash Redis sliding windows keyed by IP + SHA-256(normalized email) in a single credential choke point (Server Action + direct NextAuth callback), production **fail-closed**; 16 tests | `engineering-audit/22`, `25` |
| 3 | Remove hardcoded default password | `user1234` removed; 256-bit CSPRNG single-use setup tokens (SHA-256 hash at rest, 24 h TTL, atomic redemption), strong password policy, `requiresSetup` login gating; additive Prisma migration | `engineering-audit/23` |
| 4 | Restore database TLS verification | `lib/db-ssl.ts` enforces `rejectUnauthorized: true` in runtime + seed; controlled self-signed certificate rejection proven; no bypass in app config | `engineering-audit/24` |
| 5 | Eliminate event-loop blocking in password hashing | Replaced request-path `hashSync` with `await hash` at cost 10 (`$2b$10$` preserved); 3-hash timer gap **175.9 ms sync → 58.6 ms async** (microbenchmark) | `engineering-audit/21`, `29` §6 |
| 6 | Expand automated testing safely | **11 → 46/46 passing tests** (8 files) on isolated PostgreSQL with strict Neon guard; ≥80% stmts & branch on 6 new security modules | `engineering-audit/25`, `29` §5 |
| 7 | PII-safe structured error logging | Replaced silent catches/raw error logs with `lib/admin-log.ts` (100% stmts); regression-tested against PII-bearing error messages | `engineering-audit/29` §3 |

---

## 2. Dependency security progression (`pnpm audit`)

| Snapshot | Production (C/H/M/L, entries) | Full (C/H/M/L, entries) |
|---|---|---|
| Before remediation | 8 / 41 / 70 / 10 (129) | 8 / 64 / 81 / 11 (164) |
| After framework/auth/Zod/Prisma upgrades | 1 / 9 / 3 / 1 (14) | 1 / 29 / 13 / 2 (45) |
| **Final (after transitive resolutions)** | **0 / 2 / 0 / 0 (2)** | **0 / 22 / 9 / 1 (32)** |

The 2 remaining production highs are **exact-pinned Prisma 7.10.1 CLI dev-tooling dependencies** (`effect@3.20.0`, GHSA-7589-6fvf-x4pw / CVE-2026-121707; `mysql2@3.24.4`, GHSA-f763-mv98-7rv9 / CVE-2026-139877), **not reachable from the deployed Next.js runtime**. No safe supported fix exists inside Prisma 7 without overrides; documented as accepted residual risk. **Do not claim zero total vulnerabilities.**

---

## 3. Automated testing & per-module coverage

**46/46 tests passing**, 0 failed, 0 skipped (8 files):

| Suite | Tests | What it verifies |
|---|---:|---|
| `kanban-state.test.ts`, `task-move.test.ts` | 11 | Pure Kanban state transitions and stale-client order normalization |
| `rate-limiting.test.ts` | 11 | IP/account windows, email normalization/casing, registration limits, cooldown, fail-closed, proxy IP trust |
| `auth-credentials.test.ts` | 5 | Valid/invalid login, dummy-compare timing equalization, no bcrypt when throttled, setup gating |
| `db-ssl.test.ts` | 5 | 4-case SSL config matrix + controlled self-signed certificate rejection via `tls.connect` |
| `account-setup-db.test.ts` | 4 | Token hashing, auth gating, weak password rejection, redemption, reuse/expiry, reissue |
| `authorization-and-db.test.ts` | 7 | RBAC matrix, project ownership/membership, P2002 race, P2003 FK, transaction rollback, `pg_advisory_xact_lock`, strict DB guard |
| `admin-error-handling.test.ts` | 3 | PII-safe structured logging + real DB failure codes |

**c8 coverage by module (stmts / branch):**
| Module | Statements | Branches |
|---|---:|---:|
| `lib/account-setup.ts` | 95.68% | 84.21% |
| `lib/auth-credentials.ts` | 83.51% | 92.00% |
| `lib/admin-log.ts` | 100.00% | 75.00% |
| `lib/authz.ts` | 100.00% | 86.66% |
| `lib/db-ssl.ts` | 100.00% | 88.23% |
| `lib/rate-limit.ts` | 87.61% | 89.65% |
| `lib/kanban-state.ts` | 98.46% | 80.70% |
| `lib/task-move.ts` | 100.00% | 92.00% |

All loaded files: **98.14% stmts / 84.07% branch** (includes generated Prisma client). `actions/`, `app/`, and `components/` are **unmeasured** — do not claim overall 80% application coverage.

**Database isolation:** `getIsolatedTestUrl()` rejects any non-loopback or non-`todo_isolated_test` URL (and any `neon.tech|vercel|supabase|aws` host). The isolated local PostgreSQL 18 cluster was gracefully stopped after tests (`pg_ctl -m fast`), with data files preserved.

---

## 4. Performance measurements (clearly separated)

**A. bcrypt microbenchmark** (Node 26.13.1, `bcryptjs@3.0.3`, cost 10, `$2b$10$`, n=16, isolated local script):
| Metric | p50 | p95 | p99 |
|---|---:|---:|---:|
| async `hash(10)` | 62.66 ms | 70.93 ms | 70.93 ms |
| async `compare` | 62.11 ms | 72.06 ms | 72.06 ms |
| Event-loop max timer gap (3 sequential hashes) | **175.9 ms sync** | **58.6 ms async** | — |

This is a **microbenchmark**, not endpoint latency; hash computation itself is not faster — event-loop responsiveness improved.

**B. Prior read-path benchmark** (`docs/PERFORMANCE_BENCHMARKS.md`, documented earlier, **not re-run** in final verification): local production build reading remote Neon, n=10 per flow, 129 requests/phase, 0 errors — Tasks Workspace **11 → 6 queries**, avg **802 → 615 ms**, P95 **1,690 → 805 ms**, DB time **−51.7%**; Project detail 11.05 → 7.1 queries; Dashboard 14 → 12 queries.

**Unmeasured:** authentication endpoint latency, sustained load/throughput, Lighthouse/INP, deployed performance.

---

## 5. Verification limits
- **Local / isolated verification only:** all tests, coverage, audits, microbenchmarks, and quality gates.
- **Pending staging verification:** Upstash Redis connectivity and distributed sliding windows; Vercel WAF/Firewall rules; Neon TLS CA chain on a staging branch; production-safe migration application.
- **Not implemented / open:** email-based invites and password reset (out-of-band admin setup tokens), session revocation list, security headers in `next.config.ts`, E2E/Playwright tests, coverage of `actions/`/UI.
