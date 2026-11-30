# SanDose LIMS — Lapetos Healthcare

Production-ready Laboratory Information Management System (Admin Workspace + Core Lab + Billing + Reports).

**Stack:** React 19 + Vite + Tailwind 4 (frontend) · NestJS + PostgreSQL + Prisma (backend) · AWS Mumbai (data residency)

---

## Quick start (frontend only — demo mode, no backend needed)

```bash
cd sandose-lims
npm install
npm run dev        # http://localhost:5173
```

The app runs fully in **mock mode** out of the box — all 28 pages work with sample data. Set `VITE_API_URL` to go live (see below).

## Full stack (frontend + backend + DB)

Works the same on **macOS** and on a **Windows desktop / lab PC**. Same code, same
`.env` keys — only the database install and the shell syntax differ.

| | macOS | Windows desktop |
|---|---|---|
| Node | 20 LTS (`brew install node@20`) | 20 LTS (MSI from nodejs.org) |
| PostgreSQL | `brew install postgresql@16` (no Docker) | Docker Desktop, or the PostgreSQL 16 installer |
| Shell | Terminal (bash/zsh) | PowerShell |
| Bridge folder | `~/lis-bridge/Result` | `C:\lis-bridge\Result` |

### macOS — Option A: Postgres without Docker (use this if OrbStack/Docker is not usable)

```bash
brew install postgresql@16      # once per Mac
cd backend

# project-local cluster on port 5433 — no system service, data stays in backend/var
PG=/opt/homebrew/opt/postgresql@16/bin
mkdir -p var
$PG/initdb -D var/pgdata -U postgres --auth=trust --encoding=UTF8 --locale=C
$PG/pg_ctl -D var/pgdata -o "-p 5433 -k /tmp -c listen_addresses=127.0.0.1" -l var/pg.log start
$PG/createdb -h 127.0.0.1 -p 5433 -U postgres sandose

# 1. Configure
cp .env.example .env    # set DATABASE_URL + a 32-char JWT_SECRET
#   DATABASE_URL="postgresql://postgres@127.0.0.1:5433/sandose?schema=public"

# 2. Migrate + seed (17 CHEM tests for the CX400 + ranges + admin user)
npm install
npx prisma migrate deploy
npm run prisma:seed     # admin@lapetos.in / Admin@123

# later: stop the database with
$PG/pg_ctl -D var/pgdata stop -m fast
```

### macOS — Option B: Docker

```bash
cd backend && cp .env.example .env && docker compose up -d db
npm install && npx prisma migrate deploy && npm run prisma:seed
```

### Windows desktop — Option A: Docker Desktop (recommended)

Install Docker Desktop, then in **PowerShell**:

```powershell
cd backend
copy .env.example .env
docker compose up -d db
npm install
npx prisma migrate deploy
npm run prisma:seed
```

Edit `backend\.env` (Notepad works) and set at least:

```ini
DATABASE_URL="postgresql://sandose:password@localhost:5432/sandose_lims?schema=public"
JWT_SECRET="<32+ random characters>"
PORT=3001
FRONTEND_URL="http://localhost:5173"
```

### Windows desktop — Option B: PostgreSQL installer (no Docker)

1. Install **PostgreSQL 16** from the EDB installer. Keep port `5432`, remember the
   `postgres` password.
2. Create the database:
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres sandose
   ```
3. In `backend\.env` point at it:
   ```ini
   DATABASE_URL="postgresql://postgres:<password>@127.0.0.1:5432/sandose?schema=public"
   ```
4. Migrate and seed:
   ```powershell
   cd backend
   npm install
   npx prisma migrate deploy
   npm run prisma:seed
   ```

> Windows paths in `.env` must be single-quoted (`BRIDGE_RESULT_DIR='C:\lis-bridge\Result'`)
> so backslashes are not read as escapes. The same applies to UNC shares
> (`'\\LABPC\lis-bridge\Result'`).

### Start the two servers

**macOS (bash):**

```bash
# backend
cd backend && npm run start:dev      # http://localhost:3001/api/v1

