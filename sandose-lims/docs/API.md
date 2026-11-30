# SanDose LIMS API Reference

Base URL: `http://localhost:3001/api/v1` (production: `https://api.sandose.in/api/v1`)

All endpoints except `POST /auth/login` require `Authorization: Bearer <token>`.

## Auth

| Method | Endpoint | Roles | Body |
|---|---|---|---|
| POST | `/auth/login` | Public | `{ email, password }` → `{ accessToken, user }` |

## Approvals (Discount)

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/approvals?status=Pending&centreId=` | All | List queue |
| POST | `/approvals/:id/decide` | SUPER_ADMIN, CENTRE_ADMIN | `{ status: "Approved"\|"Declined", note }` — note required to decline |
| POST | `/approvals/revert` | SUPER_ADMIN, CENTRE_ADMIN | `{ labNo }` → back to Pending |

## Billing

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/bills/:labNo` | All | Bill + items + receipts |
| POST | `/bills/:labNo/discount` | SUPER_ADMIN, CENTRE_ADMIN, BILLING_EXECUTIVE | `{ amount, reason }` |
| POST | `/bills/:labNo/refund` | SUPER_ADMIN, CENTRE_ADMIN, BILLING_EXECUTIVE | `{ amount, reason, method }` |
| POST | `/bills/receipts/:receiptNo/cancel` | SUPER_ADMIN, CENTRE_ADMIN | `{ reason }` (min 4 chars) |

## Reports

| Method | Endpoint | Query | Notes |
|---|---|---|---|
| GET | `/reports/collection` | `from, to, centreId?, groupBy=centre\|dept\|client\|item\|user` | Returns `{ total, count, byMode, receipts }` |
| GET | `/reports/discounts` | `from, to, withType?` | Returns `{ total, count, rows }` |
| GET | `/reports/outstanding` | `centreId?` | Returns `{ total, count, bills }` |

## Masters

| Method | Endpoint | Notes |
|---|---|---|
| GET/POST | `/masters/payment-modes` | Payment modes |
| GET/POST | `/masters/consents` | Consent forms |
| GET/POST | `/masters/histo-templates` | Histology templates |
| GET/POST | `/masters/memberships` | Membership plans |
| GET | `/masters/tests` | Test master |
| PATCH | `/masters/tests/:id/auto-approve` | Toggle auto-approve |

