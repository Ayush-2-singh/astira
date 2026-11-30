# Phase 3 — Integrations: Build Verification

Date: 22 Nov 2026 · Project: `sandose-lims/`

## ✅ Automated tests — `cd backend && npm run test:all`

### `test/integrations.check.js` — 20 assertions, **ALL PASS**

| Group | Assertions |
|---|---|
| HL7 v2.5 parser | message type `ORU^R01`, lab no from OBR-3, patient name, machine (MSH-3), 3 OBX results, value + unit, reference range split, test name, `\n`-separated input, rejects garbage |
| ASTM E1394 parser | lab no from O record, 2 R records, test code + value, machine name |
| Abnormal flag logic | `6.4` in 0.35–4.94 → **High** · `0.9` in 0.6–1.2 → **Normal** · `28` in 30–400 → **Low** · `900` in 30–400 → **Critical** |
| GST | 5% on ₹1000 → CGST 25 + SGST 25 = ₹1050; even split on ₹4350 |

### `test/mllp.check.js` — live TCP socket test, **3/3 PASS**

Starts the real MLLP listener, connects a socket, pushes an HL7 frame (`<VT>…<FS><CR>`), and asserts:
- ✅ server replies with an `MSA|AA|OK` ACK frame
- ✅ message body reaches the ingest callback
- ✅ lab number is readable inside the payload

### Report PDF — visually verified

`docs/sample-report.pdf` rendered to image and inspected: brand header, GSTIN line, patient block (name / PAT / age / gender / lab / visit / ABHA), results table with **High** and **Low** flags colour-coded amber, e-signature block, footer.

**Bug found and fixed during verification:** the footer text was landing on a blank second page (pdfkit paginates any text box touching the bottom margin). Fixed by neutralising `doc.page.margins.bottom` while drawing the footer, plus added a continuation header when results spill to a second page.

## ✅ Build checks

| Check | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | 0 errors |
| `npm run build` (frontend) | ✅ 4 chunks / 9.6 s |
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm run build` (backend, nest) | ✅ |
| `npx prisma validate` + `generate` | ✅ (3 new models) |
| Nest boot | ✅ 11 modules, **32 integration routes** mapped |

## What each integration does — and what happens without credentials

| Integration | Dry-run behaviour | Live trigger |
|---|---|---|
| **HL7/ASTM ingest** | Fully functional — parsers, flagging, message log | `MLLP_ENABLED=true` opens TCP 6661 for analyzers |
| **WhatsApp / SMS** | Logs the message, returns `dry-<ts>` provider ref | `WHATSAPP_API_TOKEN` + `WHATSAPP_PHONE_ID` (or Interakt / MSG91 keys) |
| **Razorpay UPI** | Returns a mock `rzp.io` link + real `upi://pay` QR data | `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` |
| **Razorpay webhook** | — | `RAZORPAY_WEBHOOK_SECRET`; HMAC-SHA256 over the **raw** body (`rawBody: true`) with `timingSafeEqual` |
| **ABDM / ABHA** | Simulated verify response, clearly labelled `mode: sandbox` | `ABDM_CLIENT_ID` + `ABDM_CLIENT_SECRET` |
| **GST** | Works — rate/SAC configurable via env | `LAB_GSTIN`, `LAB_STATE_CODE` |
| **Report PDF** | Works — pdfkit, no Chromium | `PATHOLOGIST_NAME` |

## Security notes applied

- **`@Public()` decorator** + `Reflector` check in `JwtAuthGuard` — webhooks bypass auth but nothing else does.
- **Razorpay webhook** verifies HMAC over the raw request body (Nest `rawBody: true`), using constant-time comparison.
- **Roles** on every new endpoint (`PATHOLOGIST` added for validation, `RECEPTIONIST` for registration/ABHA).
- Every mutation still writes an `AuditLog` row.

## ⚠️ Still not verifiable in this sandbox

No PostgreSQL (no root to install), so `prisma migrate` and the live DB paths are untested end-to-end. Everything that does **not** need a DB — parsers, flagging, GST maths, MLLP socket, PDF rendering, module wiring — is proven above.

On your machine:

```bash
cd backend
docker compose up -d
npx prisma migrate dev --name init
npm run prisma:seed
npm run test:all
MLLP_ENABLED=true npm run start:dev
```

## Files added this phase

```
backend/src/integrations/
  hl7.parser.ts            HL7 v2.5 parser + message builder
  astm.parser.ts           ASTM E1394 parser + builder
  mllp.listener.ts         TCP listener (VT/FS framing, ACK)
  analyzer.service.ts      parse · ingest · flag · log · MLLP lifecycle
  whatsapp.service.ts      Meta / Interakt / MSG91 + dry-run + receipts
  payments.service.ts      Razorpay links, QR, HMAC webhook
  abdm.service.ts          ABHA verify + care-context link (sandbox)
  gst.service.ts           invoice JSON, GSTR-1 CSV, GST maths
  report-pdf.service.ts    NABL report PDF (pdfkit)
  integrations.controller.ts  32 routes
  integrations.module.ts
backend/src/common/decorators/public.decorator.ts
backend/test/integrations.check.js
backend/test/mllp.check.js
backend/prisma/schema.prisma     + MessageLog, AnalyzerMessage, PaymentLink; Patient age/gender/address/consentDpdp
src/features/integrations/IntegrationsTools.tsx   Analyzer Inbox + Integrations Hub
src/lib/api.ts                   integrationStatus, reportPdfUrl
src/lib/catalog.ts               + analyzerInbox, integrationsHub
public/sample-report.pdf         demo PDF served by the app
docs/sample-report.pdf           the same file for reference
.env.example                     every Phase 3 variable documented
```

## Recommended next phase (Phase 4)

1. **MIS / TAT dashboards** — breach trends, dept-wise load, revenue per centre (Recharts already wired)
2. **Doctor / corporate portal** — B2B referrer login, bulk report download
3. **Mobile phlebotomy app** — home collection scheduling, GPS routing
4. **Inventory & QC** — reagent lot tracking, Levey-Jennings charts (NABL requirement)
5. **Hardening** — `@nestjs/throttler` on auth, Sentry, Playwright e2e, S3 report archive with 7-year retention