# frontend, new terminal, from the project root
echo 'VITE_API_URL=http://localhost:3001/api/v1' > .env
npm run dev                          # http://localhost:5173
```

**Windows desktop (PowerShell):**

```powershell
# backend
cd backend
npm run start:dev                    # http://localhost:3001/api/v1

# frontend, second window, from the project root
Set-Content .env 'VITE_API_URL=http://127.0.0.1:3001/api/v1'
npm install
npm run dev                          # http://localhost:5173
```

Check the API is actually up (either OS): `GET http://127.0.0.1:3001/api/v1/ready`
should answer `{"status":"ready"}`; `503` means the database is not reachable.

If the browser blocks the login call, the API's `FRONTEND_URL` must equal the dev
server origin (`http://localhost:5173` by default) — CORS rejects anything else.

If port 3001 is already taken (some editors answer `426 Upgrade Required` there),
start the API on another port and point `VITE_API_URL` at it — macOS:
`PORT=3010 npm run start:dev`, Windows PowerShell: `$env:PORT=3010; npm run start:dev`.

With `VITE_API_URL` set the app is in **live mode**: it opens on a sign-in screen and
keeps the JWT in `localStorage`, so every API call (bridge card included) is
authenticated. Sign in with the seeded admin (`admin@lapetos.in` / `Admin@123`).
A 401 from any request clears the session and returns you to that screen.

In live mode the patient list, order list, registration form (→ `POST /patients`),
order form (real test master → `POST /workflow/orders`), the bridge card, and the
result screens (review → validate → dispatch, PDF report) read and write the API.
Sample collection still renders seeded demo data.

The bridge card also warns when imported results could not be linked to a sample
— the sample ID typed on the analyser did not match the LIMS lab number/barcode —
and lists those lab numbers so the mistake is visible instead of silent.

A report PDF is only produced once results are **validated**: the endpoint rejects
unvalidated labs with HTTP 400, and the PDF prints validated/dispatched rows only.

## Real machine data (ASTIRA CX400 via lis-bridge)

The analyser is not read by the API directly: `lis-bridge.exe` on the lab PC talks
serial/TCP to the machine and appends one line per test to `Result/YYYYMMDD_.txt`;
the backend imports those lines into `Results` and `AnalyzerMessage`.

```ini
# backend/.env — point at the folder the bridge writes (UNC share works too)
BRIDGE_ENABLED=true
BRIDGE_RESULT_DIR='C:\lis-bridge\Result'
BRIDGE_POLL_MS=5000
BRIDGE_STATE_FILE=./var/bridge-state.json
BRIDGE_MAP_FILE=./var/bridge-map.json
BRIDGE_UNKNOWN_TESTS=skip          # create = pilot only
```

On Windows the API and the bridge usually live on the same lab PC: allow the
bridge ports once (`netsh advfirewall firewall add rule name="LIS Bridge 5500"
dir=in action=allow protocol=TCP localport=5500`), keep `DataLog/` for diagnostics,
and give the API service account read access to `C:\lis-bridge\Result`. On macOS a
local test run can simply write to `~/lis-bridge/Result`.

Then in the UI: **Integrations → ASTM bridge** shows the last scan, imported /
duplicate / skipped counts and every unmapped machine parameter — pick a test and
press **Map**, no file editing. Full checklist, formats, mapping rules and
troubleshooting: [`docs/BRIDGE.md`](docs/BRIDGE.md). Step-by-step for a fresh
machine (macOS test box or Windows lab PC, Medonic M51 + Meglumi X3):
[`docs/BRIDGE-SETUP-GUIDE.md`](docs/BRIDGE-SETUP-GUIDE.md). Going to a hospital to
connect machines by hand? Take [`docs/MACHINE-FIELD-GUIDE.md`](docs/MACHINE-FIELD-GUIDE.md)
— cables, per-family serial defaults, the ten-minute procedure and a fill-in
record sheet.

Verify the path before the machine arrives:

```bash
cd backend
npm run test:bridge          # parser + ingest, in-memory, no DB
npm run test:bridge:e2e      # live API + Postgres + a bridge-shaped file
npm run test:bridge:smoke    # headless Chrome: sign-in, card, scan, mapping, orders
```

## Project structure

