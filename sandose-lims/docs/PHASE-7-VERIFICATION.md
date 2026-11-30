# Phase 7 — Verification Report

**Scope:** B2B franchise invoicing (GST + TDS), 7-year report archive (S3-compatible
with integrity checks), reporting reads off the primary via a read replica.
**Date:** 22 Nov 2026
**Result:** complete — 47 Playwright tests green, 150 backend assertions green, build clean.

---

## 1. B2B franchise invoicing

Two new pages of behaviour: a **billing run** screen and the **backend invoice service**.

### 1.1 Backend (`backend/src/invoicing/`)

| File | Role |
|---|---|
| `franchise-invoice.ts` | Pure calculation layer — financial year, numbering, GST split, totals, TDS, ageing, validation |
| `franchise-invoice-pdf.ts` | pdfkit A4 tax invoice + amount-in-words (Indian lakh/crore grouping) |
| `invoicing.service.ts` | Persistence, numbering inside `$transaction`, audit rows, ledger, PDF buffer |
| `invoicing.controller.ts` | 8 endpoints under `/invoicing/franchise*` |

Rules encoded (each one asserted in `test/invoicing.check.js`):

| Rule | Behaviour |
|---|---|
| SAC + rate | `999312`, GST 5% (`GST_RATE` env) |
| Place of supply | `placeOfSupply === LAB_STATE_CODE` → CGST + SGST (half each); otherwise IGST. **Never both.** |
| Half-paise | Odd-paise tax pushes the remainder onto SGST so `cgst + sgst === tax` exactly |
| Totals | Taxes summed **from the lines**, never recomputed on the aggregate; grand total rounded to the rupee with `roundOff` exposed |
| Numbering | `FI/<fy>/<centre>/<seq>`, zero-padded to 4, sequence allocated inside the transaction |
| Financial year | April–March (`2026-03-31` → `2025-26`, `2026-04-01` → `2026-27`) |
| Commission | `taxable × commissionPct`, TDS u/s **194H** at 5%, `netPayable = gross − tds` |
| Terms | Due date +15 days; ageing buckets Current / 1-30 / 31-60 / 60+ |

Prisma models added: `FranchiseInvoice`, `FranchiseInvoiceLine`. Seed now creates
three franchise referrers (`FR-2201/2202/2203`).

A sample rendered invoice is committed at `docs/sample-franchise-invoice.pdf`
(rendered to `docs/sample-franchise-invoice.png` for review).

### 1.2 Frontend — `/invoicing/franchise`

`src/features/business/FranchiseInvoicing.tsx` mirrors the backend arithmetic
exactly (same rounding, same split) because a screen that disagrees with the
invoice it prints is worse than no screen:

- franchise picker, billing period, place-of-supply selector
- editable charge lines with live taxable / GST / amount columns
- totals strip: taxable, CGST+SGST *or* IGST, round-off, invoice total
- commission settlement panel: earned → TDS 194H → net payable
- issue invoice (numbers it, toasts, prepends to the ledger), mark paid
- ledger with ageing + CSV/Excel export

Switching place of supply from `36` to `27` moves the tax from CGST/SGST to IGST
and is asserted end-to-end (IGST = ₹603 on ₹12,060 taxable).

---

## 2. Report archive — 7-year retention

### 2.1 Backend (`backend/src/archive/`)

| File | Role |
|---|---|
| `archive.core.ts` | Retention maths, key layout, SHA-256 integrity, purge boundaries, byte formatting |
| `sigv4.ts` | AWS Signature V4 — query presigning and header signing, `crypto` only |
| `archive.storage.ts` | `LocalArchiveDriver` (disk + HMAC links) and `S3ArchiveDriver` (presigned links, signed PUT/DELETE) |
| `archive.service.ts` | Archive / list / link / verify / summary / retention sweep, driver selection from env |
| `archive.controller.ts` | 9 endpoints under `/archive*` |

Decisions worth stating:

- **No `@aws-sdk/client-s3`.** Two operations (PUT one object, hand back a GET
  link) do not justify ~8 MB and dozens of transitive packages on a 512 MB
  container. The SigV4 implementation is unit-checked against an independent
  recomputation written from the AWS spec, so a signature mismatch cannot ship.
