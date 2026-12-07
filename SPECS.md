# Transaction Dispute Portal — Functional Specification

> **Status:** Authoritative. All implementing agents read this file before writing a single line of code.
> **Last updated:** 2026-12-07

---

## 1. Project Overview

**Transaction Dispute Portal** is a production-grade, full-stack modulith application built for a Fullstack 2 promotion at a fintech company.

**Purpose:** Customers can view their bank accounts and transactions, then raise formal disputes against specific transactions. Agents and Admins work a review queue, progressing disputes through a defined state machine. The system is designed to handle the complete dispute lifecycle — from submission through evidence collection to resolution.

**Deployment model:** Single deployable unit (modulith) with one React frontend serving two distinct portals (Customer and Agent/Admin) based on the authenticated user's role.

---

## 2. User Roles

| Role | Description |
|------|-------------|
| `CUSTOMER` | Standard bank customer. Views their own accounts and transactions. Can raise disputes, cancel pending disputes, upload supporting documents when requested, and track dispute status. |
| `AGENT` | Bank dispute resolution staff. Works the dispute review queue. Can self-assign disputes and progress them through review (approve, reject, request more information). |
| `ADMIN` | Full superset of AGENT. Additionally manages users and has full audit log visibility across all accounts. |

**Access rules:**
- All DB queries for CUSTOMER-role users are **strictly scoped** to their own userId. Cross-account access returns `403 Forbidden`.
- AGENTs and ADMINs can read all disputes but cannot read customer account/transaction data beyond what appears in the dispute record.
- Role is embedded in the JWT payload (`role` claim) and enforced server-side on every protected endpoint.

---

## 3. Functional Requirements — Per Module

---

### 3.1 Auth Module

#### 3.1.1 Register

- `POST /api/auth/register`
- **Body:** `{ email: string, password: string, name: string }`
- Password rules (enforced via Zod, same schema shared with frontend):
  - Minimum 8 characters
  - At least 1 uppercase letter
  - At least 1 number
- Password stored as bcrypt hash (cost factor 12)
- Role defaults to `CUSTOMER` for all self-registered users
- `AGENT` and `ADMIN` roles are **seeded only** — not assignable via registration
- Returns `201` with `{ userId, email, role, name }`
- Duplicate email returns `409 Conflict` (RFC 7807 Problem Details)

#### 3.1.2 Login

- `POST /api/auth/login`
- **Body:** `{ email: string, password: string }`
- Returns:
  - `200` with `{ accessToken, user: { userId, email, role, name } }` in JSON body
  - Sets `httpOnly`, `SameSite=Strict`, `Secure` cookie named `refreshToken` (7-day TTL)
- Invalid credentials return `401 Unauthorized`

#### 3.1.3 Refresh

- `POST /api/auth/refresh`
- Reads `refreshToken` cookie
- Validates token exists in Redis (`refresh:{token}` → `userId`)
- **Rotates** the refresh token: deletes old Redis key, issues new opaque token, sets new cookie
- Returns `200` with new `{ accessToken }`
- Expired or missing cookie returns `401`

#### 3.1.4 Logout

- `POST /api/auth/logout`
- Requires valid refresh token cookie
- Deletes `refresh:{token}` key from Redis (immediate revocation)
- Clears the cookie
- Returns `204 No Content`

#### 3.1.5 Password & Token Rules

| Property | Value |
|----------|-------|
| Access token lifetime | 15 minutes |
| Refresh token lifetime | 7 days |
| Access token storage (client) | Zustand in-memory only (never localStorage) |
| Refresh token storage (client) | httpOnly cookie (browser manages automatically) |
| Refresh token storage (server) | Redis: `refresh:{token}` → `userId` |

---

### 3.2 Accounts Module

#### Data Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | Primary key |
| `userId` | UUID | FK → users |
| `accountNumber` | string | Generated, globally unique (e.g. `ZA-XXXX-XXXX-XXXX`) |
| `balance` | numeric(15,2) | In ZAR |
| `currency` | string | Always `ZAR` |
| `type` | enum | `CHEQUE`, `SAVINGS`, `CREDIT` |
| `status` | enum | `ACTIVE`, `FROZEN` |
| `createdAt` | timestamp | |

#### Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `GET` | `/api/accounts` | List all accounts belonging to the authenticated user | CUSTOMER |
| `GET` | `/api/accounts/:id` | Single account detail with recent transaction summary (last 5 transactions) | CUSTOMER |