```
sandose-lims/
  src/
    app/App.tsx              → Router + layout + all page wiring
    pages/Dashboard.tsx      → KPI dashboard (new)
    features/
      lab/Phase2Tools.tsx    → Phase 2: registration → dispatch (6 screens)
      integrations/          → Phase 3: analyzer inbox + integrations hub
      approvals/             → Discount Approval + drawers/dialogs
      billing/               → Discount/Refund after bill, Cancel Receipt, Revert
      reports/               → 8 reports with charts + CSV/Excel export
      masters/               → Payment Mode, Consent, Histo, Membership
      lab/                   → Sample Status, Barcode
      admin/                 → Transfer Ranges, Auto-Approve, Consent Download
    lib/                     → types, catalog, mockData, api client, export, format
    hooks/useAuth.tsx        → Auth context (JWT-ready)
    components/ui.tsx        → Icon, Field, StatusBadge, EmptyState
  backend/
    src/                     → NestJS modules (auth, patients, workflow, approvals, billing,
                               reports, masters, lab, integrations) + /health
    src/integrations/        → HL7 + ASTM parsers, MLLP listener, WhatsApp, Razorpay,
                               ABDM, GST, report PDF
    src/qc/                  → westgard.ts (pure rules), QC service, reagent stock
    src/mis/                 → TAT trend, dept load, revenue, referrer performance
    src/portal/              → referrers, commission statements, home collection
    test/                    → integrations, mllp, westgard check scripts
    prisma/schema.prisma     → Full PostgreSQL schema (20+ tables)
    docker-compose.yml       → Postgres + Redis + API
  e2e/                       → Playwright smoke + interaction suites
  docs/
    API.md                   → API reference
    DEPLOYMENT.md            → AWS Mumbai deployment guide
```

## What's new vs your original upload

| Before | Now |
|---|---|
| 1 file `App.tsx` (1,918 lines) | 15+ modular files, one per feature |
| No router (manual history) | React Router v7 with real URLs (`/administrator/discount-approval`) |
| Mock data inline | `lib/mockData.ts` + `lib/api.ts` (mock ↔ live switch) |
| CSV only | CSV + Excel (.xls) export |
| No charts | Recharts bar charts on every report |
| No dashboard | New KPI Dashboard at `/` |
| No auth | Auth context + JWT-ready (backend included) |
| No backend | Full NestJS backend + Prisma schema + Docker |
| No core lab flow | Phase 2: Patient → Order → Sample → Result → Validate → Dispatch |
| Single 776 KB bundle | Code-split: react / charts / query / app chunks |
| No machine integration | Phase 3: HL7 v2.5 + ASTM parsers, real MLLP TCP listener on :6661 |
| No report PDF | NABL-styled server PDF, e-signature block, no Chromium needed |
| No payments | Razorpay UPI payment links + QR + signed webhooks |
| No GST | Invoice JSON + GSTR-1 CSV export, SAC 999312 |
| No ABDM | ABHA verify + care-context link (sandbox ready) |
| No analytics | Phase 4: TAT/district MIS dashboards with 4 charts |
| No internal QC | Phase 4: Levey-Jennings + all 6 Westgard rules, reagent stock alerts |
| No rate limiting | 5 logins/min, 120 req/min global |
| No partner billing | Phase 5: commission statements, credit limits, franchise rate cards |
| No home collection | Phase 5: slot booking, area routing, phlebotomy status flow |
| Never browser-tested | 85 Playwright tests: 30 route smoke + 39 flows + 3 PWA offline + 13 visual baselines |
| `viteSingleFile` (demo only) | Normal Vite build + API proxy (production-ready) |

## Brand

The product is **SanDose LIMS** (renamed from itDose; the customer remains
Lapetos Healthcare). The rename covers the wordmark, PWA manifest, API greeting,
PDF headers/footers, FHIR `CapabilityStatement`, HL7 sending-application name,
npm package names, Postgres database/user, S3 buckets and the project folder.
Migration notes for an existing install — database rename, one-time logout,
payment-reference prefix — are in `docs/REBRAND-SANDOSE.md`.

## Pages (43)