- **Retention is calendar-based, not `7 × 365` days.** `2024-02-29` → `2031-02-28`;
  the 31st never rolls into the next month.
- **Purge is dry-run by default.** Deleting a medical record should not be one
  scheduler typo away.
- **Links are short-lived (15 min default); objects never move.** S3 → presigned
  URL; local → HMAC token verified on `/archive/raw`.
- **Integrity on read.** SHA-256 is stored at write time and compared on verify,
  constant-time.

Prisma model added: `ReportArchive` (key, driver, bytes, sha256, retentionUntil,
lastVerifiedAt, status `Archived | Purged`).

### 2.2 Frontend — `/reports/archive`

`src/features/reports/ReportArchive.tsx`: archive KPI strip (count, size,
retention, expiring in 90 days), lab-no/patient search + centre filter, rows with
retention countdown, checksum chip, **Get link** (15-minute countdown pill, copy)
and **Verify** (recomputes a digest in the browser via `crypto.subtle`), plus a
dry-run retention sweep and CSV index export.

---

## 3. Reporting read replica

`backend/src/common/prisma-read.service.ts`:

- `resolveReadSource(env)` — pure decision: `replica` only when
  `DATABASE_REPLICA_URL` is set, non-blank, **different from `DATABASE_URL`**, and
  `READ_REPLICA_ENABLED !== "false"`.
- `PrismaReadService` builds a second `PrismaClient` against that URL, connects
  lazily, and silently falls back to the primary if the replica is unreachable —
  reporting must never take the API down.
- Read-only by convention: no writes are issued through it (Prisma has no
  cross-client transaction, so attempting a write would be a bug).
- `MisService` now reads through `this.prisma.client` for every aggregate;
  `GET /mis/read-source` reports source, configured flag and probe latency.
- The MIS header shows **Reads: read replica** or **Reads: primary** so nobody
  has to guess whether replica lag explains what they see.

---

## 4. Bug write-ups

### 4.1 `import path from 'path'` compiled to `undefined` at runtime

`archive.storage.ts` crashed with `TypeError: Cannot read properties of undefined
(reading 'resolve')` the moment the archive check ran — **after** `tsc` and
`nest build` had both passed. `tsconfig.json` sets `allowSyntheticDefaultImports`
but not `esModuleInterop`, so a default import of a CJS built-in compiles to
`path_1.default` while Node exposes the module namespace directly.

Fixed by using named imports (`import { dirname, resolve, sep } from 'path'`).
The lesson is the interesting part: type-check-clean says nothing about CJS
interop, and only executing the compiled output caught it.

### 4.2 The rupee sign printed as `¹` on the tax invoice

The first rendered invoice showed `¹3,150.00` and `Billing period 2026-10-01 ! 2026-10-31`.
pdfkit's built-in Helvetica has no `₹` or `→` glyph, so both degrade to whatever
the encoding table happens to hold. Fixed by printing `Rs` (valid on Indian
invoices, survives every viewer) and the word `to`.

Same pass caught a **wrapped invoice total** — `Rs 12,663.0` with the last digit
silently pushed to a second line. pdfkit wraps text that exceeds its `width`, so
the total band now gets `lineBreak: false` and 115 pt of room.

### 4.3 PWA precache assertion raced the worker swap

`e2e/pwa.spec.ts` passed alone and failed inside the full suite:
`expect(state.active).toBe(true)` received `false`, even though
`waitForControl()` had just seen an active, controlling worker. With
`registerType: "autoUpdate"`, `getRegistration()` can briefly return a
registration whose `active` worker **didn't exist yet** because the client is
re-subscribing to the freshly claimed one.

Fixed by polling instead of sampling: `expect.poll(...)` on `active.state ===
"activated"`, on `controlled`, and on precache coverage (Workbox can write the
last entries a tick after activation). No retries, no arbitrary sleeps.

### 4.4 Playwright strict-mode on a duplicated label

`getByLabel("Centre")` matched both the top-bar centre selector and the archive
filter. Scoped the assertion to `.filter-panel`. (Same class of failure as the
Phase 5 toast fix: assert the unique container, not the ambiguous string.)