**Scoping:** Server always appends `WHERE userId = req.user.sub` — a customer cannot access another customer's account even with a valid ID.

---

### 3.3 Transactions Module

#### Data Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | Primary key |
| `accountId` | UUID | FK → accounts |
| `amount` | numeric(15,2) | Positive value; type determines debit/credit semantics |
| `currency` | string | `ZAR` |
| `merchant` | string | Merchant or payee name |
| `category` | string | e.g. `FUEL`, `GROCERIES`, `RESTAURANT`, `SUBSCRIPTION` |
| `type` | enum | `DEBIT`, `CREDIT`, `TRANSFER` |
| `reference` | string | Unique reference number |
| `date` | timestamp | Transaction date |
| `description` | string | Free-text description |
| `createdAt` | timestamp | Record insertion time |

#### Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `GET` | `/api/transactions` | Paginated, filtered transaction list | CUSTOMER |
| `GET` | `/api/transactions/:id` | Single transaction detail | CUSTOMER |

#### Pagination — Cursor-based

- Query params: `cursor` (last item `id`), `limit` (default 20, max 100)
- Response: `{ data: Transaction[], nextCursor: string | null, hasMore: boolean }`

#### Filters (all optional, combinable)

| Param | Type | Description |
|-------|------|-------------|
| `accountId` | UUID | Filter by specific account |
| `type` | enum | `DEBIT`, `CREDIT`, `TRANSFER` |
| `dateFrom` | ISO 8601 date | Transactions on or after |
| `dateTo` | ISO 8601 date | Transactions on or before |
| `merchant` | string | Partial, case-insensitive match |
| `amountMin` | number | Minimum transaction amount |
| `amountMax` | number | Maximum transaction amount |
| `search` | string | Free-text search across `merchant` and `description` |

**Scoping:** Server always joins accounts and validates `accounts.userId = req.user.sub`.

---

### 3.4 Disputes Module

#### Data Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | Primary key |
| `transactionId` | UUID | FK → transactions |
| `userId` | UUID | FK → users (the customer who raised it) |
| `assignedTo` | UUID \| null | FK → users (the agent working it) |
| `reason` | enum | See reason enum below |
| `status` | enum | See status state machine |
| `description` | string | Customer's description of the dispute |
| `agentNote` | string \| null | Agent's last note (populated on REQUEST_INFO, APPROVE, REJECT) |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | Updated on every status change |

#### Reason Enum

| Value | Description |
|-------|-------------|
| `UNAUTHORISED_TRANSACTION` | Customer did not authorise the charge |
| `DUPLICATE_CHARGE` | Same transaction charged more than once |
| `INCORRECT_AMOUNT` | Amount differs from agreed/expected amount |
| `MERCHANT_NOT_RECOGNISED` | Customer does not recognise the merchant |
| `SERVICE_NOT_RECEIVED` | Goods/services paid for were not delivered |
| `OTHER` | None of the above (requires description) |

#### Status State Machine

```
PENDING ──────────────────────────────► CANCELLED  (customer action)
   │
   └─► UNDER_REVIEW ──────────────────► MORE_INFO_REQUESTED ─┐
            │                                                   │
            │                                                   │ (customer uploads docs)
            ├──────────────────────────► RESOLVED              │
            │                                                   └─► UNDER_REVIEW
            └──────────────────────────► REJECTED
```

**Valid transitions:**

| From | To | Actor | Trigger |
|------|----|-------|---------|
| `PENDING` | `UNDER_REVIEW` | AGENT | Agent self-assigns dispute |
| `PENDING` | `CANCELLED` | CUSTOMER | Customer cancels their own dispute |
| `UNDER_REVIEW` | `MORE_INFO_REQUESTED` | AGENT | Agent requests more info (with note) |
| `UNDER_REVIEW` | `RESOLVED` | AGENT | Agent approves dispute |
| `UNDER_REVIEW` | `REJECTED` | AGENT | Agent rejects dispute |
| `MORE_INFO_REQUESTED` | `UNDER_REVIEW` | CUSTOMER | Customer uploads supporting documents |

Any invalid transition **must** throw `AppError` with HTTP `422 Unprocessable Entity`.

**Uniqueness constraint:** At most one **active** dispute per transaction at any time. Active = status not in `[CANCELLED, RESOLVED, REJECTED]`. Attempting to raise a second active dispute returns `409 Conflict`.

#### Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `POST` | `/api/disputes` | Raise a new dispute | CUSTOMER |
| `GET` | `/api/disputes` | List own disputes (paginated) | CUSTOMER |
| `GET` | `/api/disputes/:id` | Dispute detail + full history timeline | CUSTOMER |
| `PATCH` | `/api/disputes/:id/cancel` | Cancel dispute (only if PENDING) | CUSTOMER |

**POST /api/disputes body:**
```json
{
  "transactionId": "uuid",
  "reason": "UNAUTHORISED_TRANSACTION",
  "description": "I did not make this purchase"
}
```

**GET /api/disputes — offset pagination:**
- Query params: `page` (default 1), `limit` (default 10, max 50), `status` (optional filter)
- Response: `{ data: Dispute[], total: number, page: number, totalPages: number }`

**GET /api/disputes/:id — includes full history timeline:**
```json
{
  "dispute": { ...disputeFields },
  "history": [
    {
      "id": "uuid",
      "disputeId": "uuid",
      "actor": { "userId": "uuid", "name": "string", "role": "AGENT" },
      "fromStatus": "PENDING",
      "toStatus": "UNDER_REVIEW",
      "note": "Assigned for review",
      "timestamp": "ISO 8601"
    }
  ],
  "documents": [ ...documentList ]
}
```

---

### 3.5 Documents Module

Document upload is triggered when an agent sets a dispute to `MORE_INFO_REQUESTED`.

#### Constraints

| Constraint | Value |
|-----------|-------|
| Max file size | 10 MB per file |
| Max files per dispute | 3 |
| Allowed MIME types | `application/pdf`, `image/jpeg`, `image/png`, `image/heic` |
| Storage backend | MinIO (S3-compatible) |
| Bucket | `dispute-documents` (private, no public access policy) |
| Object key pattern | `disputes/{disputeId}/{uuid}.{ext}` |

#### Upload Strategy

Files are **streamed** directly to MinIO via `@fastify/multipart` — the full file is **never buffered in memory**. This keeps memory usage bounded regardless of file size.

#### Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `POST` | `/api/disputes/:id/documents` | Upload 1–3 supporting documents (multipart/form-data) | CUSTOMER |
| `GET` | `/api/disputes/:id/documents` | List all documents for a dispute | CUSTOMER, AGENT, ADMIN |
| `GET` | `/api/disputes/:id/documents/:docId` | Returns presigned MinIO URL (15-min TTL) | CUSTOMER, AGENT, ADMIN |

**POST upload rules:**
- Dispute must be in `MORE_INFO_REQUESTED` status for uploads to be accepted
- Uploading to a dispute in any other status returns `409 Conflict`
- Uploading the third document automatically transitions dispute from `MORE_INFO_REQUESTED` → `UNDER_REVIEW` (triggers `dispute_history` entry and notification)
- Each upload saves a `dispute_documents` row with: `id`, `disputeId`, `filename` (original), `storagePath`, `mimeType`, `sizeBytes`, `uploadedAt`

**GET documents list response:**
```json
[
  {
    "id": "uuid",
    "filename": "bank_statement.pdf",
    "mimeType": "application/pdf",
    "sizeBytes": 204800,
    "uploadedAt": "ISO 8601"
  }
]
```

**GET single document:** Returns `{ url: "https://..." }` — a presigned URL the browser can use to download or display the file directly. URL expires in 15 minutes.

---

### 3.6 Agent Module

#### Queue

- `GET /api/agent/queue`
- Lists all **open** disputes: status in `[PENDING, UNDER_REVIEW, MORE_INFO_REQUESTED]`
- Offset pagination: `page`, `limit` (default 20, max 100)
- Filters: `status`, `reason`, `assignedTo` (UUID or `me` shorthand), `unassigned` (boolean)
- Each queue item includes:

```json
{
  "disputeId": "uuid",
  "customer": { "name": "string", "email": "string" },
  "transaction": { "amount": 1250.00, "merchant": "Shell Garage N1" },
  "reason": "UNAUTHORISED_TRANSACTION",
  "status": "PENDING",
  "daysOpen": 3,
  "assignedAgent": { "userId": "uuid", "name": "string" } | null
}
```

Response: `{ data: QueueItem[], total: number, page: number, totalPages: number }`

#### Assign

- `PATCH /api/agent/disputes/:id/assign`
- Sets `disputes.assignedTo = req.user.sub`
- Transitions status `PENDING → UNDER_REVIEW`
- Appends to `dispute_history`: `{ actor: agentId, fromStatus: PENDING, toStatus: UNDER_REVIEW, note: 'Assigned by agent', timestamp }`
- Returns updated dispute object
- Attempting to assign an already-assigned dispute returns `409 Conflict`