## Lab

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/lab/samples/:labNo/status` | `{ status }` — audited |
| POST | `/lab/samples/:labNo/barcode` | `{ barcode }` — audited |
| GET | `/lab/ranges?centreId=&machine=` | Reference ranges |
| POST | `/lab/ranges/transfer` | `{ ids[], toCentreId, toMachine }` |

## Frontend → Backend mapping

| Frontend page | API |
|---|---|
| Discount Approval | `GET /approvals`, `POST /approvals/:id/decide` |
| Revert Discount | `POST /approvals/revert` |
| Discount/Refund After Bill | `GET /bills/:labNo`, `POST /bills/:labNo/discount\|refund` |
| Cancel Receipt | `POST /bills/receipts/:receiptNo/cancel` |
| Collection Reports (5) | `GET /reports/collection?groupBy=...` |
| Discount Reports (2) | `GET /reports/discounts` |
| Outstanding | `GET /reports/outstanding` |
| Masters (4) | `GET/POST /masters/...` |
| Sample Status / Barcode | `POST /lab/samples/:labNo/...` |
| Transfer Ranges | `GET /lab/ranges`, `POST /lab/ranges/transfer` |
| Test Auto-Approve | `GET /masters/tests`, `PATCH /masters/tests/:id/auto-approve` |

## Phase 2 — Core Lab Workflow (implemented)

### Patients

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | `/patients` | SUPER_ADMIN, CENTRE_ADMIN, RECEPTIONIST | `{ name, age, gender, phone, abhaId?, address?, centreId }` — rejects duplicate phone with existing PAT no |
| GET | `/patients/search?q=` | Reception, Lab, Billing | Search by name / PAT no / phone |
| GET | `/patients/:patientNo` | All | Patient + visit history + bills + samples |

### Workflow (orders → samples → results → dispatch)

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | `/workflow/orders` | SUPER_ADMIN, CENTRE_ADMIN, RECEPTIONIST | `{ patientNo, centreId, testIds[], priority, doctor? }` → creates visit + samples (barcodes) + bill atomically |
| GET | `/workflow/orders?status=&centreId=` | Lab, Reception, Viewer | Order list with patient + samples + bill |
| PATCH | `/workflow/orders/:visitNo/status` | Lab | `{ status: Ordered\|Collected\|In Process\|Verified\|Dispatched }` |
| POST | `/workflow/samples/:barcode/collect` | Lab, Phlebotomist | `{ collector }` — only valid when status is `Ordered` |
| POST | `/workflow/results` | Lab | `{ labNo, testId, value, machine? }` — auto-flags Normal/High/Low/Critical from ReferenceRange |
| GET | `/workflow/results?status=` | Lab, Pathologist, Viewer | Result queue |
| POST | `/workflow/results/:id/validate` | SUPER_ADMIN, CENTRE_ADMIN, PATHOLOGIST | E-signature gate; only `Entered` → `Validated` |
| POST | `/workflow/results/:id/dispatch` | Pathologist, Lab | `{ channel: WhatsApp\|SMS\|Email\|Print }` — requires `Validated` |
| GET | `/workflow/tat?centreId=` | Admin, Viewer | `{ total, breached, onTime, compliance }` |

### Status flow (enforced)

```
Ordered → Collected → In Process → Verified → Dispatched
Result:   Entered → Validated → Dispatched
```

Each transition writes an `AuditLog` row (NABL requirement) — an invalid jump returns HTTP 400.

### Health & readiness

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/live` | public | Process liveness only — always 200; returns `version` (`GIT_SHA`) and `uptimeSeconds`. Point container/ALB health checks here |
| GET | `/ready` | public | **503** when the database is unreachable, 200 `{"status":"ready"}` otherwise — use for deploy gates and alerting |
| GET | `/health` | public | Human/status page, **200 even when degraded** (the UI reads it). Do not point a load balancer at this one |

Every response also carries helmet's security headers (`Content-Security-Policy`,
`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`,
`Referrer-Policy`) and gzip when the client accepts it.

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/health` | `{ status: ok\|degraded, database: connected\|unavailable }` — safe to use as ALB health check |

## Phase 3 — Integrations (implemented)

### Status board

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/integrations/status` | One call for the Integrations page: whatsapp, abdm, gst, payments, analyzer (+ MLLP), pdf |

### Analyzer interface (HL7 v2.5 / ASTM E1394)

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/integrations/analyzer/parse` | `{ protocol: "HL7"\|"ASTM", raw? }` — **dry-run**, returns parsed preview, writes nothing |
| POST | `/integrations/analyzer/hl7` | Parse + create `Result` rows (flagging from reference ranges) + log raw payload |
| POST | `/integrations/analyzer/astm` | Same, ASTM variant |
| GET | `/integrations/analyzer/messages?limit=` | Message log (raw payload retained for NABL audit) |

**TCP listener (MLLP):** set `MLLP_ENABLED=true` → analyzer pushes HL7 to port `6661`; the server frames on `<VT>…<FS><CR>`, replies `MSA|AA|OK`, and auto-ingests. Verified with a real socket test (`npm run test:mllp`).

### Messaging (WhatsApp / SMS / Email)

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/integrations/messages/send` | `{ channel, recipient, body, labNo?, documentUrl? }` — Meta Cloud / Interakt / MSG91, or dry-run |
| GET | `/integrations/messages` | Delivery log with provider + providerRef |
| POST | `/integrations/messages/webhook` | **Public** — delivery receipts from the provider |

### Payments (Razorpay UPI)

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/integrations/payments/link` | `{ amount, labNo?, billId?, patientName?, phone? }` → `shortUrl` + `qrData` (`upi://pay?...`) |
| GET | `/integrations/payments` | Link list |
| GET | `/integrations/payments/:reference` | Single link status |
| POST | `/integrations/payments/webhook` | **Public** — HMAC-SHA256 verified against `x-razorpay-signature` using the raw body |

