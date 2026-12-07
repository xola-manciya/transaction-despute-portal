# Transaction Dispute Portal — Architecture Decision Record

> **Status:** Authoritative. All implementing agents read this file before writing a single line of code.
> **Last updated:** 2026-12-07

---

## 1. System Overview

The Transaction Dispute Portal is a **modulith** — a single deployable unit organised into seven discrete bounded modules. It is not a microservice architecture: there is one process, one database, and one deployment unit. Boundaries are enforced at the code level (module contracts, no cross-module imports), not at the network level.

```
┌──────────────────────────────────────────────────────────────────────┐
│                        React Frontend (Vite)                         │
│         Customer Portal ◄────── role-based routing ──────► Agent Portal │
└──────────────────────┬───────────────────────────────────────────────┘
                       │  HTTP (REST + SSE)
┌──────────────────────▼───────────────────────────────────────────────┐
│                      Fastify API (Node.js 20)                        │
│  ┌────────┐ ┌──────────┐ ┌──────────────┐ ┌──────────┐ ┌─────────┐ │
│  │  Auth  │ │ Accounts │ │ Transactions │ │ Disputes │ │  Docs   │ │
│  └────────┘ └──────────┘ └──────────────┘ └──────────┘ └─────────┘ │
│  ┌─────────────┐  ┌───────────────┐                                  │
│  │    Agent    │  │ Notifications │        In-process event bus      │
│  └─────────────┘  └───────────────┘                                  │
└───────────┬────────────┬──────────────────┬──────────────────────────┘
            │            │                  │
     ┌──────▼──┐  ┌──────▼──┐       ┌──────▼──────┐
     │ Postgres │  │  Redis  │       │    MinIO    │
     │   :5432  │  │  :6379  │       │    :9000    │
     └──────────┘  └─────────┘       └─────────────┘
```

**Services (Docker Compose):** `api`, `web`, `postgres`, `redis`, `minio`, `prometheus`, `grafana`

---

## 2. Tech Stack

### 2.1 Backend

| Technology | Version | Rationale |
|------------|---------|-----------|
| **Node.js** | 20 LTS | LTS stability, native ESM, top-tier TypeScript ecosystem |
| **TypeScript** | 5.x (strict) | Strict mode enforced — `noImplicitAny`, `strictNullChecks`. No `any` allowed. Compiler catches integration bugs before runtime. |
| **Fastify** | 5.x | Schema-first by design. ~2× faster than Express in benchmarks. Native plugin architecture maps directly to the modulith's bounded modules. First-class TypeScript support. |
| **Drizzle ORM** | latest | SQL-first: schema defined in TypeScript, generates standard SQL migrations. `drizzle-kit` for migration management. `drizzle-zod` for auto-generating Zod schemas from table definitions. No binary engine (unlike Prisma) — zero native dependency issues. Queries are type-safe and readable. |
| **@fastify/type-provider-zod** | latest | Wires Zod as the native Fastify type provider. Validates request body/params/query, infers TypeScript types on route handlers, and feeds schema to `@fastify/swagger` automatically. Single source of truth for validation and types. |
| **@fastify/swagger** + **@fastify/swagger-ui** | latest | Auto-generates OpenAPI 3.1 spec from Zod schemas. No manual YAML. Served at `GET /docs`. |
| **@fastify/jwt** | latest | JWT authentication plugin. Integrates cleanly with Fastify's preHandler hook chain. |
| **@fastify/multipart** | latest | Streams file uploads directly — never fully buffers in memory. Required for the file size/memory guarantees. |
| **@fastify/rate-limit** | latest | Per-IP rate limiting backed by Redis. Plugs into Fastify's lifecycle cleanly. |
| **@fastify/cors** | latest | CORS configuration plugin. |
| **ioredis** | latest | Redis client. Used for: refresh token storage, rate limit counters, SSE connection registry. Chosen over `redis` for connection pooling and cluster support. |
| **@aws-sdk/client-s3** + **@aws-sdk/s3-request-presigner** | 3.x | MinIO is S3-compatible. Using the official AWS SDK means zero code changes when swapping from MinIO (dev) to AWS S3 (prod) — only env vars change. |
| **prom-client** | latest | Prometheus metrics. Exposes histogram, counter, and gauge metrics at `GET /metrics`. |
| **bcryptjs** | latest | Password hashing. Pure-JS (no native bindings), cost factor 12. |
| **Pino** | latest | Structured JSON logging, built into Fastify. Extremely low overhead. |

### 2.2 Frontend

