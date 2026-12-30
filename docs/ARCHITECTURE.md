# Todo System — Architecture & System Design

Public technical reference for engineers reviewing the codebase. All diagrams reflect the implemented source. For setup steps see [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md); for measured results see [ENGINEERING_HIGHLIGHTS.md](ENGINEERING_HIGHLIGHTS.md).

---

## 1. Application architecture

```mermaid
flowchart TB
  subgraph Client["Browser — React 19"]
    UI["Client components<br/>Kanban board (dnd-kit), task sheet,<br/>dialogs, live-refresh"]
  end
  subgraph Next["Next.js 16.5.3 (App Router / Turbopack)"]
    MW["proxy.ts middleware<br/>NextAuth(authConfig).auth"]
    RSC["Server Components<br/>app/(dashboard)/*"]
    SA["Server Actions ('use server')<br/>actions/auth, admin, dashboard, projects, search, tasks"]
    VAULT["Zod validation + lib/authz.ts<br/>DB-backed ADMIN re-check"]
    AUTH["auth.ts / auth.config.ts<br/>NextAuth v5 JWT + Credentials"]
    RLC["lib/auth-credentials.ts + lib/rate-limit.ts<br/>shared Upstash sliding windows"]
    SETUP["lib/account-setup.ts<br/>CSPRNG tokens"]
    DBL["lib/db-ssl.ts + lib/prisma.ts<br/>PrismaPg, CA-verified TLS"]
  end
  subgraph External["Managed services"]
    PG[("PostgreSQL / Neon")]
    REDIS[("Upstash Redis REST")]
  end
  UI -->|"RSC payload / Server Action POST"| MW
  MW --> RSC
  MW --> SA
  RSC --> SA
  SA --> VAULT
  SA --> AUTH
  AUTH --> RLC
  SA --> SETUP
  SA --> DBL
  RLC -->|"sliding window (IP + hashed email)"| REDIS
  DBL -->|"parameterized SQL / transactions"| PG
```

**Composition rules**
- `auth.config.ts` is edge-safe (`providers: []`); `auth.ts` adds Node-only Prisma + bcryptjs credentials logic. `proxy.ts` exports `NextAuth(authConfig).auth`.
- Every Server Action starts with `auth()` and validates input via Zod `safeParse`; ownership/membership is re-checked against PostgreSQL.
- `lib/prisma.ts` caches a single `PrismaClient` on `globalThis` outside production and builds `PrismaPg` with `resolveDatabaseSsl()`.

---

## 2. Authentication flow

```mermaid
sequenceDiagram
  actor User
  participant Login as login() Server Action / /api/auth/callback/credentials
  participant VC as lib/auth-credentials.ts verifyCredentials()
  participant RL as lib/rate-limit.ts (Upstash Redis)
  participant DB as PostgreSQL (Prisma)
  participant BC as bcryptjs (async compare)
  participant JWT as NextAuth v5 JWT session
  User->>Login: email + password
  Login->>VC: verifyCredentials(email, password, ip)
  VC->>RL: enforceAuthRateLimit(login, ip, sha256(normalize(email)))
  alt store unavailable in production
    RL-->>VC: allowed=false (fail closed)
    VC-->>Login: unavailable (generic denial + FAIL-CLOSED log)
  else over IP or account limit
    RL-->>VC: allowed=false
    VC-->>Login: rate_limited (no bcrypt work)
  else allowed
    RL-->>VC: allowed=true
    VC->>DB: findUnique(normalized email, include userRoles)
    VC->>BC: await compare(password, user.passwordHash ?? dummyHash)
    alt user missing or password wrong
      BC-->>VC: false (dummy compare equalizes timing)
      VC-->>Login: invalid (generic error)
    else requiresSetup = true
      VC-->>Login: setup_required (generic denial)
    else valid
      BC-->>VC: true
      VC-->>JWT: {id, name, email, roles}
      JWT-->>User: signed JWT session cookie
    end
  end
```