### ABDM / ABHA

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/integrations/abdm/status` | `{ environment, configured }` |
| POST | `/integrations/abdm/verify` | `{ abhaNumber }` — gateway session + verify; simulated in sandbox mode |
| POST | `/integrations/abdm/link` | `{ patientNo, abhaNumber }` → care-context consent record |

### GST

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/integrations/gst/meta` | Rate, SAC 999312, GSTIN configured? |
| GET | `/integrations/gst/invoice/:labNo` | Invoice JSON (e-invoice ready) |
| GET | `/integrations/gst/gstr1?from=&to=` | GSTR-1 B2C CSV download + totals in `X-Summary` header |

### Report PDF

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/integrations/reports/:labNo/pdf` | NABL-styled PDF (pdfkit, no Chromium). Header, patient block, results table with colour-coded flags, e-signature block, continuation headers on page breaks |

Sample output: `docs/sample-report.pdf`

## Phase 4 — MIS analytics & Quality Control (implemented)

### MIS / TAT

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/mis/summary` | `{ visitsToday, resultsPending, collectedToday, reagentLots }` — dashboard header |
| GET | `/mis/tat-trend?days=14&centreId=` | Per-day `{ total, breached, stat, compliance }` |
| GET | `/mis/department-load?centreId=` | `{ department, pending, done }` |
| GET | `/mis/revenue-by-centre?from=&to=` | `{ code, centre, collected, receipts }` |
| GET | `/mis/referrers?from=&to=` | Doctor volume + revenue + avg per visit (feeds commission) |

### Quality Control (NABL / ISO 15189)

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/qc/controls?activeOnly=true` | Control lots with target mean/SD |
| POST | `/qc/controls` | `{ code, testName, lotNumber, level, machine, targetMean, targetSd, unit }` — SD must be > 0 |
| GET | `/qc/controls/:id/chart?limit=30` | Levey-Jennings series + Westgard evaluation |
| POST | `/qc/controls/:id/measure` | `{ value, operator }` → z-score, verdict, violations; writes AuditLog |
| GET | `/qc/reagents` | Reagent/control/calibrator lots |
| POST | `/qc/reagents` | Register a lot |
| GET | `/qc/inventory/alerts` | `{ lowStock, expiringSoon, expired }` |

**Westgard rules implemented** in `src/qc/westgard.ts` (pure, unit-tested):

| Rule | Severity | Meaning |
|---|---|---|
| 1-2s | warning | one point beyond ±2SD — review only |
| 1-3s | **reject** | one point beyond ±3SD |
| 2-2s | **reject** | two consecutive beyond the same ±2SD |
| R-4s | **reject** | two points straddling ±2SD (range > 4SD) |
| 4-1s | **reject** | four consecutive beyond the same ±1SD |
| 10x | **reject** | ten consecutive on one side of the mean |

A `reject` must block release of patient results — enforced in the UI and returned by the API.

## Phase 5 — Referrer portal & home collection (implemented)

### Referrers / corporate accounts

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/portal/referrers?type=` | Doctor · Hospital · Corporate · Franchise |
| POST | `/portal/referrers` | Commission must be 0–100 (validated) |
| GET | `/portal/referrers/:code/statement?from=&to=` | Visits, patients, billed, collected, outstanding, **commission**, credit usage, `creditBlocked` flag |

**Commission rule:** commission is paid on **collected** revenue, never on billed. Otherwise unpaid
invoices would generate payouts. Encoded in `PortalService.statement()`.

### Home collection (phlebotomy)

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/portal/home-collection` | `{ patient, phone, area, pincode, testIds[], slot, date }` — price computed from TestMaster |
| GET | `/portal/home-collection?status=` | Ordered by date + slot |
| PATCH | `/portal/home-collection/:id/assign` | `{ phlebotomist }` — blocked once Collected/Cancelled |
| PATCH | `/portal/home-collection/:id/status` | Linear flow `Requested → Assigned → En Route → Collected`; skipping a step returns 400. `Assigned` requires a phlebotomist |
| GET | `/portal/home-collection/route-plan?date=` | Pending jobs grouped by area, most stops first — the phlebotomist's route |

## Phase 7 — Franchise invoicing, report archive & replica reads (implemented)

### B2B franchise invoices

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/invoicing/franchise/preview` | admin, billing, viewer | Totals only; consumes no invoice number |
| POST | `/invoicing/franchise` | admin, billing | Numbers `FI/<fy>/<centre>/<seq>` inside a transaction, writes an audit row |
| GET | `/invoicing/franchise?franchiseCode=&status=` | admin, billing, viewer | Ledger with ageing bucket per invoice |
| GET | `/invoicing/franchise/ledger` | same | Outstanding + ageing per franchise |
| GET | `/invoicing/franchise/next-number` | same | Next sequence for the current FY |
| GET | `/invoicing/franchise/:id/pdf` | same | pdfkit tax invoice (A4) |
| PATCH | `/invoicing/franchise/:id/paid` | admin, billing | Settles the invoice; audit-logged |