| Technology | Version | Rationale |
|------------|---------|-----------|
| **React** | 18.x | Industry standard for SPAs. Concurrent features (Suspense, transitions) used for async data loading. |
| **Vite** | 5.x | Sub-second HMR. ESM-native build. Significantly faster than Create React App / webpack. |
| **TypeScript** | 5.x (strict) | Same strict settings as backend. Shared types from `packages/shared`. |
| **TanStack Query** | v5 | Server state management. Automatic caching, background refetching, invalidation on mutation. Removes the need for manual loading/error state management. |
| **React Router** | v6 | Client-side routing. Used for role-based route protection (redirect unauthenticated users, redirect wrong role). |
| **Zustand** | latest | Client-only state: access token (JWT string) + user object in memory. Deliberately not persisted to localStorage — tokens live only in-memory for security. |
| **Tailwind CSS** | 3.x | Utility-first CSS. Pairs with shadcn/ui without conflict. No separate CSS files for components. |
| **shadcn/ui** | latest | Unstyled, accessible component primitives built on Radix UI. Copy-paste into project — no black-box dependency. Tailwind-compatible. |
| **React Hook Form** + **Zod** | latest | Form state + validation. Zod schemas imported from `packages/shared` — exact same validation rules as the backend. Prevents duplication and schema drift. |
| **Axios** | latest | HTTP client. Interceptors handle: attaching `Authorization: Bearer {token}` header, catching 401 responses and triggering silent refresh, retrying the original request with new token. |

### 2.3 Shared

| Package | Contents |
|---------|---------|
| `packages/shared` | Zod schemas and inferred TypeScript types shared between `apps/api` and `apps/web`. Covers: auth inputs, dispute reason/status enums, pagination shapes, error response shape. Prevents schema drift between frontend validation and backend validation. |

### 2.4 Testing

| Tool | Purpose |
|------|---------|
| **Vitest** | Unit and integration tests. Compatible with the Vite build setup, so no separate transpiler config. |
| **Supertest** | HTTP-level integration tests against a real Fastify app instance with a real PostgreSQL test database. |
| **Playwright** | E2E tests driving a real browser against the full docker-compose stack. Screenshot assertions at multiple viewports. |

### 2.5 Infrastructure

| Service | Purpose |
|---------|---------|
| **Docker Compose** | Local dev + CI environment. All 7 services defined. |
| **GitHub Actions** | CI/CD pipeline. Runs on every push and PR. |

---

## 3. Module Contract

Every backend module **exports exactly three things**:

```typescript
// Example: disputes module
export { routes } from './disputes.routes';   // Fastify plugin (registers /api/disputes/* routes)
export { DisputeService } from './disputes.service'; // Business logic class/object
export { disputeSchemas } from './disputes.schema';  // Zod schemas for this module
```

**Rules:**
1. No module imports from another module's internals (e.g. `disputes` does not import `DisputeService` from the `agent` module)
2. Cross-module communication uses the **typed in-process event bus only**
3. The event bus emits typed events (e.g. `DisputeStatusChanged`, `NotificationCreated`) — modules subscribe to events they care about
4. Database access is always through the module's own service — no raw DB calls in routes
5. Shared utilities (AppError, pagination helpers, auth guards) live in `apps/api/src/shared/`

---

## 4. Folder Structure