Rate limits: `login` 20/15 min per IP and 8/15 min per normalized email; `register` 10/h IP + 3/h email; `setup` 10/15 min IP; `password` 10/15 min IP + 5/15 min account. Account keys are SHA-256 of NFKC-normalized, trimmed, lowercased email (no plaintext PII in Redis).

---

## 3. Task / project data flow

```mermaid
flowchart TD
  A["Client KanbanBoard<br/>origin.lists snapshot"] -->|"onDragEnd"| B["resolveDragResult()<br/>lib/kanban-state.ts"]
  B -->|"optimistic setLists"| C["UI shows new order"]
  B -->|"moveTask({taskId, projectId, listId, orderedTaskIds})"| D["Zod validation + auth()"]
  D --> E["getProjectAccess / canAccessProject<br/>owner, member, or DB-verified ADMIN"]
  E --> F["prisma.$transaction"]
  F --> G["pg_advisory_xact_lock(hashtext(projectId)::bigint)"]
  G --> H["Re-read destination column"]
  H --> I["normalizeOrderedTaskIds()<br/>reject dup/unknown, preserve stale-client tasks"]
  I --> J{"Order changed?"}
  J -->|"no"| K["return success (no writes)"]
  J -->|"yes"| L["Update task list/status/position + history;<br/>update changed positions"]
  L --> M["transaction commit + revalidatePath x3"]
  C --> N{"result.success?"}
  M -->|"success"| O["router.refresh() -> server state"]
  M -->|"rejected / error"| P["Rollback to origin.lists + toast error"]
```

**Read-path shaping:** `getProject` includes `_count.comments` and loads full comments/history only via access-checked `getTaskDetails()` when the task sheet opens; `getWorkspaceTasks` reuses one accessible-project query for filters and ids; `getDashboardStats` runs 5 parallel queries with `take: 10` limits and derives totals from `groupBy(["status"])`.

---

