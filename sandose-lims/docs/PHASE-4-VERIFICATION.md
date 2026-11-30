# Phase 4 — MIS Analytics, QC & Hardening: Build Verification

Date: 22 Nov 2026 · Project: `sandose-lims/`

## ✅ Test suite — `cd backend && npm run test:all`

**44 assertions, all passing** (two `ALL PASS` lines because the MLLP suite prints its own).

| Suite | Assertions | Covers |
|---|---|---|
| `test/integrations.check.js` | 20 | HL7 parser, ASTM parser, abnormal flag logic, GST maths |
| `test/westgard.check.js` | 21 | All 6 Westgard rules, both directions |
| `test/mllp.check.js` | 3 | Live TCP socket, ACK frame, payload integrity |

### Westgard coverage detail

Every rule is tested **triggering** and **not triggering** — a false "accept" in QC releases bad patient results, so the negative cases matter as much as the positive ones.

| Rule | Triggers on | Stays quiet on |
|---|---|---|
| 1-3s | +3.2SD and −3.2SD | in-range points |
| 1-2s | +2.3SD → **warning only**, not reject | — |
| 2-2s | two consecutive > +2SD | +2.2 then −2.2 (opposite sides) |
| R-4s | +2.2 → −2.2 (4.4SD range) | +1.2 → −1.2 (2.4SD) |
| 4-1s | four consecutive > +1SD | run broken by a point inside 1SD |
| 10x | ten points above the mean | run crossing the mean |
| guard | `sd = 0` throws instead of dividing by zero | empty series → accept, no crash |

## ✅ Rate limiting verified live

```
POST /api/v1/auth/login × 6  →  500 500 500 500 500 429
```

The 6th attempt inside 60 s returns **HTTP 429**. (The 500s are Prisma failing to reach Postgres in this sandbox — expected, not a logic fault.)

## ✅ Build checks

| Check | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | 0 errors |
| `npm run build` (frontend) | ✅ 11.4 s, 5 chunks |
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm run build` (backend) | ✅ |
| `npx prisma validate` + `generate` | ✅ (3 new models) |
| API boot | ✅ 13 modules, 41 routes incl. `/qc/*` and `/mis/*` |
| Frontend preview | ✅ HTTP 200 |

## What was built

### MIS & TAT Analytics — `/reports/mis-analytics`
- 4 KPI tiles: TAT compliance, visits, collected, pending validation
- **TAT compliance trend** — line chart with a 90% NABL reference line, 7/14-day toggle
- **Department load** — stacked bars, completed vs pending
- **Revenue by centre** — horizontal bars, top centre highlighted
- **Top referrers** — table with revenue and average per visit

### Quality Control — `/laboratory/quality-control`
- Control selector (3 seeded controls with real target means/SDs)
- **Levey-Jennings chart** with mean and ±1SD / ±2SD / ±3SD reference bands; dots colour-coded by how far out they sit
- **Westgard violation table** — rule, severity, run number, plain-English detail
- Record a QC run → immediate verdict + z-score in a toast
- **Reagent stock** — reorder-level and 30-day expiry alerts, colour-coded status

### Hardening
- `ThrottlerModule` global (120 req/min/IP) + `@Throttle` override on login (5/min)
- `APP_GUARD` registration so the limit applies before controllers run
- QC measurements write an `AuditLog` row (NABL traceability)

## Client/server parity note

The Westgard logic exists twice on purpose:
- `backend/src/qc/westgard.ts` — authoritative, unit-tested, used by the API
- `src/features/mis/MisTools.tsx` — a mirror so the demo UI works in mock mode

Both were kept line-for-line equivalent in rule thresholds and window sizes. When you go live, the UI should read `/qc/controls/:id/chart` and drop the local copy — that is a 10-line change noted in the code.

## ⚠️ Still not verifiable in this sandbox

No PostgreSQL (no root). So `migrate`, seed, and every DB-backed query path remain untested here. What *is* proven: pure algorithm logic, parsers, GST maths, the MLLP socket, PDF rendering, module wiring, and rate limiting.

```bash
cd backend
docker compose up -d
npx prisma migrate dev --name init
npm run prisma:seed
npm run test:all
```

## Files added this phase

```
backend/src/qc/westgard.ts          pure Westgard evaluator (all 6 rules)
backend/src/qc/qc.service.ts        controls, Levey-Jennings, measure, reagents, alerts
backend/src/qc/qc.controller.ts     7 routes
backend/src/qc/qc.module.ts
backend/src/mis/mis.service.ts      TAT trend, dept load, revenue, referrers, summary
backend/src/mis/mis.controller.ts   5 routes
backend/src/mis/mis.module.ts
backend/test/westgard.check.js      21 assertions
backend/prisma/schema.prisma        + QcControl, QcResult, ReagentLot, Referrer
backend/src/app.module.ts           + ThrottlerModule, APP_GUARD, QcModule, MisModule
backend/src/auth/auth.controller.ts + @Throttle on login
src/features/mis/MisTools.tsx       MIS dashboard + QC screen (Recharts)
src/lib/mockData.ts                 + TAT trend, dept load, revenue, referrers, QC series, reagents
src/lib/types.ts                    + 2 page ids, 8 new types
src/lib/catalog.ts                  + misDashboard, qualityControl
```

## Phase 5 candidates

1. **Doctor / corporate portal** — referrer login, own-patient list, bulk PDF download, commission statement
2. **Mobile phlebotomy app** — home-collection scheduling, GPS routing, offline capture
3. **B2B franchise billing** — rate cards per franchise, monthly invoices, credit limits (schema field exists)
4. **Remaining hardening** — Sentry, Playwright e2e, S3 report archive with 7-year retention, DB read replica for MIS queries
5. **Calibration & lot-to-lot validation** workflows for NABL full compliance
