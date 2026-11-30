# Phase 2 — Build Verification

Date: 22 Nov 2026 · Project: `sandose-lims/`

## ✅ Checks that passed

| Check | Command | Result |
|---|---|---|
| Frontend type-check | `npx tsc --noEmit` | 0 errors |
| Frontend production build | `npm run build` | ✅ 517 modules, 4 chunks, 6.1 s |
| Backend type-check | `npx tsc --noEmit -p tsconfig.json` | 0 errors |
| Backend build | `npm run build` (nest build) | ✅ |
| Prisma schema | `npx prisma validate` | ✅ valid |
| Prisma client | `npx prisma generate` | ✅ generated |
| API boot | `node dist/main.js` | ✅ all 9 modules initialised |
| Health endpoint | `GET /api/v1/health` | ✅ `{"status":"degraded","database":"unavailable"}` |
| Dev server | `GET localhost:5173` | ✅ HTTP 200 |

### Bundle split (was one 776 KB file)

```
dist/assets/react-*.js     49 KB   (17 KB gz)
dist/assets/query-*.js     26 KB    (8 KB gz)
dist/assets/charts-*.js   395 KB  (109 KB gz)   ← lazy-able later
dist/assets/index-*.js    304 KB   (86 KB gz)
dist/assets/index-*.css    47 KB   (11 KB gz)
```

## ⚠️ One thing not verified end-to-end

**No PostgreSQL in this sandbox** (no root, can't install). So:
- The API starts fine and reports `database: unavailable` via `/health`.
- `prisma migrate dev` and the seed were **not** run against a live DB.

On your machine, this closes it:

```bash
cd sandose-lims/backend
docker compose up -d          # Postgres 15 + Redis
npx prisma migrate dev --name init
npm run prisma:seed           # admin@lapetos.in / Admin@123
npm run start:dev
# then: GET http://localhost:3001/api/v1/health  → database: connected
```

The `PrismaService` was deliberately made **non-fatal** — a down database logs a warning instead of crashing the API, so health checks and deploys behave correctly.

## Phase 2 behaviour worth demoing

1. **Dashboard → "Core lab workflow"** — 4 live counters (orders, samples, awaiting validation, ready to dispatch).
2. **Patient Registration** — try a phone twice → duplicate detection; leave ABHA blank → "not linked".
3. **Lab Orders** — pick 3 tests + STAT → TAT due shortens to 12:00 PM; "Advance" walks the status flow.
4. **Sample Collection** — toggle barcode before/after collection.
5. **Result Entry** — enter TSH `9.5` → auto-flags **High** against range 0.35–4.94.
6. **Validation** — cannot dispatch until validated (enforced in UI *and* API).
7. **Dispatch** — send via WhatsApp → status becomes Dispatched, audited.

## Files added this phase

```
src/features/lab/Phase2Tools.tsx   6 workflow screens (~1 file, 520 lines)
src/lib/types.ts                   + PatientRecord, LabOrder, SampleRecord, ResultRecord
src/lib/mockData.ts                + initialPatients/Orders/Samples/Results, testCatalog
src/lib/api.ts                     + 8 workflow methods (mock + live)
src/pages/Dashboard.tsx            + lab workflow panel
src/index.css                      + 14 status badge styles
backend/src/patients/              module + service + controller (ABHA, dedupe)
backend/src/workflow/              module + service + controller (orders→dispatch, TAT)
backend/src/health.controller.ts   /health for ALB
backend/src/common/security.module.ts  @Global JWT (fixes guard injection)
backend/prisma/schema.prisma       + Result model, Visit status/TAT, sample→test link
```

## Known follow-ups before production

- PDF report rendering (Puppeteer → S3, signed URLs)
- HL7/ASTM analyzer listener (Phase 3)
- Unit tests for `WorkflowService` status transitions
- Rate limiting (`@nestjs/throttler`) on `/auth/login`
- RxJS `takeUntilDestroyed` pattern in React Query mutations → already fine, but add retry policy