```
transaction-dispute-portal/
├── apps/
│   ├── api/                              # Fastify backend
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   │   ├── auth.routes.ts    # Fastify plugin: /api/auth/*
│   │   │   │   │   ├── auth.service.ts   # Business logic (register, login, refresh, logout)
│   │   │   │   │   ├── auth.schema.ts    # Zod schemas: RegisterInput, LoginInput, etc.
│   │   │   │   │   ├── auth.test.ts      # Unit tests (mocked DB)
│   │   │   │   │   └── auth.integration.test.ts  # Supertest integration tests
│   │   │   │   ├── accounts/
│   │   │   │   │   ├── accounts.routes.ts
│   │   │   │   │   ├── accounts.service.ts
│   │   │   │   │   ├── accounts.schema.ts
│   │   │   │   │   └── accounts.test.ts
│   │   │   │   ├── transactions/
│   │   │   │   │   ├── transactions.routes.ts
│   │   │   │   │   ├── transactions.service.ts
│   │   │   │   │   ├── transactions.schema.ts
│   │   │   │   │   └── transactions.test.ts
│   │   │   │   ├── disputes/
│   │   │   │   │   ├── disputes.routes.ts
│   │   │   │   │   ├── disputes.service.ts
│   │   │   │   │   ├── disputes.schema.ts
│   │   │   │   │   ├── disputes.state-machine.ts # Encapsulates valid transitions
│   │   │   │   │   ├── disputes.test.ts
│   │   │   │   │   └── disputes.integration.test.ts
│   │   │   │   ├── documents/
│   │   │   │   │   ├── documents.routes.ts
│   │   │   │   │   ├── documents.service.ts
│   │   │   │   │   ├── documents.schema.ts
│   │   │   │   │   └── documents.test.ts
│   │   │   │   ├── agent/
│   │   │   │   │   ├── agent.routes.ts
│   │   │   │   │   ├── agent.service.ts
│   │   │   │   │   ├── agent.schema.ts
│   │   │   │   │   └── agent.test.ts
│   │   │   │   └── notifications/
│   │   │   │       ├── notifications.routes.ts
│   │   │   │       ├── notifications.service.ts
│   │   │   │       ├── notifications.schema.ts
│   │   │   │       ├── notifications.sse.ts     # SSE connection manager
│   │   │   │       └── notifications.test.ts
│   │   │   ├── shared/
│   │   │   │   ├── errors/
│   │   │   │   │   ├── AppError.ts              # Typed error class (status, code, detail)
│   │   │   │   │   └── error-handler.ts         # Global Fastify error handler (RFC 7807)
│   │   │   │   ├── guards/
│   │   │   │   │   ├── auth.guard.ts            # Fastify preHandler: verifies JWT
│   │   │   │   │   └── role.guard.ts            # Fastify preHandler: checks role claim
│   │   │   │   ├── events/
│   │   │   │   │   ├── event-bus.ts             # In-process typed event bus
│   │   │   │   │   └── events.types.ts          # Event type definitions
│   │   │   │   ├── pagination/
│   │   │   │   │   └── pagination.helpers.ts    # Cursor + offset pagination utilities
│   │   │   │   └── config/
│   │   │   │       └── env.ts                   # Zod-validated environment variables
│   │   │   ├── plugins/
│   │   │   │   ├── db.plugin.ts                 # Drizzle ORM instance as Fastify plugin
│   │   │   │   ├── redis.plugin.ts              # ioredis as Fastify plugin
│   │   │   │   ├── minio.plugin.ts              # S3 client as Fastify plugin
│   │   │   │   └── metrics.plugin.ts            # prom-client setup
│   │   │   └── app.ts                           # App factory: registers all plugins + modules
│   │   ├── db/
│   │   │   ├── schema.ts                        # Drizzle table definitions (single source of truth)
│   │   │   ├── migrations/                      # drizzle-kit generated SQL migration files
│   │   │   └── seed.ts                          # Idempotent seed script
│   │   ├── Dockerfile
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── web/                              # React frontend
│       ├── src/
│       │   ├── features/
│       │   │   ├── auth/
│       │   │   │   ├── LoginPage.tsx
│       │   │   │   ├── RegisterPage.tsx
│       │   │   │   ├── auth.store.ts            # Zustand store: { token, user, login, logout }
│       │   │   │   └── ProtectedRoute.tsx       # Route guard: redirects if not authenticated
│       │   │   ├── account/
│       │   │   │   ├── AccountsPage.tsx
│       │   │   │   ├── AccountDetailPage.tsx
│       │   │   │   └── account.queries.ts       # TanStack Query hooks for accounts
│       │   │   ├── transactions/
│       │   │   │   ├── TransactionListPage.tsx
│       │   │   │   ├── TransactionDetailPage.tsx
│       │   │   │   ├── TransactionFilters.tsx
│       │   │   │   └── transactions.queries.ts
│       │   │   ├── disputes/
│       │   │   │   ├── DisputeListPage.tsx
│       │   │   │   ├── DisputeDetailPage.tsx
│       │   │   │   ├── RaiseDisputeForm.tsx
│       │   │   │   ├── DocumentUpload.tsx
│       │   │   │   ├── DisputeTimeline.tsx
│       │   │   │   └── disputes.queries.ts
│       │   │   ├── agent/
│       │   │   │   ├── AgentQueuePage.tsx
│       │   │   │   ├── AgentDisputeDetailPage.tsx
│       │   │   │   ├── ReviewDisputeForm.tsx
│       │   │   │   └── agent.queries.ts
│       │   │   └── notifications/
│       │   │       ├── NotificationList.tsx
│       │   │       ├── NotificationBell.tsx     # Header icon with unread count badge
│       │   │       ├── useSSENotifications.ts   # Hook: opens SSE connection, feeds query cache
│       │   │       └── notifications.queries.ts
│       │   ├── components/
│       │   │   ├── ui/                          # shadcn/ui components (copied in)
│       │   │   ├── layout/
│       │   │   │   ├── AppShell.tsx             # Main layout: sidebar + header + main
│       │   │   │   ├── Sidebar.tsx
│       │   │   │   └── Header.tsx
│       │   │   └── shared/
│       │   │       ├── DataTable.tsx            # Reusable paginated table
│       │   │       ├── StatusBadge.tsx          # Dispute status chip
│       │   │       └── ErrorBoundary.tsx
│       │   ├── lib/
│       │   │   ├── axios.ts                     # Axios instance with interceptors
│       │   │   └── query-client.ts              # TanStack Query client config
│       │   ├── hooks/
│       │   │   ├── useAuth.ts                   # Thin wrapper over auth Zustand store
│       │   │   └── useRoleGuard.ts              # Throws if user lacks required role
│       │   ├── router.tsx                       # React Router routes + role protection
│       │   └── main.tsx
│       ├── Dockerfile
│       ├── vite.config.ts
│       ├── tsconfig.json
│       └── package.json
├── packages/
│   └── shared/                           # Shared Zod schemas + TypeScript types
│       ├── src/
│       │   ├── schemas/
│       │   │   ├── auth.schemas.ts       # RegisterInput, LoginInput, etc.
│       │   │   ├── dispute.schemas.ts    # DisputeReason, DisputeStatus, CreateDisputeInput
│       │   │   ├── pagination.schemas.ts # CursorPaginationQuery, OffsetPaginationQuery, etc.
│       │   │   └── error.schemas.ts      # ProblemDetails shape
│       │   └── index.ts
│       ├── tsconfig.json
│       └── package.json
├── e2e/
│   ├── tests/
│   │   ├── customer.spec.ts              # Customer portal E2E flows
│   │   └── agent.spec.ts                 # Agent portal E2E flows
│   ├── fixtures/
│   │   └── test-users.ts                 # Shared demo credentials
│   └── playwright.config.ts
├── infra/
│   ├── grafana/
│   │   └── dashboards/
│   │       └── api.json                  # Pre-built Grafana dashboard (auto-imported)
│   ├── prometheus/
│   │   └── prometheus.yml                # Scrape config: targets api:3000/metrics every 15s
│   └── minio/
│       └── init.sh                       # Creates dispute-documents bucket on first start
├── docker-compose.yml                    # Development: all 7 services
├── docker-compose.prod.yml               # Production overrides
├── .github/
│   └── workflows/
│       └── ci.yml                        # GitHub Actions CI pipeline
├── SPECS.md                              # Functional specification (this project's law)
├── ARCHITECTURE.md                       # Architecture decisions (this file)
└── package.json                          # Monorepo root (npm workspaces)
```

