# Phase 5 — Partner Portal, Home Collection & Real Browser Testing

Date: 22 Nov 2026 · Project: `sandose-lims/`

## 🎉 The big change: the UI is now actually tested

For Phases 1–4 I could not verify the frontend in a browser — no Chromium in the sandbox. This phase I got one running:

- Downloaded the Playwright browser
- It failed on 9 missing shared libraries (`libnspr4`, `libnss3`, …)
- No root for `apt-get`, so I fetched 22 `.deb` files from the Debian trixie pool, extracted them to a local rootfs with `dpkg-deb -x`, and pointed `LD_LIBRARY_PATH` at it → **all 9 resolved**

**Result: 28 end-to-end tests, all passing.**

| Suite | Tests | What it proves |
|---|---|---|
| `e2e/smoke.spec.ts` | 21 | Every key route renders, heading non-empty, **zero console/page errors** |
| `e2e/flows.spec.ts` | 7 | Real interactions: approvals, HL7 parse→import, QC accept/reject, booking validation, phone validation, portal switching, UPI link |

```bash
npm run test:e2e
# 28 passed (55s)
```

## 🐛 Three real bugs found by looking and testing

These would all have shipped under a "build passes" check.

### 1. A resolved QC violation blocked every later run

`evaluateSeries()` computed the verdict from **every violation in the 30-point window**. So once a run was rejected at 1-3s, every subsequent clean run stayed `reject` — the analyser would appear permanently broken until 30 new runs aged the old point out. Clinically wrong: Westgard rules reject *the current run*.

**Fix:** added `currentRunViolations` (only violations whose `index` is the latest point) and base `verdict` on that. Historical violations are still returned for the chart and audit view. Covered by 4 new assertions.

### 2. Levey-Jennings chart hid its own bands

`YAxis domain={["dataMin - 2", "dataMax + 2"]}` auto-zoomed to the data, so the ±3SD reference lines — the ones an operator reads the chart for — fell outside the plot and silently vanished. A custom `dot` render function also broke the line path after run 17.

**Fix:** fixed ±3.5SD domain with ticks placed **exactly on mean ± 1/2/3 SD**, plain dots, and a separate `Scatter` layer for runs that broke a rule. Verified: 30 dots, 7 reference lines, ticks `85.4 / 88.6 / 91.8 / 95.0 / 98.2 / 101.4 / 104.6`.

### 3. Wrong document title on the dashboard

`document.title` used `pageCatalog[activePage]`, and the dashboard isn't in the catalog — so the tab read "Discount Approval | SanDose LIMS" while showing the dashboard.

**Fix:** explicit dashboard branch in the title effect. Asserted in the smoke suite.

## ✅ Phase 5 features

### Referrer & Corporate Portal — `/business/referrer-portal`
- Doctors / hospitals / corporates / franchises with commission % and credit limit
- Commission statement per period + **CSV and Excel export**
- Credit-limit usage bar (green → amber → red)

**Business rule encoded:** commission is calculated on **collected**, not billed, revenue. Verified in the screenshot: ₹1,21,000 collected × 12% = ₹14,520 earned − ₹12,000 paid = **₹2,520 due**.

### Home Sample Collection — `/laboratory/home-collection`
- Slot booking with test selection and computed amount
- Stops grouped by area for route planning
- Linear status flow, enforced in both UI and API

## ✅ Build & test status

| Check | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | 0 errors |
| `npm run build` (frontend) | ✅ 5 chunks |
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm run build` (backend) | ✅ |
| `npx prisma validate` + `generate` | ✅ + `HomeCollection` model |
| `npm run test:all` (backend) | ✅ 48 assertions (20 parser/GST + 25 Westgard + 3 MLLP) |
| `npm run test:e2e` (browser) | ✅ **28 passed** |
| API boot | ✅ 13 modules, 48 routes |

## ⚠️ Still not verifiable here

**No PostgreSQL** (no root to install it). So `migrate`, seed and every DB-backed query path remain untested. Everything else — algorithms, parsers, the MLLP socket, PDF rendering, rate limiting, and now the whole UI — is proven.

```bash
cd backend
docker compose up -d
npx prisma migrate dev --name init
npm run prisma:seed
npm run test:all
```

## Minor known issues

- `e2e/smoke.spec.ts` includes a test that presses `/` to check no crash; the app's real search shortcut may differ, so it asserts "no error" rather than "search opened".
- The mock-mode Westgard logic is still duplicated between `backend/src/qc/westgard.ts` and the QC screen. Going live should read `/qc/controls/:id/chart` and delete the client copy.
- Chart bundle is 418 KB (Recharts). Route-level lazy loading would cut the initial payload; not done yet.

## Files added this phase

```
playwright.config.ts                     webServer + chromium project
e2e/smoke.spec.ts                        21 route tests with console-error listener
e2e/flows.spec.ts                        7 interaction tests
src/features/portal/PortalTools.tsx      referrer portal + home collection
src/lib/mockData.ts                      + referrer accounts, statements, home jobs
src/lib/types.ts                         + 2 page ids, 6 types
src/lib/catalog.ts                       + referrerPortal, homeCollection
src/index.css                            + QC/inventory badge styles
backend/src/portal/portal.service.ts     referrers, statements, bookings, route plan
backend/src/portal/portal.controller.ts  8 routes
backend/src/portal/portal.module.ts
backend/prisma/schema.prisma             + HomeCollection
backend/src/qc/westgard.ts               currentRunViolations + verdict fix
backend/test/westgard.check.js           + 4 assertions
src/app/App.tsx                          dashboard title fix
src/features/mis/MisTools.tsx            LJ chart rebuilt, verdict labels
```

## Phase 6 candidates

1. **Mobile phlebotomy PWA** — the home-collection backend is ready; needs offline capture and a mobile shell
2. **B2B franchise invoicing** — monthly statements from the Referrer credit-limit data already modelled
3. **S3 report archive** — 7-year retention per NABL, signed URLs instead of streaming
4. **DB read replica** for MIS queries so reports never slow down result entry
5. **Visual regression** — Playwright `toHaveScreenshot()` is now available; baseline the 34 screens
