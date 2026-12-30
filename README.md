# Todo System — Secure Team Task & Project Management Platform

> **Next.js 16 · TypeScript · React 19 · Prisma 7 · PostgreSQL (Neon) · NextAuth v5 · Zod · Upstash Redis**
> A full-stack task management application engineered for **authentication security, database integrity, and verified test coverage** — not just CRUD.

[![CI](https://github.com/Trivediutsav89/todoist/actions/workflows/ci.yml/badge.svg)](https://github.com/Trivediutsav89/todoist/actions/workflows/ci.yml)

[Architecture & Diagrams](docs/ARCHITECTURE.md) · [Engineering Highlights](docs/ENGINEERING_HIGHLIGHTS.md) · [Local Development](docs/LOCAL_DEVELOPMENT.md) · [Performance Benchmarks](docs/PERFORMANCE_BENCHMARKS.md)

---

## 1. Overview & problem statement
Small teams need a shared workspace for projects, Kanban task ordering, comments, change history, and role-based administration. Typical implementations expose three recurring weaknesses: unthrottled credential endpoints, stale role claims in JWTs, and read paths that over-fetch nested task data from a remote database. This project addresses all three with a Next.js App Router application backed by PostgreSQL.

## 2. What the application does
Users register and sign in, create projects with default Kanban lists (`To Do`, `In Progress`, `Done`), invite members, drag tasks across columns with optimistic UI and rollback, edit tasks with due dates/assignees/comments/history, filter a workspace-wide task view, search globally, and — as an Admin — manage users and roles.

## 3. Key features
- Credentials authentication (NextAuth v5 JWT sessions, bcrypt cost 10) and DB-validated admin authorization.
- Distributed auth rate limiting (Upstash Redis sliding windows per IP + hashed normalized email; fail-closed in production).
- Secure first-time account setup with 256-bit CSPRNG single-use tokens (SHA-256 hashed at rest, 24 h TTL).
- Kanban drag-and-drop with transaction-scoped `pg_advisory_xact_lock`, stale-client order preservation, optimistic UI rollback, and change history.
- Read-path optimization: `_count.comments` aggregates, lazy access-checked `getTaskDetails`, parallel dashboard queries.
- Admin console: paginated user list (explicit safe `select` without password hashes), create/edit user, role promote/demote, delete user.
- Visibility-gated 20 s live refresh on dashboard routes.

## 4. Verified engineering highlights (local verification)

| Area | Verified result |
|---|---|
| Dependency security | `pnpm audit --prod`: **8 critical / 41 high / 70 moderate / 10 low → 0 critical / 2 high / 0 moderate / 0 low** (129 → 2 entries, no overrides; 2 remaining highs are exact-pinned Prisma CLI dev-tooling advisories) |
| Automated testing | **46/46 tests passing** (8 files) on isolated local PostgreSQL with a strict URL guard rejecting Neon |
| Security-module coverage | **≥80% statements and branches** across 6 new security modules (`account-setup` 95.68/84.21, `auth-credentials` 83.51/92, `admin-log` 100/75, `authz` 100/86.66, `db-ssl` 100/88.23, `rate-limit` 87.61/89.65) |
| Auth performance (microbenchmark) | Awaited bcrypt (cost 10, `$2b$10$` preserved) lowered event-loop timer gap across 3 sequential hashes from **175.9 ms (sync) → 58.6 ms (async)** |
| Prior read-path benchmark | Tasks Workspace **11 → 6 queries**, P95 **1,690 → 805 ms** (prior local benchmark, n=10, read-only; see `docs/PERFORMANCE_BENCHMARKS.md`) |

> **Verification scope:** all results above are **local / isolated-environment verifications**. Upstash Redis, Vercel WAF, and the Neon TLS certificate chain have **not** been verified in staging or production. This is a portfolio project, **not production-hardened or deployed** in this state. See `docs/ENGINEERING_HIGHLIGHTS.md` for exact evidence boundaries.

## 5. Technology stack
| Layer | Technology |
|---|---|
| Framework | Next.js 16.5.3 (App Router, Server Actions, Turbopack, `proxy.ts` middleware) |
| Language / UI | TypeScript 5.9, React 19.2, Tailwind CSS 4, ShadCN-style components, dnd-kit, Recharts |
| Database / ORM | PostgreSQL (Neon in local `.env`), Prisma 7.10.1 (`@prisma/adapter-pg`, generated client in `lib/generated/prisma`) |
| Auth / security | NextAuth 5.0.0-beta.32 (`@auth/core` 0.41.3), bcryptjs 3.0.3, Zod 4.6.7, `@upstash/ratelimit` + `@upstash/redis` |
| Testing / gates | `node:test` via `tsx`, `c8` coverage, ESLint 9, TypeScript, `prisma validate` |

## 6. Architecture at a glance

```mermaid
flowchart LR
  Browser["Browser: React 19 client<br/>Kanban DnD, dialogs, sheets"] -->|"RSC / Server Actions"| Next["Next.js 16 App Router<br/>proxy.ts middleware"]
  Next --> Auth["NextAuth v5 JWT<br/>Credentials + bcryptjs"]
  Next --> Actions["Server Actions (Zod)<br/>actions/*.ts"]
  Actions --> Authz["lib/authz.ts<br/>DB-validated ADMIN"]
  Actions --> RL["lib/rate-limit.ts<br/>Upstash Redis sliding windows"]
  Actions --> Prisma["Prisma 7 + @prisma/adapter-pg<br/>CA-verified TLS"]
  Prisma --> DB[("PostgreSQL / Neon")]
  RL --> Redis[("Upstash Redis REST")]
```

Full diagrams (authentication flow, task/project data flow, ER diagram, rate-limiting flow, account setup token lifecycle) are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

![Todo System Architecture](docs/assets/architecture.svg)

Exported SVG assets (rendered from the Mermaid sources above):
[Architecture](docs/assets/architecture.svg) · [Authentication flow](docs/assets/auth-flow.svg) · [Rate-limiting flow](docs/assets/rate-limiting.svg)

## 7. System design & database architecture
- 9 models / 2 enums: `User`, `Role`, `UserRole`, `Project`, `ProjectMember`, `TaskList`, `Task`, `TaskComment`, `TaskHistory`; enums `Priority`, `TaskStatus`.
- Composite indexes for membership and assignee/due-date/status lookups; additive migration `20261217000000_add_query_indexes`.
- Kanban reorder serialized per project with `SELECT pg_advisory_xact_lock(hashtext(projectId)::bigint)` inside a Prisma transaction; `normalizeOrderedTaskIds` preserves tasks unknown to a stale client.
- Additive migration `20261229000000_account_setup_tokens` adds `users.requiresSetup` and hashed, single-use `account_setup_tokens`.
- **Migration safety:** neither index nor account-setup migration is applied to production by this repository; apply only after reviewing the target environment.

## 8. Authentication & authorization
`auth.config.ts` holds the edge-safe `authorized` callback (`!!auth?.user`, protected prefixes, `/admin` role check) and JWT/session callbacks; `auth.ts` adds the Credentials provider with async `bcryptjs.compare`. `lib/auth-credentials.ts` is the single verification choke point for both Server Action login and direct NextAuth callbacks, enforcing distributed IP + hashed-email sliding windows before any bcrypt work. Privileged actions re-check `ADMIN` against the database (`lib/authz.ts`), so demotion takes effect on the next request.

## 9. Security engineering
- **Distributed rate limiting:** `RATE_LIMIT_CONFIG` IP/account sliding windows for login, register, setup, and password change; production **fails closed** if Upstash REST credentials are missing, logging `[auth/rate-limit] FAIL-CLOSED` without secrets.
- **No shared default passwords:** admin-created users without a password get a 256-bit CSPRNG single-use setup token (SHA-256 hash stored, 24 h expiry, atomic conditional redemption) and cannot authenticate until setup completes (`/setup-password`). Seed data generates random CLI credentials.
- **Transport security:** `lib/db-ssl.ts` enforces `rejectUnauthorized: true` with system CA or optional `DATABASE_CA_PEM` for all remote connections; local dev opts out explicitly (`localhost` or `sslmode=disable`).
- **PII-safe logging:** `lib/admin-log.ts` emits structured action/target/error-code events without raw messages, emails, passwords, or tokens.
- **Input boundaries:** Zod `safeParse` on all Server Actions; comment max 1000 chars; parameterized raw SQL only for advisory locks.

## 10. Engineering trade-offs
| Decision | Benefit | Trade-off |
|---|---|---|
| Server Actions over REST routes | End-to-end type safety, fewer layers | Auth/rate-limit must be repeated per action → centralized choke points |
| DB-backed check only on ADMIN tokens | Zero DB cost for normal users; immediate demotion | Promotion effective after next login |
| Upstash Redis + fail-closed | Shared across serverless instances | Requires staging env vars; misconfiguration denies auth |
| Advisory lock for Kanban order | Correct concurrent ordering per project | PostgreSQL-specific; O(k) position updates |
| Additive migrations left unapplied | Zero production schema risk | Benefits await explicit deployment review |

## 11. Testing strategy & verified results
**46/46 passing** (8 test files): 11 original Kanban state/order tests + 35 new security/auth/DB/TLS tests. Integration tests run against an isolated local PostgreSQL database with `getIsolatedTestUrl()` refusing any Neon or non-`todo_isolated_test` URL; `--test-concurrency=1` prevents cross-file races.

```bash
DATABASE_URL="postgresql://postgres@127.0.0.1:55432/todo_isolated_test?sslmode=disable" pnpm test
npx --yes c8@10.1.3 tsx --test --test-concurrency=1 tests/*.test.ts
```

Coverage is reported **by module** (see §4); `actions/`, `app/`, and `components/` remain unmeasured. See [docs/ENGINEERING_HIGHLIGHTS.md](docs/ENGINEERING_HIGHLIGHTS.md) for the full matrix.

## 12. Project structure
```text
actions/        Server Actions (auth, admin, dashboard, projects, search, tasks)
app/            App Router routes: (auth)/login, register, setup-password;
                (dashboard)/dashboard, projects, projects/[id], tasks, my-tasks,
                admin, change-password; api/auth/[...nextauth]
components/     UI primitives + feature components (kanban-board, edit-task-sheet, ...)
lib/            authz, auth-credentials, rate-limit, account-setup, admin-log, db-ssl, prisma,
                kanban-state, task-move
prisma/         schema.prisma, seed.ts, migrations/
tests/          node:test suites + isolated-db helper + TLS test certificate fixture
docs/           ARCHITECTURE.md, ENGINEERING_HIGHLIGHTS.md, LOCAL_DEVELOPMENT.md, benchmarks
```

## 13. Local installation
See [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md) for complete instructions (including isolated PostgreSQL and integration tests). Quick start against a local PostgreSQL database:

```bash
pnpm install
cp .env.example .env          # fill DATABASE_URL, AUTH_SECRET
pnpm db:generate
npx prisma migrate deploy     # or pnpm db:push for a scratch database
pnpm db:seed                  # development only; prints random demo credentials once
pnpm dev
```

## 14. Environment configuration
Copy `.env.example` (no real values committed; `.env*` is gitignored):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL URL; remote use `?sslmode=require`, local use `?sslmode=disable` |
| `DATABASE_CA_PEM` | Optional PEM CA bundle for custom CAs (escaped `\n`) |
| `AUTH_SECRET` | NextAuth signing secret (≥32 random chars) |
| `AUTH_URL`, `NEXT_PUBLIC_APP_URL` | App base URL (`http://localhost:3000` locally) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared rate-limit store; **required in production** |
| `AUTH_TRUST_PROXY` | `true` only behind a trusted proxy (Vercel) |

Admin-created users without a password receive a one-time setup token in the admin UI; deliver it out-of-band (no email provider is configured).

## 15. API / Server Action overview
Authentication endpoints: `/api/auth/[...nextauth]` (`signIn`, `signOut`, `session`, `csrf`, `callback/credentials`). Server Actions (`"use server"`) implement `login`, `register`, `completeAccountSetup`, `changePassword`, `logout`; `getUsers`, `createAdminUser`, `updateAdminUser`, `updateUserRole`, `deleteUser`; `getProjects`, `createProject`, `getProject`, `updateProject`, `deleteProject`, `addProjectMember`, `removeProjectMember`; `createTask`, `updateTask`, `moveTask`, `deleteTask`, `addTaskComment`, `getMyTasks`, `getTaskDetails`, `getWorkspaceTasks`; `getDashboardStats`, `searchProjectsAndTasks`.

Example login flow: `POST /api/auth/callback/credentials` with `csrfToken`, `email`, `password` (throttled in `verifyCredentials()` before bcrypt).

## 16. Screenshots (local synthetic data)
Genuine screenshots captured locally against an isolated PostgreSQL database using a synthetic admin account (`Synthetic Admin`) — no real credentials, emails, or tokens shown:

![Login](docs/assets/screenshots/login.png) · ![Dashboard](docs/assets/screenshots/dashboard.png)

![Projects](docs/assets/screenshots/projects.png) · ![Kanban board](docs/assets/screenshots/kanban-board.png)

![Tasks workspace](docs/assets/screenshots/tasks.png) · ![Admin panel](docs/assets/screenshots/admin.png)

## 17. Known limitations
- Not deployed or verified on Vercel/Neon staging; no production migration applied.
- Upstash Redis, Vercel WAF and Neon TLS chain require staging verification.
- No email provider; setup tokens are delivered out-of-band by an admin.
- `actions/`, `app/`, `components/` have no automated coverage; no Playwright E2E or sustained load tests.
- Two high Prisma CLI dev-tooling dependency advisories remain (runtime-unreachable).
- No password reset flow beyond admin-issued setup tokens and authenticated password change; no session revocation list.

## 18. Future improvements
Staging verification checklist execution, CI with coverage/audit gates, Playwright E2E, database-level constraints for assignment/membership invariants, email-based invites and password reset, security headers (`next.config.ts`), connection-pool/resiliency tuning, and pagination for `getMyTasks`/`getWorkspaceTasks`.

## 19. CI workflow (GitHub Actions)
`.github/workflows/ci.yml` runs on pushes to `main` and pull requests with `contents: read` only:
- Node 22 + pnpm 12.21.0, frozen-lockfile install, `prisma validate`, `db:generate`, `tsc --noEmit`, `pnpm lint`, `prisma migrate deploy` on an **ephemeral GitHub Actions `postgres:18` service** (`todo_isolated_test`, loopback `127.0.0.1:55432`), `pnpm test` (46 tests), c8 coverage, and `pnpm build`.
- `pnpm audit --prod` runs as an informational non-blocking step (2 accepted Prisma CLI dev-tooling high advisories remain).
- No Upstash credentials or Neon URL are used; production fail-closed behavior is tested locally with a deterministic injected store.
- **GitHub-hosted run:** CI workflow succeeded (`run 52696465411`, commit `aab5673`). **Important caveat:** the published commit currently contains documentation/CI/license only — the hardened source and `tests/` suite remain uncommitted locally, so GitHub Actions discovered **0 tests** on that run. Locally verified: **46/46 tests pass** against isolated PostgreSQL. The CI badge reflects workflow execution, not 46 GitHub-hosted tests.

Run equivalent checks locally with [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md) §5–6.

## License
MIT — see [LICENSE](LICENSE). Applies to this repository's original source and documentation; third-party packages remain governed by their own licenses.