Rules the service enforces: SAC 999312, GST 5% (`GST_RATE`), **CGST+SGST when
`placeOfSupply === LAB_STATE_CODE`, IGST otherwise — never both**; line tax is
summed from lines (never recomputed on the aggregate); grand total is rounded to
the rupee with `roundOff` exposed; commission is `taxable × commissionPct`, TDS
u/s 194H at 5% withheld, `netPayable = commission − tds`; due date is +15 days.

### 7-year report archive

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/archive/policy` | staff | Driver, retention years, link TTL, integrity algorithm |
| POST | `/archive` | admin, lab tech | `{ labNo, pdfBase64, patientName?, centreCode? }` → writes + SHA-256 |
| GET | `/archive?labNo=&centreCode=` | staff | Index with days-to-retention-end and purgeable flag |
| GET | `/archive/summary` | staff | Count, bytes, oldest, expiring in 90 days, purgeable |
| GET | `/archive/:id` | staff | Metadata row |
| GET | `/archive/:id/link?ttl=900` | staff | Short-lived signed URL (presigned for S3, HMAC for local) |
| GET | `/archive/:id/verify` | staff | Re-reads the object and compares SHA-256 |
| POST | `/archive/retention/sweep?dryRun=true` | super admin | Retention sweep; dry-run unless `dryRun=false` |
| GET | `/archive/raw?key=&token=` | — (token is the credential) | Local driver download target |

Storage keys are `reports/<yyyy>/<mm>/<labNo>.pdf`. Retention is **+7 calendar
years** (29 Feb → 28 Feb, 31st never rolls into the next month). Purge is
dry-run-first by design.

### Reporting read replica

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/mis/read-source` | admin, viewer | Which database answered, replica configured?, latency |

`PrismaReadService` builds a second `PrismaClient` from `DATABASE_REPLICA_URL`
(read-only by convention — no writes are ever issued through it), falls back to
the primary when the variable is unset, identical to `DATABASE_URL`, or when
`READ_REPLICA_ENABLED=false`. MIS endpoints (`/mis/*`) read through it; the MIS
header shows `Reads: read replica` or `Reads: primary`.

## Phase 8 — Dual-entity billing (implemented)

The hospital and the pathology lab are separate legal entities sharing a front
desk. A bill belongs to exactly one entity.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/entities` | admin, billing, viewer | Legal entities + tax treatment |
| POST | `/entities` | admin | GSTIN checksum + prefix uniqueness enforced |
| PATCH | `/entities/:code` | admin | Update identity fields |
| GET | `/entities/:code/next-numbers` | staff | Next bill and receipt number for the FY |
| POST | `/entities/bills` | admin, billing | Mixed-entity lines → **400** naming the owner; numbers from `EntitySequence` |
| GET | `/entities/bills` | staff | Filter by `entityCode` / `visitId` |
| GET | `/entities/bills/by-visit/:visitId` | staff | One visit grouped by entity + combined (informational) |
| POST | `/entities/receipts` | admin, billing | `collectedByEntityCode` ≠ bill entity → inter-entity payable |
| GET | `/entities/settlement` | staff | Positions: collected, remitted, outstanding |
| POST | `/entities/settlement/settle` | admin, billing | Cannot exceed the open position |
| GET | `/entities/revenue` | staff | Billed, tax and collected per entity |

Numbering: `HSP/2026-27/000231`, `PATH/2026-27/001482`, receipts
`PATH/RCPT/2026-27/000915` — one counter row per entity × FY × kind, incremented
atomically. Exempt entities produce bills with zero tax, the GSTIN still printed
and the exemption reference recorded.

## Phase 9 — Entity money rules (implemented)

Credit, discounts, refunds and the consolidated statement, all scoped to the
entity that owns the money.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/entities/credit/:referrerCode` | staff | One line per entity + portfolio; **no combined limit is ever returned** |
| GET | `/entities/credit/:referrerCode/check?entityCode&amount` | staff | Would this bill fit? `allowed`, `headroom`, `wouldExceedBy` |
| PUT | `/entities/credit/:referrerCode/:entityCode` | admin, billing | Set the limit — `0` means cash only, not unlimited |
| POST | `/entities/discounts/evaluate` | staff | `auto-approved` / `needs-approval` / `declined` against that entity's policy |
| POST | `/entities/refunds` | admin, billing | `{ billId, amount, reason }` → refund + payable adjustment; reason required |
| GET | `/entities/bills/:billId/refundable` | staff | `paid`, `refunded`, `refundable` |
| GET | `/entities/statement/:visitId` | staff | Statement model + per-entity totals (JSON) |
| GET | `/entities/statement/:visitId/pdf` | staff | A4 PDF: one block per entity, then a combined "summary only" box |