---

## 5. Verification runs

```
# backend
cd backend && npm run build           → ok
npm run test:all                      → ALL PASS

  integrations.check.js   20
  westgard.check.js       25
  mllp.check.js            3
  invoicing.check.js      43
  archive.check.js        49
  replica.check.js        10
  ─────────────────────────────
  total                  150 assertions

# frontend
npx tsc --noEmit                      → clean
npm run build                         → 8.52 s
  index-BvCRFOfS.js   382.84 kB (106.66 gzip)
  charts-CTkp8g-9.js  418.62 kB (113.11 gzip)
  react-BIbPx9o_.js    49.13 kB ( 17.43 gzip)
  query-g5icVRlL.js    25.65 kB (  7.75 gzip)
  index-CzegRNnw.css   49.43 kB ( 11.34 gzip)
  PWA generateSW — precache 20 entries (919.59 KiB)

# browser
npx playwright test                   → 47 passed (1.3 m)
  23 smoke   (every route incl. the two new pages, console-error listener)
  13 flows   (7 Phase-5 + 6 Phase-7: GST split, numbering, recompute, link, verify, filter)
   3 PWA     (manifest · precache · offline deep link)
   8 visual  (6 Phase-6 + franchise-invoicing + report-archive)
```

Archive-signature evidence (the assertion that would otherwise only fail in
production against S3):

```
✅ signature matches an independent SigV4 implementation — 0e5e08aa51a2 vs 0e5e08aa51a2
✅ expiry capped at 7 days — 604800
✅ 29 Feb retention lands on 28 Feb, not 1 Mar — 2031-02-28
✅ token bound to the key
✅ driver refuses keys escaping the archive root
```

Invoice arithmetic evidence:

```
✅ cgst + sgst === tax on odd paise — 8.33+8.34 vs 16.67
✅ totals reconcile with line sum — 8757 vs 8757
✅ grand total = subTotal + roundOff
✅ inter-state → CGST and SGST are zero — 0/0
✅ TDS @5% on commission — 627.5
✅ words: lakh grouping — One Lakh Twenty Five Thousand Five Hundred Rupees Only
```

---

## 6. Configuration added

`backend/.env.example`:

```bash
LAB_GSTIN=                 LAB_STATE_CODE=36        GST_RATE=5
ARCHIVE_DRIVER=local       ARCHIVE_DIR=./var/archive  ARCHIVE_SECRET=...
ARCHIVE_S3_BUCKET=         ARCHIVE_S3_REGION=ap-south-1
ARCHIVE_S3_ENDPOINT=       ARCHIVE_S3_ACCESS_KEY_ID=  ARCHIVE_S3_SECRET_ACCESS_KEY=
DATABASE_REPLICA_URL=      READ_REPLICA_ENABLED=true
```

Switching the archive to S3 is a driver swap — no caller changes:
`ARCHIVE_DRIVER=s3` + bucket + credentials (works with AWS ap-south-1 or MinIO
via `ARCHIVE_S3_ENDPOINT`).

---

## 7. Counts after Phase 7

| Metric | Before | After |
|---|---|---|
| Frontend pages | 35 | **37** |
| Backend controllers | 13 | **15** |
| HTTP endpoints (route decorators) | 77 | **95** (+8 invoicing, +9 archive, +1 MIS) |
| Prisma models | 25 | **28** |
| Backend assertions | 48 | **150** |
| Playwright tests | 37 | **47** |

---

## 8. Remaining candidates (Phase 8)

1. **Scheduled archive job** — move the retention sweep out of an HTTP call into a
   cron (`@nestjs/schedule`) with a signed audit report per run.
2. **e-invoice / IRN integration** — GSTR-1 CSV exists; an IRP connector (NIC/ClearTax)
   would close the B2B e-invoicing requirement above ₹5 crore turnover.
3. **Franchise self-service billing portal** — franchises pulling their own
   statements and downloading invoice PDFs behind a scoped token.
4. **Load test** — k6 run of result entry + MIS against the replica to size the
   instance properly.
