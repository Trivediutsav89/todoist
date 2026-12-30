# Todo System — Technical Interview Overview

Public-safe guide for engineers exploring the codebase. All claims trace to source files and test suites in this repository. See [ARCHITECTURE.md](ARCHITECTURE.md) for diagrams and [ENGINEERING_HIGHLIGHTS.md](ENGINEERING_HIGHLIGHTS.md) for measured evidence.

---

## A. 2-minute explanation
"This is a Next.js 16 App Router team task manager using TypeScript, React 19, Prisma 7, PostgreSQL and NextAuth v5. Instead of REST endpoints, mutations are Server Actions with Zod validation, JWT session checks and database-backed admin re-validation. The engineering focus is security and reliability: distributed Upstash Redis sliding-window auth throttling with production fail-closed, removal of the hardcoded default admin password in favour of 256-bit single-use setup tokens, CA-verified PostgreSQL TLS, async bcrypt at cost 10, and transaction/advisory-lock-protected Kanban reordering. Dependency remediation cleared all 8 critical production advisories, and 46 automated tests run against an isolated PostgreSQL database with a strict guard against Neon."

## B. 5-minute explanation
- **Problem:** small teams need shared projects, Kanban ordering, comments and admin controls — typically built with unthrottled credential endpoints, stale JWT role trust, and over-fetched nested task data.
- **Architecture:** `proxy.ts` middleware wraps `NextAuth(authConfig).auth`; `auth.ts` adds the Credentials provider and async `bcryptjs.compare`; Server Actions validate with Zod and re-check ownership or DB admin role (`lib/authz.ts`). Read paths use `_count.comments`, parallel dashboard queries, and lazy `getTaskDetails`.
- **Key decisions:** single credential-verification choke point (`lib/auth-credentials.ts`) for both Server Action login and direct NextAuth callback; distributed Upstash Redis limits keyed by IP and SHA-256(normalized email) with fail-closed production behavior; `pg_advisory_xact_lock` per project for Kanban reorder with stale-client order normalization; CA-verified TLS via `lib/db-ssl.ts` shared by runtime and seed.
- **Testing:** 46/46 tests (8 files) on isolated PostgreSQL `todo_isolated_test` with a strict URL guard; ≥80% statements and branches on 6 new security modules.

## C. 15-minute explanation
**Database:** 9 models (`User`, `Role`, `UserRole`, `Project`, `ProjectMember`, `TaskList`, `Task`, `TaskComment`, `TaskHistory`), 2 enums, plus `AccountSetupToken` introduced by additive migration `20261229000000_account_setup_tokens`. Composite indexes on membership and assignee/due/status queries; Kanban position has no DB uniqueness constraint — correctness comes from the advisory lock and normalization inside a Prisma transaction.

**Auth & authorization:** JWT carries `id` and `roles` populated at sign-in; `authorized()` checks `!!auth?.user` (fail-closed against config-error objects). ADMIN actions re-check `user_roles` in the database so demotion takes effect immediately; promotion takes effect on next login. `getUsers` uses explicit `select` without `passwordHash`; member directory (`availableUsers`) is owner/admin only.

**Security engineering:** Upstash sliding windows (login 20/15 min IP, 8/15 min account; register 10/h IP, 3/h account); fail-closed production logging without secrets; CSPRNG 256-bit setup tokens stored as SHA-256 hashes, 24 h expiry, conditional single-use `updateMany` redemption, `requiresSetup` login gating; TLS verification for remote PostgreSQL; PII-safe structured `admin-log.ts`.

**Error handling & trade-offs:** Server Actions return generic `{error}` messages (no SQL/stack leakage); P2002 handled in `register`; non-transactional multi-writes remain in a few legacy paths (`createTask`, `removeProjectMember`); `actions/` and UI have no automated coverage; two high Prisma CLI dev-tooling advisories remain (runtime-unreachable).

**Limitations & future work:** staging verification of Upstash/Vercel WAF/Neon TLS pending, no email provider (out-of-band setup tokens), no session revocation list, no E2E/load tests, security headers not configured, remaining over-fetch in `getMyTasks`.

---

## D. 20 technical questions (answer outlines)

### Architecture & design
1. **Why Server Actions instead of REST?** End-to-end type safety and fewer layers; trade-off is repeated auth checks and no HTTP status codes — mitigated with centralized `lib/authz.ts` and credential choke point. (`actions/*.ts`, `app/(dashboard)/*`)
2. **How is middleware separated from Node-only logic?** `auth.config.ts` has `providers: []` for edge-safe `proxy.ts`; `auth.ts` holds Prisma + bcryptjs credentials. (`auth.config.ts`, `auth.ts`, `proxy.ts`)
3. **Why a single credential-verification choke point?** Enforces the same rate limits and setup gating on `login()` and direct `/api/auth/callback/credentials` POSTs. (`lib/auth-credentials.ts`)
4. **How does optimistic Kanban UI avoid inconsistent state?** `resolveDragResult` computes from an original snapshot; board rolls back to `origin.lists` on non-success or exception. (`lib/kanban-state.ts`, `components/projects/kanban-board.tsx:138,158,177,181`)
5. **Why Zod at every Server Action boundary?** Single validation choke point returning typed field errors; schemas declared at top of each action module. (`validations/auth.ts`, `actions/tasks.ts:16-43`)