---

## 5. Request Lifecycle

Every HTTP request flows through this exact chain:

```
Incoming Request
       │
       ▼
  Rate Limit           (@fastify/rate-limit — rejects with 429 if exceeded)
       │
       ▼
  Auth Guard           (preHandler: verifies JWT, attaches req.user = { sub, role, email })
       │
       ▼
  Role Guard           (preHandler: checks req.user.role against route's allowedRoles array)
       │
       ▼
  Zod Validation       (@fastify/type-provider-zod — validates body/params/query, rejects 422)
       │
       ▼
  Route Handler        (thin: calls service, returns result — no try/catch here)
       │
       ▼
  Response             (200/201/204 with typed body)
```

**Error path:** Any thrown `AppError` (from service layer) or unhandled error flows to the global error handler plugin, which formats it as RFC 7807 Problem Details and sends the appropriate HTTP status.

**Rule:** Route handlers never contain `try/catch`. Services throw typed `AppError` instances. The error handler is the single point of error serialisation.

---

## 6. Auth Strategy

### Access Token

| Property | Value |
|----------|-------|
| Format | JWT (signed with `JWT_SECRET`) |
| Lifetime | 15 minutes (`JWT_ACCESS_EXPIRY=15m`) |
| Payload | `{ sub: userId, role: Role, email: string, iat, exp }` |
| Client storage | Zustand store in memory — **never** `localStorage` or `sessionStorage` |
| Transport | `Authorization: Bearer {token}` header on every API request |

### Refresh Token

| Property | Value |
|----------|-------|
| Format | Cryptographically random opaque token (not JWT) |
| Lifetime | 7 days (`JWT_REFRESH_EXPIRY=7d`) |
| Client storage | `httpOnly`, `SameSite=Strict`, `Secure` cookie (browser manages automatically) |
| Server storage | Redis: `refresh:{token}` → `userId` (TTL matches token lifetime) |
| Rotation | Every use — old key deleted, new token issued |
| Revocation | Delete Redis key (instant, no waiting for expiry) |

### Silent Refresh Flow

```
1. Axios makes request → 401 Unauthorized
2. Axios interceptor catches 401
3. Interceptor calls POST /api/auth/refresh (cookie sent automatically)
4. Server validates cookie, rotates token, returns new accessToken
5. Interceptor stores new token in Zustand
6. Interceptor retries the original failed request with new token
7. If refresh also returns 401 → user is logged out, redirected to /login
```

