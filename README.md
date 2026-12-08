# Transaction Dispute Portal

> A production-grade full-stack modulith for end-to-end bank transaction dispute management.

![Build](https://img.shields.io/badge/build-passing-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)

---

## Overview

The **Transaction Dispute Portal** is a production-grade, full-stack web application built for a Fullstack promotion at a fintech company. It allows bank customers to view their accounts and transactions, raise formal disputes against specific transactions, and track those disputes through a defined resolution workflow. Agents and administrators work a centralised review queue, progressing disputes through approval, rejection, or additional evidence gathering.

The system is built as a **modulith** — a single deployable unit comprising a Fastify REST API and a React SPA, backed by PostgreSQL, Redis, and MinIO. Rather than decomposing into microservices prematurely, boundaries are enforced at the code level through seven distinct bounded modules (Auth, Accounts, Transactions, Disputes, Documents, Agent, Notifications) that communicate via a typed in-process event bus. This architecture delivers the organisational clarity of services without the operational overhead of a distributed system, which is the right fit for a team at this scale.

What makes this production-ready: Zod-validated environment variables that crash-fast on misconfiguration, RFC 7807 Problem Details error format throughout, bcrypt-12 password hashing, httpOnly cookie refresh tokens backed by Redis revocation, streaming file uploads (never buffered in memory), cursor-based pagination on transaction feeds, Prometheus metrics with a pre-built Grafana dashboard, and a full test suite spanning unit, integration, and Playwright E2E layers across both portals.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                        React Frontend (Vite 8)                       │
│         Customer Portal ◄────── role-based routing ──────► Agent/Admin Portal │
└──────────────────────┬───────────────────────────────────────────────┘
                       │  HTTP (REST + SSE)
┌──────────────────────▼───────────────────────────────────────────────┐
│                      Fastify API (Node.js 20)                        │
│                                                                      │
│  ┌────────┐ ┌──────────┐ ┌──────────────┐ ┌──────────┐ ┌─────────┐ │
│  │  Auth  │ │ Accounts │ │ Transactions │ │ Disputes │ │  Docs   │ │
│  └────────┘ └──────────┘ └──────────────┘ └──────────┘ └─────────┘ │
│  ┌─────────────┐  ┌───────────────┐                                  │
│  │    Agent    │  │ Notifications │        In-process event bus      │
│  └─────────────┘  └───────────────┘                                  │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                     Shared Kernel                             │   │
│  │   AppError · RFC7807 handler · Auth/Role guards · EventBus   │   │
│  └──────────────────────────────────────────────────────────────┘   │
└───────────┬────────────┬──────────────────┬──────────────────────────┘
            │            │                  │
     ┌──────▼───┐  ┌─────▼────┐     ┌──────▼──────┐
     │ Postgres │  │  Redis   │     │    MinIO    │
     │  :5432   │  │  :6379   │     │    :9000    │
     └──────────┘  └──────────┘     └─────────────┘
            │
     ┌──────▼───────────────────────┐
     │  Prometheus :9090            │
     │  Grafana    :3001            │
     └──────────────────────────────┘
```

**Docker Compose services:** `api`, `web`, `postgres`, `redis`, `minio`, `prometheus`, `grafana`

---

## Tech Stack

### Backend

| Technology | Version | Purpose |
|-----------|---------|---------|
| Node.js | 20 LTS | Runtime |
| TypeScript | 5.x (strict) | Type safety, `noImplicitAny`, `strictNullChecks` |
| Fastify | 5.x | HTTP framework, schema-first plugin architecture |
| Drizzle ORM | 0.44+ | SQL-first ORM, type-safe queries, drizzle-kit migrations |
| Zod | 4.x | Schema validation for requests, responses, and env vars |
| `@fastify/type-provider-zod` | 1.x | Wires Zod into Fastify's type system end-to-end |
| ioredis | 5.x | Redis client for refresh tokens, rate limits, SSE registry |
| `@aws-sdk/client-s3` | 3.x | MinIO file storage (S3-compatible, zero code change to swap) |
| prom-client | 15.x | Prometheus metrics exposition |
| bcryptjs | 3.x | Password hashing, cost factor 12 |
| Pino | 9.x | Structured JSON logging (built into Fastify) |

### Frontend

| Technology | Version | Purpose |
|-----------|---------|---------|
| React | 19.x | UI framework |
| Vite | 8.x | Build tool, sub-second HMR |
| TypeScript | 5.x (strict) | Type safety |
| TanStack Query | 5.x | Server state, caching, background refetch |
| React Router | 7.x | Client-side routing, role-based route guards |
| Zustand | 5.x | In-memory auth state (access token never in localStorage) |
| Tailwind CSS | 4.x | Utility-first styling |
| shadcn/ui | latest | Accessible component primitives (Radix UI) |
| React Hook Form + Zod | latest | Form validation using shared schemas from `packages/shared` |
| Axios | 1.x | HTTP client with 401-intercept silent refresh flow |

### Infrastructure

| Tool | Purpose |
|------|---------|
| Docker Compose | Local dev environment, all 7 services |
| Prometheus | Metrics scraper (polls `/metrics` every 15 s) |
| Grafana | Pre-built dashboard (request rate, latency p50/p95/p99, error rate) |

### Testing

| Tool | Purpose |
|------|---------|
| Vitest | Unit and integration tests |
| Supertest | HTTP-level integration tests against a real Fastify + PostgreSQL instance |
| Playwright | E2E tests at 375 px and 1280 px viewports |

---

## Quick Start

**Prerequisites:** Docker Desktop 4+, Node.js 20+, pnpm 9+

```bash
git clone <repo-url>
cd transaction-despute-portal

# Copy and edit environment variables
cp .env.example .env

# Start all services (builds images, runs migrations, seeds demo data)
docker compose up --build
```

The seed script runs automatically on API startup. All demo data is ready immediately.

```
# App available at:
# Frontend:   http://localhost:5173
# API:        http://localhost:3000
# API Docs:   http://localhost:3000/docs   (Swagger UI)
# Health:     http://localhost:3000/health
# Grafana:    http://localhost:3001        (admin / grafana_admin)
# MinIO:      http://localhost:9001        (minioadmin / minioadmin_secret)
# Prometheus: http://localhost:9090
```

---

## Demo Accounts

All demo accounts share the same password.

| Role | Email | Password |
|------|-------|----------|
| Customer | customer@demo.com | `Demo1234!` |
| Agent | agent@demo.com | `Demo1234!` |
| Admin | admin@demo.com | `Demo1234!` |

---

## Features

### Customer

- Register a new account and log in
- View all bank accounts (cheque, savings, credit) with balances
- Browse transactions with cursor-based pagination and full filter set (date range, amount range, merchant text search, category, type)
- Raise a dispute against any transaction with a reason and description
- View dispute status and full history timeline (status transitions with actor and note)
- Upload supporting documents (PDF, JPEG, PNG, HEIC — up to 3 files × 10 MB) when an agent requests more information
- Cancel a pending dispute before it enters review
- Receive real-time in-app notifications via SSE when dispute status changes

### Agent

- View the full dispute review queue with status/reason/assignment filters
- Self-assign a pending dispute (transitions it to `UNDER_REVIEW`)
- Approve a dispute in favour of the customer (`RESOLVED`)
- Reject a dispute with a mandatory note (`REJECTED`)
- Request additional information from the customer with a typed note (`MORE_INFO_REQUESTED`)

### Admin

- Full superset of Agent capabilities
- Complete audit log visibility across all accounts and disputes
- User management

---

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `POST` | `/api/auth/register` | Public | Register a new customer account |
| `POST` | `/api/auth/login` | Public | Login; returns access token + sets refresh cookie |
| `POST` | `/api/auth/refresh` | Cookie | Rotate refresh token; returns new access token |
| `POST` | `/api/auth/logout` | Cookie | Revoke refresh token; clear cookie |
| `GET` | `/api/accounts` | CUSTOMER | List authenticated user's accounts |
| `GET` | `/api/accounts/:id` | CUSTOMER | Account detail + last 5 transactions |
| `GET` | `/api/transactions` | CUSTOMER | Paginated, filtered transaction list (cursor-based) |
| `GET` | `/api/transactions/:id` | CUSTOMER | Single transaction detail |
| `POST` | `/api/disputes` | CUSTOMER | Raise a new dispute |
| `GET` | `/api/disputes` | CUSTOMER | List own disputes (offset pagination) |
| `GET` | `/api/disputes/:id` | CUSTOMER | Dispute detail + history timeline + documents |
| `PATCH` | `/api/disputes/:id/cancel` | CUSTOMER | Cancel a pending dispute |
| `POST` | `/api/disputes/:id/documents` | CUSTOMER | Upload 1–3 supporting documents (multipart) |
| `GET` | `/api/disputes/:id/documents` | CUSTOMER/AGENT/ADMIN | List documents for a dispute |
| `GET` | `/api/disputes/:id/documents/:docId` | CUSTOMER/AGENT/ADMIN | Presigned download URL (15-min TTL) |
| `GET` | `/api/agent/queue` | AGENT/ADMIN | Dispute review queue (offset pagination + filters) |
| `PATCH` | `/api/agent/disputes/:id/assign` | AGENT/ADMIN | Self-assign a dispute |
| `PATCH` | `/api/agent/disputes/:id/review` | AGENT/ADMIN | Approve / reject / request info |
| `GET` | `/api/notifications/stream` | Authenticated | SSE push stream for real-time notifications |
| `GET` | `/api/notifications` | Authenticated | List notifications (unread first) |
| `PATCH` | `/api/notifications/:id/read` | Authenticated | Mark notification as read |
| `GET` | `/health` | Public | Health check: `{ status, db, redis, minio }` |
| `GET` | `/metrics` | Public (network-gated) | Prometheus metrics |
| `GET` | `/docs` | Public | Swagger UI (OpenAPI 3.1, auto-generated) |

---

## Security

| Concern | Implementation |
|---------|---------------|
| Authentication | JWT Bearer token in `Authorization` header; 15-minute access token lifetime |
| Session refresh | httpOnly `SameSite=Strict` `Secure` cookie; 7-day opaque refresh token |
| Token revocation | Redis `refresh:{token}` → `userId`; delete key on logout (instant revocation) |
| Token rotation | Every refresh call deletes the old Redis key and issues a new opaque token |
| Access token storage | Zustand in-memory only — never `localStorage` or `sessionStorage` |
| Password storage | bcrypt, cost factor 12 |
| Data scoping | All CUSTOMER queries include `WHERE userId = :userId`; cross-account access returns `403` |
| Role enforcement | RBAC `preHandler` guards on every protected route; role embedded in JWT payload |
| Input validation | Zod on all request bodies, path params, and query params; invalid input returns `422` |
| Shared schemas | `packages/shared` exports Zod schemas used by both API and frontend — single source of truth, no drift |
| File uploads | Streamed directly to MinIO via `@fastify/multipart`; never buffered in memory |
| Object storage | Private MinIO bucket; files served via presigned URLs with 15-minute TTL |
| Error format | RFC 7807 Problem Details on every error response |
| CORS | `@fastify/cors` restricts to `CORS_ORIGIN` environment variable |
| Rate limiting | Redis-backed; 100 req/min unauthenticated, 500 req/min authenticated; returns `429` with `Retry-After` |

---

## Running Tests

```bash
# Unit tests (no external services needed — DB fully mocked)
pnpm --filter @tdp/api test

# Integration tests (requires Docker — spins up real Postgres + Redis)
pnpm --filter @tdp/api test:integration

# E2E tests (requires the full stack running)
docker compose up --build -d
pnpm --filter e2e test
```

---

## Observability

### Prometheus

Metrics exposed at `GET :3000/metrics` in Prometheus text format. Scraped automatically every 15 s by the `prometheus` Docker Compose service.

| Metric | Type | Labels |
|--------|------|--------|
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status_code` |
| `http_requests_total` | Counter | `method`, `route`, `status_code` |
| `active_connections` | Gauge | — |

### Grafana

Navigate to [http://localhost:3001](http://localhost:3001) (`admin` / value of `GRAFANA_ADMIN_PASSWORD`).

The dashboard is automatically provisioned from `infra/grafana/dashboards/api.json` on first start — no manual import needed. Panels include request rate, p50/p95/p99 latency, error rate, active connections, and request volume by status code.

---

## Production Deployment

### Swapping MinIO for AWS S3

Zero code changes required. Update these three environment variables:

```bash
STORAGE_ENDPOINT=https://s3.amazonaws.com
STORAGE_ACCESS_KEY=<aws-access-key-id>
STORAGE_SECRET_KEY=<aws-secret-access-key>
# Optional overrides:
STORAGE_BUCKET=your-production-bucket-name
STORAGE_REGION=af-south-1
```

The API uses the official AWS SDK (`@aws-sdk/client-s3`) which is S3-compatible with MinIO.

### Required Environment Variables

The following variables have no defaults and **must** be set in production:

| Variable | Requirement |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | Min 32 characters — use a cryptographically random value |
| `JWT_REFRESH_SECRET` | Min 32 characters — use a different value from `JWT_SECRET` |
| `STORAGE_ACCESS_KEY` | MinIO / AWS access key |
| `STORAGE_SECRET_KEY` | MinIO / AWS secret key |
| `CORS_ORIGIN` | Exact origin of your frontend deployment (e.g. `https://portal.example.com`) |
| `GRAFANA_ADMIN_PASSWORD` | Min 8 characters |

All other variables have safe defaults (see `.env.example`). Set `NODE_ENV=production` to enable production logging and security behaviour.

### Docker images

Each service has its own multi-stage Dockerfile:

- `apps/api/Dockerfile` — builds TypeScript, produces a minimal `node:20-alpine` image
- `apps/web/Dockerfile` — builds with Vite, serves via `nginx:alpine` with SPA routing

A combined root `Dockerfile` is also provided for single-command builds (see file for details).

Images are pushed to `ghcr.io` on merge to `main` via the GitHub Actions CI pipeline (`.github/workflows/ci.yml`).

---

## Project Structure

```
transaction-despute-portal/
├── apps/
│   ├── api/          # Fastify backend (Node.js 20, TypeScript strict)
│   └── web/          # React 19 SPA (Vite 8, TypeScript strict)
├── packages/
│   └── shared/       # Shared Zod schemas + TypeScript types
├── e2e/              # Playwright E2E tests
├── infra/
│   ├── grafana/      # Pre-built dashboard + provisioning config
│   ├── prometheus/   # Scrape config
│   └── minio/        # Bucket init script
├── docker-compose.yml
├── Dockerfile        # Combined multi-stage build (API + web)
├── nginx.conf        # nginx SPA routing config
└── .env.example      # All required environment variables with comments
```

---

## License

Internal. For Nisa Finance Fullstack promotion review only.
