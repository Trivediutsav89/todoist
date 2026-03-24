# Advanced Todo & Project Management System

Next.js 16 project-management application for final academic submission. The app includes authentication, role-based access control, dashboards, project/task management, Kanban drag-and-drop, comments, history tracking, admin user management, and advanced filtering.

## Features

- Credential-based authentication with NextAuth v5
- Admin/User role-based route protection
- Dashboard with task statistics, charts, activity feed, and quick task creation
- Project CRUD with member management
- Kanban board with drag-and-drop status persistence
- Task CRUD with assignees, due dates, comments, and history
- Tasks workspace with filters for search, project, priority, status, assignee, and due date
- Admin panel for user creation, editing, role updates, and deletion
- Lightweight live refresh on dashboard routes for near-real-time UI updates

## Stack

- Next.js 16 App Router
- TypeScript
- Tailwind CSS
- Prisma ORM
- PostgreSQL
- NextAuth v5
- ShadCN UI

## Setup

1. Install dependencies:

```bash
pnpm install
```

2. Configure environment variables in `.env`:

```env
DATABASE_URL=
AUTH_SECRET=
NEXTAUTH_URL=http://localhost:3000
```

3. Generate Prisma client and sync database:

```bash
pnpm db:generate
pnpm db:push
```

4. Seed demo data:

```bash
pnpm db:seed
```

5. Start the app:

```bash
pnpm dev
```

## Demo Accounts

- `admin@todoist.com` / `admin123`
- `john@todoist.com` / `user1234`
- `jane@todoist.com` / `user1234`

## Verification

```bash
pnpm lint
pnpm build
```