### Route Protection

```typescript
// Backend: Fastify preHandler
fastify.addHook('preHandler', authGuard)      // Verifies JWT for all routes in plugin
fastify.addHook('preHandler', roleGuard(['AGENT', 'ADMIN']))  // Role check per route

// Frontend: React Router
<Route element={<ProtectedRoute allowedRoles={['CUSTOMER']} />}>
  <Route path="/disputes" element={<DisputeListPage />} />
</Route>
```

---

## 7. Database Schema (Drizzle)

### Enums

```typescript
// apps/api/db/schema.ts

export const roleEnum = pgEnum('role', ['CUSTOMER', 'AGENT', 'ADMIN']);
export const accountTypeEnum = pgEnum('account_type', ['CHEQUE', 'SAVINGS', 'CREDIT']);
export const transactionTypeEnum = pgEnum('transaction_type', ['DEBIT', 'CREDIT', 'TRANSFER']);
export const disputeReasonEnum = pgEnum('dispute_reason', [
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
]);
export const disputeStatusEnum = pgEnum('dispute_status', [
  'PENDING',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'RESOLVED',
  'REJECTED',
  'CANCELLED',
]);
```

### Tables

#### `users`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK, default `gen_random_uuid()` |
| `email` | varchar(255) | UNIQUE NOT NULL |
| `passwordHash` | text | NOT NULL |
| `name` | varchar(255) | NOT NULL |
| `role` | role enum | NOT NULL, default `CUSTOMER` |
| `createdAt` | timestamp | NOT NULL, default `now()` |
| `updatedAt` | timestamp | NOT NULL, default `now()` |

#### `accounts`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `userId` | uuid | FK → users(id) ON DELETE CASCADE |
| `accountNumber` | varchar(30) | UNIQUE NOT NULL |
| `balance` | numeric(15,2) | NOT NULL, default `0.00` |
| `currency` | varchar(3) | NOT NULL, default `ZAR` |
| `type` | account_type enum | NOT NULL |
| `status` | varchar(10) | NOT NULL, default `ACTIVE` (CHECK: ACTIVE/FROZEN) |
| `createdAt` | timestamp | NOT NULL, default `now()` |

#### `transactions`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `accountId` | uuid | FK → accounts(id) ON DELETE CASCADE |
| `amount` | numeric(15,2) | NOT NULL |
| `currency` | varchar(3) | NOT NULL, default `ZAR` |
| `merchant` | varchar(255) | NOT NULL |
| `category` | varchar(50) | NOT NULL |
| `type` | transaction_type enum | NOT NULL |
| `reference` | varchar(50) | UNIQUE NOT NULL |
| `date` | timestamp | NOT NULL |
| `description` | text | |
| `createdAt` | timestamp | NOT NULL, default `now()` |

Index: `(accountId, date DESC)` for fast paginated queries

#### `disputes`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `transactionId` | uuid | FK → transactions(id) |
| `userId` | uuid | FK → users(id) |
| `assignedTo` | uuid | FK → users(id), NULLABLE |
| `reason` | dispute_reason enum | NOT NULL |
| `status` | dispute_status enum | NOT NULL, default `PENDING` |
| `description` | text | NOT NULL |
| `agentNote` | text | NULLABLE |
| `createdAt` | timestamp | NOT NULL, default `now()` |
| `updatedAt` | timestamp | NOT NULL, default `now()` |

Partial unique index: `(transactionId) WHERE status NOT IN ('CANCELLED', 'RESOLVED', 'REJECTED')` — enforces one active dispute per transaction.

#### `dispute_history`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `disputeId` | uuid | FK → disputes(id) ON DELETE CASCADE |
| `actorId` | uuid | FK → users(id) |
| `fromStatus` | dispute_status enum | NOT NULL |
| `toStatus` | dispute_status enum | NOT NULL |
| `note` | text | NULLABLE |
| `timestamp` | timestamp | NOT NULL, default `now()` |

Index: `(disputeId, timestamp ASC)` for timeline queries

#### `dispute_documents`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `disputeId` | uuid | FK → disputes(id) ON DELETE CASCADE |
| `filename` | varchar(255) | NOT NULL (original filename) |
| `storagePath` | text | NOT NULL (`disputes/{disputeId}/{uuid}.{ext}`) |
| `mimeType` | varchar(100) | NOT NULL |
| `sizeBytes` | integer | NOT NULL |
| `uploadedBy` | uuid | FK → users(id) |
| `uploadedAt` | timestamp | NOT NULL, default `now()` |