`POST /entities/bills` gained optional `referrerCode`. When the bill is taken on
credit and that entity's line cannot carry it, the call returns **400** naming the
entity and stating that the other entity's limit is unaffected.

Rules worth knowing before integrating:

- **Credit:** limit `0` ⇒ `cash-only` (`allowed: false`); exactly-on-limit is
  allowed; ≥ 80 % utilisation ⇒ `near-limit` (still allowed); exposure counts only
  bills with the same `referrerCode` **and** entity.
- **Discount:** above `approvalPct` the verdict is `declined` and nothing is
  persisted — a ceiling is a wall, not an approval queue. `SUPER_ADMIN`
  auto-approves up to the ceiling and no further.
- **Refund:** receipts are consumed oldest-first; only the portion the collector
  still holds reduces the inter-entity payable, the rest is reported as
  `payableAlreadySettled`. Cumulative refunds cannot exceed `paid − refunded`.
- **Statement:** the combined figure is labelled *summary only, not a tax
  invoice*; line items are never merged across GSTINs.

## Phase 10 — HL7 FHIR R4/R5 (implemented)

Everything is under `/api/v1/fhir`. All routes are JWT-guarded (verified: **401**
unauthenticated on every one, against a live `node dist/main.js`). `:version` is
`r4` or `r5`; **r4 is primary** because ABDM's HIP/HIU APIs are R4 today.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/fhir/metadata` | staff | `CapabilityStatement` — `fhirVersion` `4.0.1` (r4) / `5.0.0` (r5) |
| GET | `/fhir/compliance` | staff | Readiness scorecard: 11 checks, 9 pass; each `ready`/`todo` with a reason |
| GET | `/fhir/mapping` | staff | Field → FHIR element table (18 rows) + LOINC/UCUM coverage |
| GET | `/fhir/terminology?q=` | staff | LOINC tests and ICD-10 diagnoses, searchable |
| GET | `/fhir/terminology/loinc/:code` | staff | One term by LOINC code |
| POST | `/fhir/validate` | staff | `{ resource, version? }` → `{ errors[], warnings[], information[] }`, NRCeS profile aware |
| GET | `/fhir/consent?patientId` | staff | Consent artefacts (active / expired / revoked) |
| POST | `/fhir/consent` | admin, staff | Grant — purpose, recipient, HI types, validity window |
| POST | `/fhir/consent/:id/revoke` | admin, staff | Revoke; a revoked or expired artefact answers **409** |
| GET | `/fhir/:version/Patient/:patientId` | staff | `Patient` (ABHA as identifier, local `PT-` as `MR`) |
| GET | `/fhir/:version/Patient/:patientId/$everything` | staff | Patient + Encounters + Observations + DiagnosticReports |
| GET | `/fhir/:version/Encounter/:visitId` | staff | `Encounter` — status mapped per release (`finished` r4 / `completed` r5) |
| GET | `/fhir/:version/Observation?visitId` | staff | One per analyte: LOINC, UCUM unit, range, interpretation, exactly one `value[x]` |
| GET | `/fhir/:version/DiagnosticReport?visitId` | staff | Report header, full `issued` instant, `result[]` links |
| GET | `/fhir/:version/Bundle/visit/:visitId` | staff | `collection` Bundle for the visit; document Bundles start with `Composition` |