- **Dashboard** `/` — KPIs + lab workflow counters (new)
- **Core Lab (Phase 2):** Patient Registration, Lab Orders, Sample Collection, Result Entry, Validation & QC, Report Dispatch
- **Integrations (Phase 3):** Analyzer Inbox (HL7/ASTM), Integrations Hub (WhatsApp · ABDM · GST · UPI)
- **Analytics & QC (Phase 4):** MIS & TAT Analytics, Quality Control (Levey-Jennings)
- **Partners & home care (Phase 5):** Referrer & Corporate Portal, Home Sample Collection
- **Field work (Phase 6):** My Route (Phlebotomy) `/phlebotomy` — installable PWA, phone-width, works offline
- **Money & records (Phase 7):** Franchise Invoicing (B2B GST) `/invoicing/franchise`, Report Archive (7-year) `/reports/archive`
- **Two legal entities (Phase 8):** Dual Billing `/invoicing/dual-billing`, Billing Entities master `/master/billing-entities`
- **Entity money rules (Phase 9):** per-entity credit panel, discount policy verdict, refund routing and the consolidated insurance statement — all on `/invoicing/dual-billing`
- **Interoperability (Phase 10, new):** FHIR Interoperability Hub `/interop/fhir`, FHIR Resource Explorer `/interop/fhir-resources`, Mapping & Codes `/interop/fhir-mapping`, Consent `/interop/consent`
- **Laboratory:** Change Sample Status, Change Barcode
- **Administrator:** Download Consent, Transfer Machine Ranges, Discount Approval, Revert Discount, Test Auto-Approve, Discount After Bill, Refund After Bill, Cancel Receipt
- **Master:** Payment Mode, Consent Form Master, Histo Template, Membership Master
- **Collection Reports (5):** Collection, Dept Wise, Client Wise, Item Wise, User Wise
- **Business Reports (3):** Discount, Discount With Type, Outstanding

## Compliance (India)

- **DPDP Act 2023:** Data in AWS Mumbai, consent + audit trail
- **NABL / ISO 15189:** AuditLog on every mutation, e-signature-ready reports
- **GST:** Bill GSTIN fields in schema
- **ABDM:** ABHA verify + care-context link (Phase 3); HL7 FHIR R4/R5 export with NRCeS profiles, consent artefacts and a `/metadata` CapabilityStatement (Phase 10)

## Phase 2 — Core Lab Workflow (done)

The full lab lifecycle now runs end-to-end in the UI and is backed by real API endpoints:

```
Patient Registration → Lab Order → Sample Collection (barcode)
  → Result Entry (auto High/Low flags) → Validation (e-signature)
    → Dispatch (WhatsApp / SMS / Email / Print)
```

- **Patient Registration** — ABHA field, duplicate-phone detection, DPDP consent note
- **Lab Orders** — multi-test selection, Routine/Urgent/STAT priority with TAT due times
- **Sample Collection** — barcode generated before *or* after collection
- **Result Entry** — values checked against `ReferenceRange`, auto-flagged Normal/High/Low
- **Validation** — NABL e-signature gate; nothing reaches dispatch unvalidated
- **Dispatch** — 4 channels, every send written to `AuditLog`
- **TAT monitor** — `GET /workflow/tat` returns breach count + compliance %

Run it: Dashboard → **Core lab workflow** panel shows live counts for each stage.

## Phase 3 — Integrations (done)

| Integration | What works now | Goes live when you set |
|---|---|---|
| **Analyzer (HL7 / ASTM)** | Parsers + `/analyzer/parse` dry-run + import to results + **MLLP TCP listener** | `MLLP_ENABLED=true` |
| **ASTM bridge (lis-bridge)** | Polls the bridge's `Result/*.txt`, maps machine params to tests, writes Results + analyzer audit | `BRIDGE_ENABLED=true` + `BRIDGE_RESULT_DIR` — see `docs/BRIDGE.md` |
| **WhatsApp / SMS report delivery** | Send + delivery log + receipt webhook (Meta / Interakt / MSG91) | `WHATSAPP_API_TOKEN` + `WHATSAPP_PHONE_ID` |
| **NABL report PDF** | Server-rendered PDF with flags + e-signature | `PATHOLOGIST_NAME` |
| **Razorpay UPI** | Payment link + `upi://` QR + HMAC-verified webhook | `RAZORPAY_KEY_ID/SECRET` |
| **GST** | Invoice JSON, GSTR-1 CSV, SAC/HSN summary | `LAB_GSTIN`, `GST_STATE_CODE` |
| **ABDM / ABHA** | Verify + link, sandbox simulated | `ABDM_CLIENT_ID/SECRET` |