#### Review

- `PATCH /api/agent/disputes/:id/review`
- Dispute must be in `UNDER_REVIEW` status (enforced by state machine)
- **Body:**

```json
{
  "action": "APPROVE" | "REJECT" | "REQUEST_INFO",
  "note": "string (required for all actions)"
}
```

| Action | Resulting Status | Side Effects |
|--------|-----------------|--------------|
| `APPROVE` | `RESOLVED` | Notification to customer; history entry |
| `REJECT` | `REJECTED` | Notification to customer; history entry |
| `REQUEST_INFO` | `MORE_INFO_REQUESTED` | Stores note as `agentNote`; notification to customer with note text; history entry |

All three actions append to `dispute_history` and fire an in-app notification.

---

### 3.7 Notifications Module

#### In-App Notifications

A notification record is created in the `notifications` table on every dispute status change.

**Notification data model:**

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | PK |
| `userId` | UUID | Recipient (the customer or the agent, depending on context) |
| `disputeId` | UUID | Related dispute |
| `title` | string | Short summary (e.g. "Dispute update") |
| `body` | string | Full message |
| `read` | boolean | Default `false` |
| `createdAt` | timestamp | |

#### Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `GET` | `/api/notifications/stream` | SSE stream — push-based real-time events | Any authenticated |
| `GET` | `/api/notifications` | List user's notifications (unread first) | Any authenticated |
| `PATCH` | `/api/notifications/:id/read` | Mark a single notification as read | Any authenticated |

**SSE Stream (`GET /api/notifications/stream`):**
- Sets `Content-Type: text/event-stream`, disables buffering
- Keeps HTTP connection open indefinitely
- Pushes `data: { notificationId, title, body, createdAt }` events when new notifications arrive for the authenticated user
- Pings every 30 seconds to keep the connection alive (prevents proxy timeouts)
- On disconnect, removes connection from Redis registry

**GET /api/notifications:**
- Offset pagination: `page`, `limit`
- Sorted: unread first, then by `createdAt` descending
- Response: `{ data: Notification[], total, unreadCount, page, totalPages }`

#### Simulated Email

No real email is sent. When a notification is triggered, a structured log entry is emitted via Pino at `info` level:

```json
{
  "event": "email_simulated",
  "to": "customer@example.com",
  "subject": "Your dispute has been updated",
  "body": "Your dispute #XXXX has moved to MORE_INFO_REQUESTED...",
  "disputeId": "uuid",
  "timestamp": "ISO 8601"
}
```

---

## 4. Non-Functional Requirements

### 4.1 Error Handling

All error responses follow **RFC 7807 Problem Details** format:

```json
{
  "type": "https://portal.internal/errors/validation-error",
  "title": "Validation Error",
  "status": 422,
  "detail": "Password must contain at least one uppercase letter",
  "instance": "/api/auth/register",
  "requestId": "uuid"
}
```

A single global error handler at the Fastify application level catches all thrown errors. Route handlers **never** contain try/catch — services throw typed `AppError` instances instead.

### 4.2 Rate Limiting

| Scope | Limit |
|-------|-------|
| Public endpoints (unauthenticated) | 100 requests/minute per IP |
| Authenticated endpoints | 500 requests/minute per IP |

Backed by Redis (using `@fastify/rate-limit`). Exceeding limits returns `429 Too Many Requests` with `Retry-After` header.

### 4.3 Input Validation

- All request bodies, path params, and query params validated via **Zod** schemas
- Invalid input returns `422 Unprocessable Entity` with field-level error details
- Zod schemas are **shared** between backend and frontend via `packages/shared`
- `@fastify/type-provider-zod` wires Zod directly into Fastify's type system — route handlers receive typed, pre-validated inputs

### 4.4 Security

| Concern | Implementation |
|---------|---------------|
| Authentication | JWT Bearer token in `Authorization` header |
| Session refresh | httpOnly `SameSite=Strict` cookie |
| Password storage | bcrypt, cost factor 12 |
| Data scoping | All CUSTOMER queries include `WHERE userId = :userId` |
| CORS | Configured via `@fastify/cors`, allows configured `CORS_ORIGIN` only |
| File uploads | Never fully buffered in memory; streamed to MinIO |

### 4.5 Health Check

- `GET /health` — no authentication required
- Returns `200 OK` when all services are reachable:

```json
{
  "status": "ok",
  "db": true,
  "redis": true,
  "minio": true
}
```

