# Production Deployment Guide

## How CI/CD works

```
push to any branch ──► CI (ci.yml)
                         typecheck → lint → unit-test → integration-test → docker-build
                                                                                    │
                                                                              e2e tests
                                                                                    │
                        (main only) ◄──────────────────────────────── docker-push to GHCR
                               │
                               ▼
                    deploy.yml (workflow_run, main only)
                    build + push to AWS ECR → deploy to ECS
```

- **CI** runs on every push and PR. All jobs must pass before images are pushed.
- **GHCR push** (`docker-push` job in ci.yml) runs on merge to main — no extra setup needed, uses `GITHUB_TOKEN`.
- **ECR + ECS deploy** (`deploy.yml`) triggers after CI succeeds on main — requires the secrets below.

---

## Required GitHub Secrets

Set these in **Settings → Secrets and variables → Actions**.

### For ECR + ECS deployment (`deploy.yml`)

| Secret | Description |
|--------|-------------|
| `AWS_DEPLOY_ROLE_ARN` | IAM role ARN with ECR push + ECS deploy permissions. Use OIDC — no access key needed. Example: `arn:aws:iam::123456789:role/github-actions-deploy` |
| `AWS_REGION` | AWS region, e.g. `us-east-1` |
| `ECR_API_REPO` | ECR repository name for the API image, e.g. `dispute-portal/api` |
| `ECR_WEB_REPO` | ECR repository name for the web image, e.g. `dispute-portal/web` |
| `ECS_CLUSTER` | ECS cluster name *(only if using Option A ECS deploy)* |
| `ECS_API_SERVICE` | ECS service name for the API *(Option A only)* |
| `ECS_WEB_SERVICE` | ECS service name for the web *(Option A only)* |
| `DEPLOY_WEBHOOK_URL` | Webhook URL for Render / Railway / Fly.io *(Option B only)* |

### For the running application

These are set in your ECS task definition or platform environment, not in GitHub Secrets:

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string (RDS recommended) |
| `REDIS_URL` | Redis connection string (ElastiCache recommended) |
| `JWT_SECRET` | 32+ char random secret |
| `JWT_REFRESH_SECRET` | 32+ char random secret (different from JWT_SECRET) |
| `AWS_ACCESS_KEY_ID` | AWS credentials for S3 (or use instance role — omit these) |
| `AWS_SECRET_ACCESS_KEY` | AWS credentials for S3 |
| `AWS_REGION` | AWS region for S3 |
| `S3_BUCKET` | S3 bucket name for document storage |
| `CORS_ORIGIN` | Frontend origin, e.g. `https://app.yourdomain.com` |
| `METRICS_TOKEN` | Secret token to protect `GET /metrics` |
| `NODE_ENV` | `production` |

---

## Setting up the IAM OIDC role (recommended — no long-lived keys)

```bash
# 1. Create the OIDC provider (once per AWS account)
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1

# 2. Create the trust policy
cat > trust-policy.json << EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringLike": { "token.actions.githubusercontent.com:sub": "repo:YOUR_ORG/YOUR_REPO:*" },
      "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" }
    }
  }]
}
EOF

# 3. Create the role
aws iam create-role --role-name github-actions-deploy --assume-role-policy-document file://trust-policy.json

# 4. Attach ECR + ECS permissions (scope down in production)
aws iam attach-role-policy --role-name github-actions-deploy \
  --policy-arn arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPowerUser
```

---

## Local development

The app runs entirely in Docker Compose for local dev:

```bash
cp .env.example .env   # edit as needed
docker compose up
```

API: http://localhost:3000  
Web: http://localhost:5173  
Grafana: http://localhost:3001 (admin / grafana_admin)