Everything is **dry-run by default** — it works and logs instead of calling the provider, so you can demo the whole flow without any credentials.

Sample generated report: `docs/sample-report.pdf`

```bash
cd backend
npm run test:all      # 20 parser/GST assertions + live MLLP socket test
```

## Phase 4 — Analytics & Quality Control (done)

**MIS & TAT Analytics** (`/reports/mis-analytics`)
- TAT compliance trend with a 90% NABL reference line
- Department load (pending vs completed)
- Revenue per centre, top referrers with revenue/visit

**Quality Control** (`/laboratory/quality-control`)
- Levey-Jennings chart with ±1SD / ±2SD / ±3SD bands and mean
- All six Westgard rules evaluated client- and server-side from the same logic
- Record a QC run → instant verdict (accept / warning / **reject**) + z-score
- Reagent stock with reorder-level and 30-day expiry alerts

**Hardening**
- `@nestjs/throttler`: 5 login attempts/min per IP, 120 req/min globally
- Verified: 6th login attempt returns HTTP 429

```bash
cd backend && npm run test:all   # 20 parser/GST + 21 Westgard assertions + MLLP socket test
```

## Phase 5 — Partner portal, home collection & e2e (done)

**Referrer & Corporate Portal** (`/business/referrer-portal`)
- Doctors, hospitals, corporates and franchises in one ledger
- Commission statement per period, exportable to CSV / Excel
- Credit-limit bar that turns red as the account approaches its cap

**Home Sample Collection** (`/laboratory/home-collection`)
- Slot-based booking; price computed from the test master
- Stops grouped by area so a phlebotomist sees their route
- Linear status flow: Requested → Assigned → En Route → Collected

**Playwright end-to-end suite**
```bash
npm run test:e2e     # 28 tests: 21 route smoke + 7 interaction flows
```
Every route is visited with a console-error listener — a crash anywhere fails the build.

## Phase 6 — Mobile phlebotomy PWA & visual regression (done)

**Installable, offline-capable shell**
- `public/manifest.webmanifest` — `display: standalone`, 4 brand icons (incl. maskable), 3 shortcuts (My Route, Result Entry, Quality Control)
- Service worker generated by **Workbox** (`vite-plugin-pwa`, `generateSW`, 20 precache entries / ~895 KiB)
- `navigateFallback: /index.html` (denylist `/api`) so a deep link opens offline; `cleanupOutdatedCaches`, `clientsClaim`, `skipWaiting`
- `/api` is **NetworkOnly** — stale lab results are worse than no results
- `src/lib/pwa.ts` registers the worker and asks for persistent storage

**My Route (Phlebotomy)** `/phlebotomy`
- Phone-width cards per home-collection job, filter by phlebotomist
- Online/offline badge; status advances are queued in `localStorage` (`sandose.offline.queue.v1`) while offline and flushed on the `online` event
- Same linear domain rule as Home Collection: Requested → Assigned → En Route → Collected (skips rejected)

**Visual-regression baselines** (`e2e/__screenshots__/`)
```bash
npm run test:visual          # 6 screens vs committed baselines
npm run test:visual:update   # re-record after an intentional UI change
npm run test:pwa             # build + manifest / SW precache / offline deep-link
```
Covers dashboard, result entry, MIS charts, the Levey-Jennings chart, referrer portal and the phlebotomy route at 390×844. The clock is frozen so "today"-derived copy cannot drift.

## Phase 7 — Franchise invoicing, report archive & replica reads (done)