Rules worth knowing before integrating:

- **Version deltas are handled, not glossed.** `Encounter.status`: `finished`
  (r4) vs `completed` (r5), `arrived`/`triaged` are r4-only. `Consent`:
  `provision.type` (r4) vs `provision.action` (r5). `meta.profile` URLs are
  rewritten to the matching NRCeS release.
- **Bundles and CapabilityStatements are not NRCeS-profiled**, so the validator
  skips `checkProfile` for them; otherwise every clean export carried a spurious
  warning.
- **Ages, not birthdays.** Our `Patient.age` becomes `birthDate` at year
  precision — never a synthesised day.
- **Billing figures never travel** in a clinical Bundle; those columns are marked
  *excluded* on the mapping page on purpose.
- **Consent is authorised, not decorative.** `POST /consent` and `POST
  /consent/:id/revoke` are the only writes; reads require the artefact to be
  `active` within its validity window.

## Phase 11 — Switchover (implemented)

Admin-only (`SUPER_ADMIN`, `CENTRE_ADMIN`). The dry run writes nothing; it reads a
CSV string and returns an opinion.

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/migration/preview` | admin | `{ kind: "patients" \| "tests" \| "referrers", csv }` → counts, column map, ignored columns, every issue with row/column/code/value, and the parsed rows |
| GET | `/migration/plan` | admin | 8-step cutover plan (duration + risk) and the 9-row parity table |

Behaviour worth knowing:

- **Guards are real** — verified against a live server: no token **401**, `VIEWER`
  role **403**, `SUPER_ADMIN` **201**.
- **Limits** — 8 MB body cap at the controller, `MAX_ROWS = 5000` at the parser
  (the response says `truncated: true` rather than silently dropping the rest).
- **Warnings vs errors** — a warning imports the row with a blank (`invalid_age`,
  `invalid_phone`, `unmapped_gender`, `unreadable_consent`); an error blocks it
  (`missing_name`, `missing_patient_no`, `duplicate_patient_no`, `missing_price`,
  `invalid_price`).
- **Idempotency** — patient numbers and test codes are natural keys, so a second
  import of the same file reports duplicates instead of doubling the master.
- **No commit endpoint yet** — deliberately not shipped without a database.

## Hardening applied

| Concern | Control |
|---|---|
| Brute-force login | `@nestjs/throttler` — 5 requests/min on `/auth/login` (verified: 6th call → HTTP 429) |
| API abuse | Global throttle 120 requests/min per IP |
| Webhook forgery | Razorpay HMAC-SHA256 over raw body, `timingSafeEqual` |
| Unvalidated input | Global `ValidationPipe({ whitelist: true, transform: true })` |
| Unauthorised access | JWT guard everywhere; `@Public()` opt-out only on webhooks + health |
| Audit trail | `AuditLog` row on every mutation including QC measurements |

## Production go-live checklist for integrations

- [ ] `MLLP_ENABLED=true` + open TCP 6661 from analyzer subnet only (security group)
- [ ] WhatsApp template approved by Meta (utility category, `diagnostic_report`)
- [ ] Razorpay webhook URL registered + `RAZORPAY_WEBHOOK_SECRET` set
- [ ] ABDM: production client credentials + HFR/HIP registration
- [ ] GSTIN + state code set; run GSTR-1 export for one month and reconcile
- [x] Report archive with 7-year retention (`ARCHIVE_DRIVER=s3`, ap-south-1) — swap the local driver with `ARCHIVE_S3_*` env vars
- [ ] Point `DATABASE_REPLICA_URL` at the MIS replica and confirm `/mis/read-source` reports `replica`
- [ ] Create the hospital and pathology `BillingEntity` rows with the real GSTINs; backfill existing bills to the pathology entity (see `docs/PHASE-8-VERIFICATION.md` §5)
- [ ] Decide which entity each historic `Referrer.creditLimit` belonged to, then create the `ReferrerCredit` rows — do not invent exposure (see `docs/PHASE-9-VERIFICATION.md` §7)
- [ ] Sign off the discount policy per entity (`discountAutoPct` / `discountMaxPct`) with the accounts team before go-live