- Returns `503 Service Unavailable` with `{ status: "degraded", ... }` if any service check fails

### 4.6 API Documentation

- `GET /docs` — Swagger UI (OpenAPI 3.1)
- Spec auto-generated from Zod schemas via `@fastify/swagger` + `@fastify/type-provider-zod`
- No manual YAML/JSON maintenance required

### 4.7 Logging

Pino structured JSON logging on every request (built into Fastify):

```json
{
  "requestId": "uuid",
  "method": "POST",
  "url": "/api/disputes",
  "statusCode": 201,
  "responseTime": 42,
  "userId": "uuid"
}
```

Log level controlled via `LOG_LEVEL` environment variable.

### 4.8 Metrics

- `GET /metrics` — Prometheus text format, no authentication (network-level protection via Docker)
- Metrics exposed:
  - `http_request_duration_seconds` histogram (labels: `method`, `route`, `statusCode`)
  - `http_requests_total` counter
  - `active_connections` gauge

---

## 5. Seed Data

Seed runs automatically on application startup (`apps/api/db/seed.ts`). It is **idempotent** — running it multiple times produces the same state.

### Demo Users

| Email | Password | Role | Account(s) | Transactions | Disputes |
|-------|----------|------|------------|-------------|---------|
| `customer@demo.com` | `Demo1234!` | CUSTOMER | 1 cheque account | 50 synthetic | 2 open (1 × PENDING, 1 × MORE_INFO_REQUESTED) |
| `agent@demo.com` | `Demo1234!` | AGENT | — | — | — |
| `admin@demo.com` | `Demo1234!` | ADMIN | — | — | — |

### Synthetic Transaction Categories

Transactions are distributed across the following categories, spanning the past 90 days:

| Category | Examples |
|----------|---------|
| `FUEL` | Shell, BP, Total, Engen |
| `GROCERIES` | Checkers, Pick n Pay, Woolworths Food, SPAR |
| `RESTAURANT` | McDonald's, Nando's, Steers, Wimpy |
| `ONLINE_RETAIL` | Takealot, Amazon, Superbalist |
| `SUBSCRIPTION` | Netflix, Spotify, DStv, Microsoft 365 |
| `ATM` | ATM Withdrawal (various branches) |
| `TRANSFER` | Account-to-account transfers |

Amounts vary realistically (R15 for coffee, R2 500 for groceries, etc.). Dates are randomly distributed over the past 90 days with a realistic daily count (0–8 transactions per day).

---

## 6. Testing Requirements

### 6.1 Unit Tests (Vitest)

- Located at: `apps/api/src/modules/**/*.test.ts`
- Database layer **fully mocked** — no real DB connections
- Coverage targets:
  - All service layer functions
  - All dispute state machine transitions (valid and invalid)
  - All Zod schema validations (valid input passes, invalid fails with correct error message)
  - Password hashing and JWT generation/verification utilities

### 6.2 Integration Tests (Supertest)

- Located at: `apps/api/src/modules/**/*.integration.test.ts`
- Runs against a **real PostgreSQL test database** (separate `TEST_DATABASE_URL`)
- Each test suite creates its own test data and cleans up after itself (transactions, not truncation, for speed)
- Coverage targets:
  - Every HTTP endpoint (happy path + major error paths)
  - Auth middleware (missing token, expired token, wrong role)
  - File upload endpoint (valid file, oversized file, wrong MIME type, too many files)
  - Pagination (cursor-based and offset-based)

### 6.3 E2E Tests (Playwright)

- Located at: `e2e/tests/`
- Runs against the full stack (api + web + postgres + redis + minio via docker compose)
- Screenshots captured at **375px** (mobile) and **1280px** (desktop) viewports for every major screen

**Customer flows:**
1. Register a new account
2. Log in and view account dashboard
3. Browse transaction list with filters
4. Raise a dispute on a transaction
5. View dispute status and history timeline
6. Upload supporting documents (when MORE_INFO_REQUESTED)
7. Cancel a pending dispute
8. Receive and view in-app notification

**Agent flows:**
1. Log in as agent
2. View dispute review queue
3. Filter queue by status/reason
4. Self-assign a dispute
5. Review and approve a dispute
6. Review and reject a dispute
7. Request more information (with a typed note)

### 6.4 CI

All test suites run on every push and pull request via **GitHub Actions** (see `ARCHITECTURE.md` §13 for pipeline details).

---

*End of SPECS.md*