**Franchise Invoicing (B2B GST)** `/invoicing/franchise`
- GST invoice per franchise per period: SAC 999312, 5% (`GST_RATE`)
- **CGST + SGST for intra-state, IGST for inter-state — never both**, decided by place of supply
- Line-level rounding, rupee round-off exposed, amounts in Indian words
- Commission → **TDS u/s 194H at 5%** → net payable; ageing buckets and CSV/Excel ledger export
- Numbering `FI/2026-27/13817/0007`, allocated inside a transaction; pdfkit tax invoice at `GET /invoicing/franchise/:id/pdf`
- Sample: `docs/sample-franchise-invoice.pdf`

**Report Archive (7-year retention)** `/reports/archive`
- Written once with a SHA-256, retained **7 calendar years** (29 Feb → 28 Feb), purged only by a dry-run-first sweep
- 15-minute signed links: presigned S3 URLs (AWS ap-south-1 or MinIO) or HMAC tokens on local disk
- `ARCHIVE_DRIVER=local|s3` swaps the driver with no caller changes; `GET /archive/:id/verify` re-reads the object and compares the checksum
- Hand-rolled **SigV4** (node `crypto` only) — no `@aws-sdk/client-s3` on a 512 MB container

**MIS on a read replica**
- `PrismaReadService` sends `/mis/*` aggregates to `DATABASE_REPLICA_URL` when it is set and different from the primary; silent fallback if it is not
- `GET /mis/read-source` + a badge in the MIS header: **Reads: read replica** / **Reads: primary**

```bash
cd backend && npm run test:all   # 150 assertions (integrations, westgard, mllp, invoicing, archive, replica)
```

## Phase 8 — Hospital and pathology bill separately (done)

A hospital and a pathology lab that is **not part of the hospital** can share one
reception desk, but they are different legal persons: different GSTIN, different
books, different tax treatment. One database, one patient, **many bills — each bill
belongs to exactly one entity**.

**`BillingEntity`** — GSTIN, state, invoice prefix, and treatment:
- Hospital: **exempt** supply (Notification 12/2017, Sl. 74) — GSTIN still printed, no GST charged
- Pathology: **5% SAC 999312**, CGST + SGST intra-state or IGST inter-state

**Rules the code enforces (not staff discipline)**
- One GSTIN per bill: a line belonging to the other entity is **refused with the owner named**, never re-homed
- Separate series per entity × financial year: `HSP/2026-27/000231`, `PATH/2026-27/001482`, `PATH/RCPT/2026-27/000915`, allocated with an atomic increment
- One visit can hold **two invoices**; the combined figure is labelled informational, never presented as an invoice
- Money collected by one entity for the other's bill is a **payable**, cleared only through a settlement entry
- GSTIN is validated on its own **check digit** (base-36) in the master and in the API

```bash
cd backend && npm run test:all   # 212 assertions, incl. 62 dual-entity rules
```

Schema note: `Bill.visitId` lost its `@unique` (it is now `@@unique([visitId, entityId])`)
and `Visit.bill` became `Visit.bills`. Migration steps and backfill are in
`docs/PHASE-8-VERIFICATION.md` §5.

## Phase 9 — Money rules that belong to the entity (done)

Once two companies share a counter, every money rule has to be asked of the right
company. Phase 9 does that for credit, discounts, refunds and the insurance
statement.

**Credit — per entity, never merged.** `ReferrerCredit` is keyed
`(referrerCode, entityId)`. Apex may hold a ₹1,50,000 pathology line and no
hospital line at all, so its hospital visits are cash-only while the lab bills on
credit. Limit `0` means **cash only, not unlimited**; a bill exactly on the limit
is allowed and the next paisa is not; 80 % utilisation raises `near-limit` before
the patient reaches the counter. The screen shows one card per entity and states
outright that no combined limit exists. Credit is consulted only when the cashier
ticks *bill on credit* — a self-pay sale is never gated by a corporate cap.

**Discount — whose revenue is it?** `BillingEntity.discountAutoPct` /
`discountMaxPct` (hospital 10 %/25 %, lab 5 %/15 %, seeded from tax treatment).
`auto-approved → needs-approval → declined`; above the ceiling the request is
**refused, never queued**, so an approver cannot rubber-stamp a 40 % write-off.
The same 8 % is a cashier call at the hospital and an approver call at the lab.

