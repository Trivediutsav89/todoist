---
name: Bug report
about: Report reproducible behavior in the Todo System (redact all secrets and personal data)
title: "bug: "
labels: bug
assignees: ''
---

## Summary
A concise description of the problem.

## Steps to reproduce
1. Start the app locally with an isolated database (never production).
2. ...
3. ...

## Expected behavior
What should happen.

## Actual behavior
What happened instead. Paste only redacted logs — remove emails, tokens, passwords, and connection strings.

## Environment
- Node / pnpm version:
- PostgreSQL version (local/isolated):
- Branch / commit:

## Checks already run
- [ ] `pnpm test` (against isolated `todo_isolated_test`)
- [ ] `pnpm lint`
- [ ] `npx tsc --noEmit`

> Do NOT include `.env`, `AUTH_SECRET`, Neon URLs, setup tokens, or personal data. Report security vulnerabilities privately, not as public issues.
