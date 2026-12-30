# Contributing — Todo System

Thanks for your interest in this Next.js 16 + Prisma 7 + PostgreSQL task/project management project. This is a portfolio/academic project; contributions should keep the codebase secure, tested, and easy to run locally.

## Prerequisites
- Node.js ≥ 20.9, pnpm 12.x
- Local PostgreSQL (for integration tests, a disposable database named `todo_isolated_test` on loopback)
- No production Neon credentials and no Upstash credentials are needed for local development or CI-style checks

## Local setup
```bash
pnpm install --frozen-lockfile
cp .env.example .env          # fill local DATABASE_URL, AUTH_SECRET
pnpm db:generate
npx prisma migrate deploy
pnpm db:seed                  # development only; prints random demo credentials once
pnpm dev
```
See [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md) for full environment, test-database, and troubleshooting details.

## Checks to run before proposing a change
```bash
npx tsc --noEmit
pnpm lint
DATABASE_URL="<isolated todo_isolated_test URL>" pnpm test
npx --yes c8@10.1.3 tsx --test --test-concurrency=1 tests/*.test.ts
pnpm build
npx prisma validate
pnpm audit --prod
```
`pnpm test` refuses to run unless `DATABASE_URL` points at loopback `todo_isolated_test` — never bypass this guard or point tests at Neon.

## Branch & commit conventions
- Branch names: `feat/<short-slug>`, `fix/<short-slug>`, `docs/<short-slug>`, `test/<short-slug>`, `chore/<short-slug>`.
- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`) with a concise imperative subject.
- Keep diffs focused; update tests and documentation alongside behavior changes.

## Reporting bugs
Open a **Bug report** issue with reproduction steps, expected vs. actual behavior, Node/pnpm versions, and relevant logs. **Redact** emails, passwords, tokens, connection strings, and personal data. Never attach `.env` files.

## Proposing changes
1. Open an issue describing the problem or enhancement first for substantial changes.
2. Fork/create a branch, make the change, run all checks above, and open a pull request describing the rationale, tests added, and any security implications.
3. Do not upgrade dependencies or add pnpm overrides without explaining the advisory/compatibility reason.

## Security vulnerability reporting
**Do not open a public issue for a security vulnerability.** Report it privately to the repository owner through GitHub's private vulnerability reporting (or direct private contact) with minimal reproduction details and no live credentials. Security fixes should include regression tests where practical.

## Prohibited
- Never commit `.env`, `AUTH_SECRET`, database passwords, setup tokens, JWTs, or personal information.
- Never connect tests or CI to production Neon or Vercel services.
- Never disable TLS certificate verification (`rejectUnauthorized: false`), weaken bcrypt cost, or introduce an in-memory-only production rate limiter.

## License
No `LICENSE` file is present yet; licensing is pending owner approval before external contributions are accepted.