### Backend & database
6. **How does Prisma 7 connect to Neon?** Generated client in `lib/generated/prisma`, `PrismaPg` adapter with CA-verified TLS from `lib/db-ssl.ts`. (`lib/prisma.ts`, `lib/db-ssl.ts`)
7. **What prevents Kanban order corruption under concurrency?** Transaction + `pg_advisory_xact_lock(hashtext(projectId)::bigint)` + re-reading destination + `normalizeOrderedTaskIds()`. (`actions/tasks.ts:410-530`, `lib/task-move.ts`)
8. **How does `normalizeOrderedTaskIds` handle stale clients?** Rejects duplicate/unknown ids, appends tasks the client didn't send, moves task to front when no order supplied. (`lib/task-move.ts:22-45`, `tests/task-move.test.ts`)
9. **Why `_count.comments` and lazy `getTaskDetails`?** Board only needs comment counts; full comments/history would multiply nested queries and payload size from remote Neon. (`actions/projects.ts:240-250`, `actions/tasks.ts:707-756`)
10. **How are migrations kept safe?** Additive `IF NOT EXISTS` SQL; neither index nor account-setup migration was applied to production by this work. (`prisma/migrations/`)

### Security & testing
11. **How does DB-backed admin re-validation work?** `resolveAdminAccess` skips DB for non-admin tokens and queries `user_roles` for ADMIN tokens; demotion takes effect on next request. (`lib/authz.ts`, `tests/authorization-and-db.test.ts`)
12. **Why SHA-256(email) for rate-limit keys?** Prevents plaintext PII in Redis while normalizing NFKC/trim/lower to stop casing/homoglyph bypass. (`lib/rate-limit.ts`, `tests/rate-limiting.test.ts`)
13. **How was `user1234` removed?** Admin creation either requires a strong password or generates a 256-bit CSPRNG token stored as SHA-256 hash, `requiresSetup=true` blocks login until atomic single-use redemption. (`lib/account-setup.ts`, `actions/admin.ts`)
14. **What does the 46-test suite cover and what is unmeasured?** 11 Kanban + 35 auth/rate-limit/setup/TLS/RBAC/DB/logging; `actions/`, UI, E2E and load remain unmeasured. (`tests/*.test.ts`, `docs/ENGINEERING_HIGHLIGHTS.md`)
15. **How do tests avoid touching Neon?** Strict `getIsolatedTestUrl()` guard + `--test-concurrency=1`; refuses non-loopback or non-`todo_isolated_test` URLs. (`tests/helpers/isolated-db.ts`)

### Debugging & trade-offs
16. **Why async bcrypt and why not lower cost?** `hashSync` blocked the event loop (175.9 ms timer gap for 3 hashes vs 58.6 ms async); cost 10 and `$2b$10$` preserved. (`actions/auth.ts:73`, `actions/admin.ts`)
17. **What happens when Upstash is unavailable?** Production fails closed with `[auth/rate-limit] FAIL-CLOSED`; local dev uses a deterministic in-memory store only. (`lib/rate-limit.ts`)
18. **Why did one ESLint error appear after upgrading `eslint-config-next`?** `react-hooks/set-state-in-effect` flagged a synchronous `setState` in `EditTaskSheet`; fixed by deriving loading state from `loadedDetailsKey !== detailsKey` without disabling the rule. (`components/projects/edit-task-sheet.tsx:100-115`)
19. **How are admin failures logged safely?** `logAdminFailure()` emits action, target id, error name, Prisma code — never raw messages, emails, passwords or tokens. (`lib/admin-log.ts`, `tests/admin-error-handling.test.ts`)
20. **Why still 2 high production advisories?** `effect@3.20.0` and `mysql2@3.24.4` are exact-pinned by Prisma 7.10.1 CLI dev tooling, runtime-unreachable; no safe fix without overrides. (`docs/ENGINEERING_HIGHLIGHTS.md` §2)

---

## E. Difficult follow-up questions

| Question | Short answer | Detailed explanation / source / follow-up |
|---|---|---|
| Why Redis-based distributed rate limiting? | Serverless instances don't share memory. | Upstash REST sliding windows are shared across Vercel instances; in-memory maps reset on cold starts. `lib/rate-limit.ts`; *follow-up:* how do you handle Redis latency/outage? (fail closed, explicit logging). |
| What if Redis is unavailable? | Auth is denied; no unrestricted fallback. | `getRateLimitStore()` returns `null` in production and `enforceAuthRateLimit()` returns `reason:"unavailable"`; deterministic tests prove this. *follow-up:* how do you monitor it? (`[auth/rate-limit] FAIL-CLOSED` alert). |
| Why single-use setup tokens and why hash them? | One-time activation; DB compromise doesn't reveal usable tokens. | 256-bit CSPRNG tokens + SHA-256 hash at rest, 24 h TTL, conditional `updateMany` claim. `lib/account-setup.ts`; *follow-up:* why is SHA-256 OK for tokens but not passwords? (256-bit entropy vs human passwords). |
| How is redemption atomic? | Conditional update inside a transaction. | `updateMany({where:{id, usedAt:null}})` must affect 1 row before password update; concurrent redemptions cannot both win. `lib/account-setup.ts`; *follow-up:* what if process crashes after claim? (token marked used, admin reissues). |
| Why is certificate verification important? | Prevents MITM impersonation of Neon. | `rejectUnauthorized: true` using system CA or `DATABASE_CA_PEM`; controlled self-signed cert rejected in `tests/db-ssl.test.ts`. *follow-up:* how to verify staging chain? (`openssl s_client -starttls postgres`). |
| Why aren't 6 module percentages overall coverage? | Only those modules were instrumented. | c8 reports loaded files; `actions/`, `app/`, `components/` weren't exercised. `docs/ENGINEERING_HIGHLIGHTS.md` §3; *follow-up:* how would you raise it? (injected Prisma + isolated DB action tests). |