**Refunds follow the money.** A pathology bill paid at the hospital desk means the
hospital holds cash that legally belongs to the lab. `planRefund()` consumes
receipts oldest-first and reduces the collector's payable by exactly the portion
it still holds; anything already remitted is reported as `payableAlreadySettled`
instead of driving the ledger negative. Cumulative refunds cannot exceed
`paid − already refunded`.

**Insurance statement — two suppliers, one claim file.**
`GET /entities/statement/:visitId/pdf` prints one block per entity (own legal
name, GSTIN, tax treatment, subtotal) followed by a combined box labelled
*summary only — not a tax invoice*. Sample: `docs/sample-insurance-statement.pdf`
(HSP ₹6,250 exempt + PATH ₹1,838 incl. ₹87.50 IGST → **₹8,088**, tax ₹87.50).

```bash
cd backend && npm run test:all   # 537 assertions, incl. 98 Phase 9 money rules
```

Details, worked examples and the migration: `docs/PHASE-9-VERIFICATION.md`.

## Phase 11 — Switchover from the old LIMS (done)

The question a lab actually asks before signing is not "what features do you
have" but "what happens to the data I already have". This phase answers it with
code rather than a promise.

- **Dry-run importer** — `POST /api/v1/migration/preview` takes raw CSV text and
  returns an opinion; it writes nothing. RFC 4180 parsing (UTF-8 BOM, quoted
  commas, `;`/tab delimiters, CRLF), fuzzy column detection (`PAT_NO`, `SEX`,
  `MOBILE`, `PARTICULARS`, `RATE`), and India-first normalisers: `M/F/O` →
  Male/Female/Other, `dd/mm/yyyy` → ISO (with `31/02/2026` refused, not rolled
  over), `+91 98123 45678` → `9812345678`, `91123456789012` → `91-1234-5678-9012`.
- **Nothing is guessed** — an unreadable sex, age or ABHA imports blank with a
  warning; a test with no rate is a hard error (a ₹0 bill reads as paid); a
  commission above 100 % is zeroed and flagged. Every issue carries row, column,
  machine code, sentence and the offending value.
- **Shipped sample** — `docs/samples/patient-export.csv` is the six-row "dirty"
  export from the demo. 6 rows → 4 ready, 2 need attention, 7 warnings, 2
  blocking errors, 2 unmapped columns. A test asserts the shipped file and the
  inline fixture produce byte-identical output, so the screen cannot drift.
- **Cutover plan** — `GET /api/v1/migration/plan` returns 8 steps with duration
  and risk, plus a 9-row parity table that includes three honest
  **decision-needed** rows (synoptic reporting, send-out tests, old bills).
- **Screen** — Administrator → **Switchover**: `/administrator/switchover`.

```bash
cd backend && npm run test:migration   # 52 switchover assertions
```

Not built, deliberately: `POST /migration/commit` (the write path needs a real
PostgreSQL to be honest about transactions — see `docs/SWITCHOVER.md` §5).

## Phase 10 — HL7 FHIR R4/R5 interoperability (done)


The first phase whose consumer is outside the building. A government gateway, a
hospital HIS or the patient's own health locker will not read a PDF.

**Two audiences, two surfaces, one model.** The website never becomes FHIR on
screen — it keeps talking in plain language and renders FHIR underneath. A
manager reads *"13 resources, 82 % ready, 2 consents active"*; an integration
engineer opens the explorer and reads the exact JSON.

| Page | Who it is for | What it answers |
|---|---|---|
| `/interop/fhir` | owner, manager | Are we ready? Readiness scorecard, resource inventory, R4/R5 deltas, endpoints, one export button |
| `/interop/fhir-resources` | HIS engineer, auditor | What exactly does the gateway receive? JSON left, plain English right, per-version verdict |
| `/interop/fhir-mapping` | data / QA lead | Where does each of our columns go? 18 rows, LOINC / SNOMED / ICD-10 / UCUM |
| `/interop/consent` | front desk, DPO | Who may read this, for what purpose, until when, and is it revoked? |