#### `notifications`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK |
| `userId` | uuid | FK → users(id) ON DELETE CASCADE |
| `disputeId` | uuid | FK → disputes(id), NULLABLE |
| `title` | varchar(255) | NOT NULL |
| `body` | text | NOT NULL |
| `read` | boolean | NOT NULL, default `false` |
| `createdAt` | timestamp | NOT NULL, default `now()` |

Index: `(userId, read, createdAt DESC)` for unread-first queries

---

## 8. Dispute Status State Machine

The state machine is encapsulated in `apps/api/src/modules/disputes/disputes.state-machine.ts`. All transition logic lives here — no other file makes status decisions.

### Valid Transitions

| From Status | To Status | Actor | Action |
|-------------|-----------|-------|--------|
| `PENDING` | `UNDER_REVIEW` | AGENT | `assign` — agent self-assigns dispute |
| `PENDING` | `CANCELLED` | CUSTOMER | `cancel` — customer cancels before review begins |
| `UNDER_REVIEW` | `MORE_INFO_REQUESTED` | AGENT | `requestInfo` — agent needs supporting documents |
| `UNDER_REVIEW` | `RESOLVED` | AGENT | `approve` — agent resolves dispute in customer's favour |
| `UNDER_REVIEW` | `REJECTED` | AGENT | `reject` — agent rejects dispute |
| `MORE_INFO_REQUESTED` | `UNDER_REVIEW` | CUSTOMER | `uploadDocuments` — customer submits requested documents |

### Invalid Transition Handling

```typescript
// disputes.state-machine.ts
export function assertValidTransition(
  from: DisputeStatus,
  to: DisputeStatus,
  actorRole: Role
): void {
  const valid = VALID_TRANSITIONS.find(
    (t) => t.from === from && t.to === to && t.allowedRoles.includes(actorRole)
  );
  if (!valid) {
    throw new AppError(422, 'INVALID_TRANSITION', 
      `Transition from ${from} to ${to} is not permitted for role ${actorRole}`
    );
  }
}
```

### Terminal States

Disputes in `RESOLVED`, `REJECTED`, or `CANCELLED` are **terminal** — no further transitions are permitted. Any attempt returns `422`.

---

## 9. Pagination

Two pagination strategies are used depending on the data access pattern:

### 9.1 Cursor-based Pagination

**Used for:** Transactions feed, dispute history timeline.

**Why:** These are append-heavy, ordered lists. Cursor-based pagination is stable — inserting new records doesn't shift pages. Avoids the "skip N rows" performance problem on large datasets.

**Request params:**
```
GET /api/transactions?cursor=<lastItemId>&limit=20
```

**Response shape:**
```typescript
{
  data: Transaction[];
  nextCursor: string | null;  // ID of the last item in this page
  hasMore: boolean;
}
```

**Implementation:** `WHERE id > :cursor ORDER BY id LIMIT :limit + 1` — fetching one extra record to determine `hasMore`.

### 9.2 Offset-based Pagination

**Used for:** Agent queue, notification list, admin user lists.

**Why:** These are UI grids where users navigate to specific pages (page 2 of 10). Offset pagination is appropriate here because the data is relatively stable and users expect page numbers.

**Request params:**
```
GET /api/agent/queue?page=1&limit=20
```

**Response shape:**
```typescript
{
  data: QueueItem[];
  total: number;
  page: number;
  totalPages: number;
}
```

---

## 10. File Storage

### MinIO Configuration

| Property | Value |
|----------|-------|
| Bucket name | `dispute-documents` |
| Access policy | Private (no public access) |
| Object key pattern | `disputes/{disputeId}/{uuid}.{ext}` |
| Upload method | Streamed via `@fastify/multipart` |
| Download method | Presigned URL (15-minute TTL) |

### Upload Flow

```
Browser (multipart/form-data)
       │
       ▼
Fastify route handler
       │  @fastify/multipart yields a readable stream per file part
       ▼
documents.service.ts
       │  pipes stream directly to S3Client.PutObjectCommand
       ▼
MinIO (S3-compatible)
       │  stores object at disputes/{disputeId}/{uuid}.{ext}
       ▼
Insert dispute_documents row (storagePath, mimeType, sizeBytes)
```

The file data is **never held in memory** — the stream is piped from the HTTP request directly to MinIO.

### Download Flow

```
Client requests GET /api/disputes/:id/documents/:docId
       │
       ▼
documents.service.ts retrieves storagePath from dispute_documents
       │
       ▼
@aws-sdk/s3-request-presigner generates presigned GET URL (15 min TTL)
       │
       ▼
Returns { url: "https://minio:9000/dispute-documents/disputes/...?X-Amz-Signature=..." }
       │
       ▼
Client browser fetches file directly from MinIO using the URL
```

### Swapping to AWS S3

