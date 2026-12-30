# Todo System — Local Development Guide

Everything needed to run, test, and inspect the application locally without touching Neon or deploying.

## 1. Prerequisites
- Node.js ≥ 20.9 (verified on v26.13.1), pnpm 12.x
- PostgreSQL (local installation or Docker). For integration tests, a disposable local database named `todo_isolated_test` on `127.0.0.1`.
- No external Upstash account is required for local development; production fail-closed behavior can be simulated with `NODE_ENV=production`.

## 2. Environment configuration
```bash
cp .env.example .env
```
Edit `.env` (gitignored; `.env*` is in `.gitignore`):

| Variable | Local example / guidance |
|---|---|
| `DATABASE_URL` | `postgresql://postgres@127.0.0.1:5432/todoist?sslmode=disable` |
| `DATABASE_CA_PEM` | Leave blank locally; optional PEM CA for remote/staging Neon |
| `AUTH_SECRET` | `openssl rand -base64 32` (never commit) |
| `AUTH_URL`, `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Blank locally (in-memory deterministic store); **required in production** |
| `AUTH_TRUST_PROXY` | `false` locally; `true` only behind Vercel/trusted proxy |

Remote PostgreSQL URLs should use `?sslmode=require` — `lib/db-ssl.ts` always verifies CA certificates for remote hosts and never uses `rejectUnauthorized: false`.

## 3. Install & database setup
```bash
pnpm install --frozen-lockfile
pnpm db:generate
npx prisma validate
npx prisma migrate deploy      # applies tracked migrations to your local DB
pnpm db:seed                   # development only; prints random demo credentials once
pnpm dev                       # http://localhost:3000
```
`pnpm-workspace.yaml` allows build scripts only for `@prisma/engines`, `prisma`, and `esbuild` (required for Prisma client generation and the `tsx` test runner); `sharp` and `unrs-resolver` remain blocked.

**Migrations:** `20260324000000_baseline`, `20261212000000_add_task_position`, `20261217000000_add_query_indexes`, `20261229000000_account_setup_tokens`. All are additive after baseline and have been applied **only to isolated local PostgreSQL** during verification — never to production.

## 4. Demo accounts & secure account setup
`pnpm db:seed` creates `admin@todoist.com`, `john@todoist.com`, `jane@todoist.com` with **cryptographically random passwords printed once to the local CLI**. No hardcoded default passwords exist.

Admin panel → create user with blank password → one-time 256-bit setup token shown once in the admin banner → deliver out-of-band → user submits token and a strong password (≥12 chars, ≥3 of 4 character types) at `/setup-password`. Authenticated users can change their password at `/change-password`.

## 5. Verification gates
```bash
pnpm install --frozen-lockfile
npx tsc --noEmit
pnpm lint
pnpm test
npx --yes c8@10.1.3 tsx --test --test-concurrency=1 tests/*.test.ts
pnpm build
npx prisma validate
pnpm audit --prod
```

## 6. Isolated PostgreSQL integration tests
Create a disposable test cluster/database (example using a local PostgreSQL 18 installation):
```bash
initdb -D <temp-pgdata> -U postgres --auth=trust --encoding=UTF8
pg_ctl -D <temp-pgdata> -o "-p 55432 -h 127.0.0.1" -l <temp-pg.log> start
createdb -h 127.0.0.1 -p 55432 -U postgres todo_isolated_test
```
Then run:
```powershell
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:55432/todo_isolated_test?sslmode=disable"
npx prisma migrate deploy
pnpm test
```
**Strict guard:** `tests/helpers/isolated-db.ts` refuses to run unless the URL is loopback AND the database is named `todo_isolated_test`; it rejects Neon/Supabase/Vercel hosts. `pnpm test` uses `--test-concurrency=1` so test files do not race on shared tables. Stop the isolated cluster afterwards with `pg_ctl -D <temp-pgdata> stop -m fast` (preserving its data directory).

## 7. Request / API usage examples
Authentication uses NextAuth route handlers and Server Actions (no standalone REST API for tasks):

```bash
# Fetch CSRF token for credential sign-in
curl -c cookies.txt http://localhost:3000/api/auth/csrf

# Sign in via NextAuth credentials callback (rate limited before bcrypt)
curl -b cookies.txt -c cookies.txt -X POST \
  -d "csrfToken=<token>&email=user@example.com&password=<password>&json=true" \
  http://localhost:3000/api/auth/callback/credentials

# Current session
curl -b cookies.txt http://localhost:3000/api/auth/session
```

Server Actions are invoked by the React client (e.g. `moveTask`, `getTaskDetails`, `createAdminUser`); see `actions/*.ts` for their input schemas and `docs/ARCHITECTURE.md` for data flows.

## 8. Troubleshooting
| Symptom | Cause / fix |
|---|---|
| `REFUSING to run tests against non-isolated database` | `DATABASE_URL` still points at Neon or a non-`todo_isolated_test` DB; set the isolated URL before `pnpm test`. |
| `[auth/rate-limit] FAIL-CLOSED` in production build | `UPSTASH_REDIS_REST_URL`/`TOKEN` missing; configure Upstash REST credentials before deploying (auth is intentionally denied). |
| `PrismaClientInitializationError` after install | Run `pnpm db:generate`; verify `DATABASE_URL` and that the local PostgreSQL service is running. |
| Build succeeds but `pnpm lint` reports `react-hooks/set-state-in-effect` | Components must derive loading state rather than call `setState` synchronously inside `useEffect` (fixed in `components/projects/edit-task-sheet.tsx`). |
| Login denied for newly created user | `requiresSetup=true`; complete `/setup-password` with the one-time token first. |
| PostgreSQL TLS error on remote DB | Verify CA chain with `openssl s_client -connect <host>:5432 -starttls postgres -showcerts` and set `DATABASE_CA_PEM` if a custom CA is required; never disable verification. |

## 9. CI workflow equivalent
`.github/workflows/ci.yml` executes the same gates on GitHub Actions using an **ephemeral `postgres:18` service** (`todo_isolated_test` on `127.0.0.1:55432`) and synthetic CI-only `AUTH_SECRET`; it never uses Neon or Upstash. Steps: frozen install → `prisma validate` → `db:generate` → `tsc --noEmit` → `pnpm lint` → `prisma migrate deploy` → `pnpm test` → c8 coverage → `pnpm build` → informational `pnpm audit --prod`. The workflow is authored and YAML-validated locally, **not yet executed on GitHub** (no CI badge). Run §5–6 above for the exact local equivalent.

## 10. Public documentation map
- [README.md](../README.md) — 60-second overview and feature/stack summary.
- [ARCHITECTURE.md](ARCHITECTURE.md) — 6 Mermaid diagrams and system design.
- [ENGINEERING_HIGHLIGHTS.md](ENGINEERING_HIGHLIGHTS.md) — verified metrics and boundaries.
- [PERFORMANCE_BENCHMARKS.md](PERFORMANCE_BENCHMARKS.md) — prior local read-path benchmark methodology.