**13 resources**, wired as a graph rather than a dump: Organization,
Practitioner, Patient, Encounter, ServiceRequest, Specimen, Observation,
DiagnosticReport, Bundle (collection *and* document), Composition, Consent,
CapabilityStatement. Every Observation carries exactly one `value[x]`, a LOINC
code, a UCUM unit, the reference range and an interpretation.

**R4 and R5 from one codebase.** Primary version is **R4** — ABDM's HIP/HIU APIs
are R4 today — with R5 emitted on request (`/api/v1/fhir/r5/...`). The deltas
that break naive exporters are handled explicitly: `Encounter.status`
(`finished` in R4 vs `completed` in R5, `arrived`/`triaged` R4-only), `Consent`
`provision.type` (R4) vs `provision.action` (R5), `CapabilityStatement.fhirVersion`
`4.0.1` vs `5.0.0`, and NRCeS profile URLs rewritten per release.

**Honest numbers, not invented green.** The scorecard is 9/11 = 82 %; the two
open items are ABDM gateway credentials and e-invoice/IRN — configuration, not
code. Field mapping is 15/18 = 83 %; two billing columns are marked **excluded on
purpose** because a bill amount is not clinical data and must not travel in a
clinical bundle. The validator skips `Bundle` and `CapabilityStatement` because
NRCeS does not profile them — otherwise every clean export carried a bogus
warning.

**Consent is a screen.** ABDM's policy is a consent architecture, so
`ConsentArtefact` is a real table (grant, purpose, HI types, recipient, validity
window, status). Demo state: 2 active, 1 expired, 1 revoked; expired and revoked
rows cannot be re-revoked, and the API answers 409 if you try.

```bash
cd backend && npm run build && npm run test:fhir   # 157 FHIR assertions
cd backend && npm run test:all                     # 537 assertions, 10 suites
npm run test:all                                   # 85 Playwright tests
```

Live server: 13 `/api/v1/fhir/*` endpoints mapped, all **401** unauthenticated.
Demo export: **"R4 Bundle built — 10 resources | 0 error(s), 0 warning(s)"**, R5
identical. Details and limitations (no PostgreSQL in CI, so the DB read path is
not executed here): `docs/PHASE-10-VERIFICATION.md`.

## Production & cost

- **`docs/PRODUCTION-READINESS.md`** — what still has to happen before real patient data
  (migration baseline, CI, backups + a restore drill, monitoring, DPDP/NABH paperwork),
  three deployment shapes with a recommendation, sizing, runbook, and a cost model.
- **`docs/cost-model.html`** — offline calculator: change patients/day, online-payment
  share or deployment plan and watch the monthly bill. Headline for 300 patients/day:
  **≈ ₹72,000/month, of which 94 % is payment-gateway fees** — infrastructure is
  ₹2,250. Optimise the gateway, not the servers.
- Hardening applied in code: `/api/v1/live` + `/api/v1/ready`, `trust proxy`, helmet,
  compression, graceful shutdown, JWT secret that refuses to boot when unset, non-root
  Docker image with `migrate deploy` on start, and a baseline migration at
  `backend/prisma/migrations/`.

## Next steps

1. `cd sandose-lims && npm install && npm run dev` — try the Phase 2 flow
2. `cd backend && docker compose up -d && npx prisma migrate dev && npm run prisma:seed` (or Option A above for a Docker-free Postgres)
3. `echo 'VITE_API_URL=http://localhost:3001/api/v1' > ../.env` — go live
4. Set the Phase 3 env vars you have and flip `MLLP_ENABLED=true` for analyzer integration
5. Set `ARCHIVE_DRIVER=s3` + bucket credentials (and `LAB_GSTIN`) before the first B2B invoice
6. Point `DATABASE_REPLICA_URL` at the MIS replica; confirm `/mis/read-source` reports `replica`
7. Import a real export: `docs/SWITCHOVER.md` §3, then the commit endpoint once a database is reachable
8. Phase 12 candidates: `POST /migration/commit`, send-out (outsourced) test tracking, structured synoptic reporting, e-invoice/IRN per entity, refund approval workflow, date-range insurance statements, ageing-based credit review, live ABDM HIP/HIU sandbox round-trip against the FHIR endpoints