Change these env vars only — zero code changes required:
```
STORAGE_ENDPOINT=https://s3.amazonaws.com
STORAGE_ACCESS_KEY=<aws-access-key-id>
STORAGE_SECRET_KEY=<aws-secret-access-key>
STORAGE_BUCKET=your-production-bucket-name
STORAGE_REGION=af-south-1
```

---

## 11. Real-time Notifications (SSE)

Server-Sent Events (SSE) provide server-to-client push without WebSocket overhead.

### Why SSE over WebSocket

Notifications are **unidirectional** (server → client only). SSE is simpler, works over standard HTTP/1.1, is automatically reconnected by browsers, and doesn't require a separate protocol upgrade handshake.

### Architecture

```
Dispute status changes (agent action)
       │
       ▼
Event bus fires: DisputeStatusChanged { disputeId, userId, newStatus, note }
       │
       ▼
Notifications service: writes notification row to DB
       │
       ▼
SSE manager: looks up Redis key `sse:{userId}` → Set of active connectionIds
       │
       ▼
Pushes event to each active connection: data: { notificationId, title, body, createdAt }
       │
       ▼
Browser EventSource receives event, TanStack Query cache is invalidated
       │
       ▼
Notification bell badge increments without page refresh
```

### SSE Connection Registry

Redis key: `sse:{userId}` → Set of connection IDs (a user may have multiple browser tabs open).

On SSE connection open:
- Generate `connectionId`
- Add to `SADD sse:{userId} {connectionId}` (with TTL)
- Store in-process map: `connectionId → response object`

On SSE connection close (browser disconnects):
- Remove `SREM sse:{userId} {connectionId}`
- Delete from in-process map

Ping every 30 seconds: `data: {"type":"ping"}` — prevents idle connection timeout by proxies.

---

## 12. Observability

### 12.1 Logging (Pino)

Fastify's built-in Pino logger emits structured JSON on every request:

```json
{
  "level": "info",
  "time": 1700000000000,
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "method": "POST",
  "url": "/api/disputes",
  "statusCode": 201,
  "durationMs": 42,
  "userId": "uuid"
}
```

Log level controlled by `LOG_LEVEL` env var (default: `info`, set `debug` in development).

### 12.2 Metrics (prom-client)

Endpoint: `GET /metrics` — Prometheus text format.

| Metric | Type | Labels |
|--------|------|--------|
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status_code` |
| `http_requests_total` | Counter | `method`, `route`, `status_code` |
| `active_connections` | Gauge | — |

### 12.3 Prometheus

Configured in `infra/prometheus/prometheus.yml`:

```yaml
scrape_configs:
  - job_name: 'api'
    static_configs:
      - targets: ['api:3000']
    metrics_path: '/metrics'
    scrape_interval: 15s
```

### 12.4 Grafana

Pre-built dashboard JSON committed at `infra/grafana/dashboards/api.json`. Auto-imported on `docker compose up` via Grafana's provisioning mechanism — zero manual setup.

**Dashboard panels:**
- Request rate (requests/second by route)
- p50 / p95 / p99 latency (from histogram)
- Error rate (4xx/5xx as percentage)
- Active connections gauge
- Request volume over time (stacked by status code)

### 12.5 Health Check

`GET /health` — no authentication required. Called by load balancers and monitoring.

```json
// 200 OK — all services healthy
{ "status": "ok", "db": true, "redis": true, "minio": true }

// 503 Service Unavailable — one or more services failing
{ "status": "degraded", "db": true, "redis": false, "minio": true }
```

---

## 13. CI/CD Pipeline (GitHub Actions)

File: `.github/workflows/ci.yml`

**Triggers:**
- `push` to `main`
- `pull_request` targeting `main`

### Jobs

```yaml
jobs:
  typecheck:            # tsc --noEmit on apps/api and apps/web
  lint:                 # ESLint on apps/api and apps/web
  test-unit:            # Vitest unit tests (no external services needed)
  test-integration:     # Vitest + Supertest against real postgres:16 + redis:7
    services:
      postgres:
        image: postgres:16
        env: { POSTGRES_DB: test, POSTGRES_PASSWORD: test }
      redis:
        image: redis:7
  docker-build:         # docker build apps/api + apps/web (confirms images compile)
