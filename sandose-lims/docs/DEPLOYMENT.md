# Deployment Guide — AWS Mumbai (ap-south-1)

> **Read `docs/PRODUCTION-READINESS.md` first.** It contains the go-live blockers
> (migration baseline, CI, backups, monitoring, DPDP/NABL paperwork), three deployment
> shapes with a recommendation — a single small VM is cheaper than this document's stack
> and is what we recommend at launch — plus the cost model (`docs/cost-model.html`).

## Why AWS Mumbai?
- **DPDP Act 2023:** Health data must stay in India. `ap-south-1` (Mumbai) is the closest region to Lucknow/UP — low latency.
- **NABL:** Audit logs + backups in-region.

## Architecture

```
User (Lucknow) → CloudFront → S3 (frontend static)
                              → ALB → ECS Fargate (NestJS API) → RDS PostgreSQL
                              → S3 (reports/consents, encrypted)

No Redis: docker-compose declares one, but nothing in the code uses it. Do not
provision ElastiCache — it is ~₹1,700–3,500/month for a cache that is never read.
```

## Steps

### 1. Frontend (static)
```bash
npm run build
# Upload dist/ to S3 + CloudFront
# Set env: VITE_API_URL=https://api.sandose.in/api/v1
```

### 2. Backend (Docker → ECS)
```bash
cd backend
docker build -t sandose-api .
# Push to ECR, deploy to ECS Fargate (2 tasks, 512 CPU / 1GB)
# Env: DATABASE_URL (RDS), JWT_SECRET (Secrets Manager), PORT=3001
```

### 3. Database (RDS PostgreSQL 15)
```bash
npx prisma migrate deploy
npm run prisma:seed
# Enable automated backups (7-day retention) + Multi-AZ
```

### 4. DNS + SSL
- `app.sandose.in` → CloudFront
- `api.sandose.in` → ALB (ACM certificate)

### 5. Integrations (Phase 3)
- **WhatsApp:** MSG91 / Interakt Business API → report PDF delivery
- **Payments:** Razorpay (UPI + cards) → webhooks to `/bills/receipts`
- **Analyzer:** HL7/ASTM listener (separate microservice, same VPC)
- **ABDM:** ABDM gateway sandbox → ABHA linkage

## On-premise alternative
If Lapetos prefers on-premise: run `docker compose up -d` on their lab server. Same images, no code change. Keep daily `pg_dump` to S3 backup.

## Go-live checklist
- [ ] JWT_SECRET rotated, MFA enabled for Admin
- [ ] RDS backups + restore tested
- [ ] Sentry + uptime monitoring
- [ ] Staff training (2 sessions/centre)
- [ ] 1-week parallel run with old LIMS
- [ ] NABL audit trail demo