## 4. Database relationships

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  ROLES ||--o{ USER_ROLES : assigned_to
  USERS ||--o{ PROJECTS : creates
  PROJECTS ||--o{ PROJECT_MEMBERS : has
  USERS ||--o{ PROJECT_MEMBERS : joins
  PROJECTS ||--o{ TASK_LISTS : contains
  TASK_LISTS ||--o{ TASKS : holds
  USERS |o--o{ TASKS : assigned_to
  TASKS ||--o{ TASK_COMMENTS : has
  USERS ||--o{ TASK_COMMENTS : writes
  TASKS ||--o{ TASK_HISTORY : logs
  USERS ||--o{ TASK_HISTORY : changed_by
  USERS ||--o{ ACCOUNT_SETUP_TOKENS : redeems
  USERS |o--o{ ACCOUNT_SETUP_TOKENS : issues

  USERS {
    string id PK
    string email UK
    string passwordHash
    boolean requiresSetup
    datetime createdAt
  }
  ROLES {
    string id PK
    string name UK
  }
  USER_ROLES {
    string id PK
    string userId FK
    string roleId FK
  }
  PROJECTS {
    string id PK
    string name
    string createdById FK
  }
  PROJECT_MEMBERS {
    string id PK
    string projectId FK
    string userId FK
  }
  TASK_LISTS {
    string id PK
    string projectId FK
    string name
  }
  TASKS {
    string id PK
    string listId FK
    string assignedToId FK
    string title
    string priority
    string status
    datetime dueDate
    int position
  }
  TASK_COMMENTS {
    string id PK
    string taskId FK
    string userId FK
    string content
  }
  TASK_HISTORY {
    string id PK
    string taskId FK
    string changedById FK
    string changeType
    datetime changedAt
  }
  ACCOUNT_SETUP_TOKENS {
    string id PK
    string userId FK
    string createdById FK
    string tokenHash UK
    datetime expiresAt
    datetime usedAt
  }
```

Indexes: `users(email)` unique, `user_roles(userId,roleId)` unique, `project_members(projectId,userId)` unique + `(userId)`, `tasks(listId,position)`, `(assignedToId,status)`, `(assignedToId,dueDate)`, `task_history(taskId)`, `(changedAt)`, `account_setup_tokens(tokenHash)` unique + `(userId)`. Foreign keys cascade for membership/comment/history/token ownership; `Task.assignedToId` uses `SetNull`.

---

## 5. Distributed rate-limiting flow

```mermaid
flowchart TD
  A["Credential request<br/>login / register / setup / password"] --> B["normalizeEmail (NFKC, trim, lower)"]
  B --> C["SHA-256 -> accountKeyHash"]
  C --> D["getRateLimitStore()"]
  D -->|"UPSTASH env present"| E["UpstashRateLimitStore<br/>sliding window (shared across instances)"]
  D -->|"production, no env"| F["null -> FAIL CLOSED<br/>log [auth/rate-limit] FAIL-CLOSED, deny"]
  D -->|"local dev only"| G["MemoryRateLimitStore<br/>deterministic injected clock"]
  E --> H["consume IP window first"]
  G --> H
  H -->|"exceeded"| I["Deny before bcrypt/DB work"]
  H -->|"allowed"| J["consume account window"]
  J -->|"exceeded"| I
  J -->|"allowed"| K["Proceed to verifyCredentials / action logic"]
```

---

## 6. Account setup token lifecycle

```mermaid
sequenceDiagram
  actor Admin
  actor NewUser
  participant CA as createAdminUser()
  participant AS as lib/account-setup.ts
  participant DB as PostgreSQL
  participant AU as authorize()
  participant CS as completeAccountSetup()

  Admin->>CA: name, email, role, password blank
  CA->>DB: create user (requiresSetup=true, random unusable bcrypt hash)
  CA->>AS: createAccountSetupToken(userId, adminId)
  AS->>DB: invalidate prior unused tokens; store SHA-256(token), expiresAt=+24h (transaction)
  AS-->>CA: raw 256-bit CSPRNG token (returned once, never logged)
  CA-->>Admin: {success, setupToken} -> one-time UI banner (out-of-band delivery)
  NewUser->>AU: attempt login with any password
  AU->>DB: load user (requiresSetup=true)
  AU-->>NewUser: generic denial (auth blocked before setup)
  NewUser->>CS: token + new strong password + confirm
  CS->>AS: consumeAccountSetupToken(token, password)
  AS->>DB: find by hash; check usedAt null & expiresAt > now
  AS->>DB: conditional UPDATE ... WHERE id AND usedAt IS NULL (atomic single-use)
  AS->>DB: set bcrypt cost-10 hash, requiresSetup=false (same transaction)
  AS-->>CS: {ok, userId}
  CS-->>NewUser: setup complete -> sign in with own password
  Note over NewUser,DB: Reusing or replaying the token returns "already been used"; expired token returns "expired"
```

---

## 7. Key engineering decisions
1. **Single credential choke point:** `verifyCredentials()` protects both Server Action login and direct NextAuth callbacks; throttling occurs before bcrypt.
2. **Fail-closed production store:** no silent in-memory fallback in production; local dev/test store is explicitly deterministic.
3. **DB re-validation of elevated claims:** non-admin tokens never hit the DB; ADMIN tokens are checked against `user_roles`, closing the stale-claim demotion window.
4. **Per-project advisory lock:** serializes Kanban reordering without blocking unrelated projects; order normalization protects against stale clients.
5. **CA-verified TLS everywhere:** `resolveDatabaseSsl()` shared by runtime and seed; no `rejectUnauthorized: false` bypass.
6. **PII-safe structured logging:** `logAdminFailure()` emits only action, target id, error name, and Prisma code.

## 8. Public further reading
- [ENGINEERING_HIGHLIGHTS.md](ENGINEERING_HIGHLIGHTS.md) — measured results and verification boundaries.
- [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) — setup, env vars, isolated PostgreSQL tests, troubleshooting.
- [PERFORMANCE_BENCHMARKS.md](PERFORMANCE_BENCHMARKS.md) — prior read-path benchmark methodology.