```

Jobs `typecheck`, `lint`, `test-unit`, and `docker-build` run in parallel. `test-integration` requires the service containers so it runs separately.

### On merge to `main`

```yaml
  docker-push:          # Builds and pushes to ghcr.io/{owner}/{repo}/api:latest
                        # and ghcr.io/{owner}/{repo}/web:latest
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
```

### No Other CI Tools

The only CI/CD tool is GitHub Actions. No Jenkins, CircleCI, Travis, or other systems.

---

## 14. Environment Variables

All environment variables are validated at startup in `apps/api/src/shared/config/env.ts` using Zod. The application **throws immediately** if any required variable is missing or invalid — no silent defaults for security-sensitive values.

```typescript
const envSchema = z.object({
  DATABASE_URL:          z.string().url(),
  REDIS_URL:             z.string().url(),
  JWT_SECRET:            z.string().min(32),
  JWT_REFRESH_SECRET:    z.string().min(32),
  JWT_ACCESS_EXPIRY:     z.string().default('15m'),
  JWT_REFRESH_EXPIRY:    z.string().default('7d'),
  STORAGE_ENDPOINT:      z.string().url().default('http://minio:9000'),
  STORAGE_ACCESS_KEY:    z.string().min(1),
  STORAGE_SECRET_KEY:    z.string().min(1),
  STORAGE_BUCKET:        z.string().default('dispute-documents'),
  STORAGE_REGION:        z.string().default('us-east-1'),
  CORS_ORIGIN:           z.string().url(),
  PORT:                  z.coerce.number().default(3000),
  NODE_ENV:              z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL:             z.enum(['fatal','error','warn','info','debug','trace']).default('info'),
  PROMETHEUS_ENABLED:    z.coerce.boolean().default(true),
  GRAFANA_ADMIN_PASSWORD: z.string().min(8),
});
```

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string (e.g. `postgresql://user:pass@postgres:5432/portal`) |
| `REDIS_URL` | Redis connection string (e.g. `redis://redis:6379`) |
| `JWT_SECRET` | Secret for signing access tokens (min 32 chars) |
| `JWT_REFRESH_SECRET` | Secret for signing refresh token verification (min 32 chars) |
| `JWT_ACCESS_EXPIRY` | Access token lifetime (default: `15m`) |
| `JWT_REFRESH_EXPIRY` | Refresh token lifetime (default: `7d`) |
| `STORAGE_ENDPOINT` | MinIO/S3 endpoint URL (default: `http://minio:9000`) |
| `STORAGE_ACCESS_KEY` | MinIO/S3 access key |
| `STORAGE_SECRET_KEY` | MinIO/S3 secret key |
| `STORAGE_BUCKET` | S3 bucket name (default: `dispute-documents`) |
| `STORAGE_REGION` | S3 region (default: `us-east-1` — MinIO ignores this) |
| `CORS_ORIGIN` | Allowed CORS origin (e.g. `http://localhost:5173`) |
| `PORT` | API server port (default: `3000`) |
| `NODE_ENV` | Environment: `development`, `test`, or `production` |
| `LOG_LEVEL` | Pino log level (default: `info`) |
| `PROMETHEUS_ENABLED` | Whether to expose `/metrics` (default: `true`) |
| `GRAFANA_ADMIN_PASSWORD` | Grafana admin user password (min 8 chars) |

---

## 15. Build & Run

### Prerequisites

- Docker Desktop 4.x with Docker Compose v2
- Node.js 20 LTS (for local development without Docker)
- Git

### Start Everything

```bash
git clone <repo-url>
cd transaction-dispute-portal
cp .env.example .env        # Edit secrets if desired (defaults work for local dev)
docker compose up --build
```

The seed script runs automatically on API startup. All demo data is ready immediately.

### Service URLs

| Service | URL | Notes |
|---------|-----|-------|
| **Frontend (React)** | http://localhost:5173 | Vite dev server with HMR |
| **API** | http://localhost:3000 | Fastify REST API |
| **OpenAPI Docs** | http://localhost:3000/docs | Swagger UI (interactive) |
| **Health Check** | http://localhost:3000/health | JSON health status |
| **Prometheus** | http://localhost:9090 | Metrics scraper UI |
| **Grafana** | http://localhost:3001 | Dashboard (admin / see `GRAFANA_ADMIN_PASSWORD`) |
| **MinIO Console** | http://localhost:9001 | Object storage UI |

### Demo Credentials

| Email | Password | Role |
|-------|----------|------|
| `customer@demo.com` | `Demo1234!` | CUSTOMER |
| `agent@demo.com` | `Demo1234!` | AGENT |
| `admin@demo.com` | `Demo1234!` | ADMIN |

### Running Tests

```bash
# Unit tests only (fast, no external services)
npm run test:unit -w apps/api

# Integration tests (requires postgres + redis running)
docker compose up postgres redis -d
npm run test:integration -w apps/api

# E2E tests (requires full stack)
docker compose up --build -d
npm run test:e2e -w e2e
```

### Database Migrations

```bash
# Generate a new migration from schema changes
npm run db:generate -w apps/api

# Apply pending migrations
npm run db:migrate -w apps/api

# Re-run seed (idempotent)
npm run db:seed -w apps/api
```

---

*End of ARCHITECTURE.md*
