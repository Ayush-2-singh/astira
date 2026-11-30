# Phase 9 — Per-entity credit, discount policy, refund routing, insurance statement

**Status: implemented, tested and verified.** Build 6.28 s · backend **310 assertions ALL PASS** ·
Playwright **65 passed (1.6 m)** · TypeScript clean on both projects.

Phase 8 made the hospital and the pathology lab two legal entities inside one
screen. Phase 9 answers the questions that immediately follow: *who may this
account owe? whose money is a discount? whose cash goes back when a patient
cancels? and what does the insurer actually get?*

The one rule that shapes all four answers: **nothing may silently move between
the two companies.** Every feature below is a place where a careless
implementation would have done exactly that.

---

## 1. What was built

| Piece | File | Purpose |
|---|---|---|
| Credit rules | `backend/src/entities/credit.ts` | `creditPosition`, `evaluateCredit`, `creditPortfolio` |
| Discount policy | `backend/src/entities/discount-policy.ts` | `evaluateDiscount`, `defaultPolicy`, `discountImpact` |
| Refund routing | `backend/src/entities/refund-routing.ts` | `planRefund`, `validateRefundAmount` |
| Insurance statement | `backend/src/entities/patient-statement.ts` | `summariseStatement`, `buildPatientStatementPdf`, `patientStatementPdfBuffer` |
| Service + API | `backend/src/entities/billing-entities.{service,controller}.ts` | 8 new endpoints, credit guard on bill issue |
| Checks | `backend/test/entity-rules.check.js` | **98 assertions**, all worked examples |
| Schema | `prisma/schema.prisma` | `ReferrerCredit`, `EntityRefund`, `Bill.referrerCode`, discount columns |
| Screen | `src/features/billing/DualBilling.tsx` | credit panel, discount verdict, refund panel, statement preview |
| e2e | `e2e/flows.spec.ts`, `e2e/visual.spec.ts` | 6 flow tests + `credit-control.png` baseline |

Counts after Phase 9: **33 Prisma models, 16 controllers, 114 endpoints, 310 backend assertions, 65 Playwright tests.**

---

## 2. Per-entity credit control

A corporate account does not have "a" credit limit; it has one limit *with each
entity*. Apex Hospitals can hold a ₹1,50,000 pathology line and no hospital line
at all. The old single `Referrer.creditLimit` could not express that, so a
hospital cap blocked lab billing and vice versa.

`ReferrerCredit` is therefore keyed `@@unique([referrerCode, entityId])`.

| Rule | Behaviour | Verified by |
|---|---|---|
| Limit `0` | `cash-only`, `allowed: false` — **not** "unlimited" | `hospital limit 0 blocks hospital credit`, `limit 0 is cash-only, not unlimited` |
| Exactly on the limit | allowed, headroom `0` | `bill landing exactly on the limit is allowed` |
| One paisa over | refused, `wouldExceedBy: 0.01` | `one paisa over the limit is refused` |
| ≥ 80 % utilisation | `near-limit` (allowed, but the cashier sees it before the counter does) | `80% utilisation is near-limit` |
| Fully drawn | `blocked` | `fully drawn position is blocked` |
| Portfolio | one row per entity; no combined limit is ever produced | `no combined limit is ever produced` |

Worked example (APEX): pathology limit 4,00,000, outstanding 1,00,000, this bill
50,000 → **allowed**, headroom 2,50,000, utilisation 37.5 %. Same account, same
bill, hospital line 0 → **cash only**, and the refusal message says so without
touching the pathology line.

**Enforcement point.** `POST /entities/bills` now accepts `referrerCode`. When the
bill is raised on credit and the entity's line cannot carry it, the API returns
**400** naming the entity whose limit was hit and stating that the other entity's
limit is unaffected. Balance is summed from `Bill.balance` where
`Bill.referrerCode = :code` — i.e. exposure to *that* entity only.

**Front desk reality.** Credit is consulted only when the cashier ticks *bill on
credit*; a self-pay bill at the counter is never gated by a corporate limit.
(This distinction was forced by an existing Phase 8 test — see §4.5.)

---

## 3. Entity-level discount policy

`BillingEntity.discountAutoPct` / `discountMaxPct`. Defaults seeded by tax
treatment — an exempt hospital can afford a freer hand than a lab whose 5 % GST
is due whatever the discount:

| Entity | Cashier may waive | Approver ceiling | Above ceiling |
|---|---|---|---|
| `HSP` (exempt) | 10 % | 25 % | **declined** |
| `PATH` (5 % GST) | 5 % | 15 % | **declined** |

Verdicts: `auto-approved` → `needs-approval` → `declined`. The ceiling is a wall,
not a queue: `status: 'declined'` is returned and the request is never persisted,
so an approver cannot rubber-stamp a 40 % write-off by accident. `SUPER_ADMIN`
auto-approves anywhere up to the ceiling and no further.

The same 8 % is therefore a cashier decision at the hospital and an approver
decision at the lab — `8% at pathology needs approval, not auto` is the assertion
that pins the whole point of the phase. Degenerate inputs (zero bill, negative
amount, 100 %) are refused. `discountImpact()` spells out whose revenue moves and
that the other entity's books are untouched.

On screen the verdict is live as the cashier types, and the payable total on the
bill is net of the discount.

---

## 4. Refunds routed through inter-entity payables

If a pathology bill was paid at the hospital counter, the money sits in the
hospital's bank account and the hospital owes it to the lab (`EntitySettlement`).
Refunding the patient by simply reversing the receipt would refund cash the lab
never held and leave the settlement ledger drifting from reality.

`planRefund()` consumes receipts **oldest first** and routes each portion to
whoever actually took the money:

```
collection by the owner          → cash refund by the owner, no settlement effect
collection by the other entity   → refund paid by the owner, collector's payable drops
already remitted by the collector→ payable cannot go below zero; reported as
                                   payableAlreadySettled instead of a negative ledger
```

Worked example — pathology bill ₹1,838, paid ₹1,238 at the hospital desk and
₹600 at the lab:

| Refund | Routes | Settlement effect |
|---|---|---|
| ₹500 | 500 → HSP | HSP→PATH payable −500 |
| ₹1,500 | 1,238 → HSP, 262 → PATH | HSP→PATH payable −1,238 only |
| ₹1,000 with 1,238 already remitted | 1,000 → HSP | no delta; `payableAlreadySettled` 1,000 |
| ₹1,000 with 500 remitted | 1,000 → HSP | payable −738, `payableAlreadySettled` 262 |
| ₹1,900 | refused | "exceeds the refundable balance of 1838.00" |

Cumulative refunds are checked against `paid − refundedSoFar`, so a second refund
cannot exceed what is left. `POST /entities/refunds` persists an `EntityRefund`
and writes the payable adjustment as an `EntitySettlement` row with
`mode: 'REFUND'`; `GET /entities/bills/:billId/refundable` exposes the cap so the
UI input can be honest.

---

## 5. Consolidated statement for insurance

`GET /entities/statement/:visitId/pdf` returns one document containing **two
supplier blocks and one clearly subordinate summary**:

```
Lapetos Healthcare Pvt Ltd (HSP)      GSTIN 36AABCH1234M1ZQ · Exempt supply
  HSP/2026-27/000231 · line items … Taxable Rs 6,250.00 · Paid Rs 6,250.00
  HSP subtotal                                              Rs 6,250.00
Lapetos Diagnostics LLP (PATH)        GSTIN 27AABCP4567N1ZX · GST 5%
  PATH/2026-27/001482 · line items … Taxable Rs 1,750.00 · IGST Rs 87.50
  PATH subtotal                                             Rs 1,838.00
┌ Combined summary ─ summary only ──────────────────────────────────────────┐
│ Combined figure is a summary for the claim form.                          │
│ Each entity above issued its own tax invoice.        Total Rs 8,088.00    │
└───────────────────────────────────────────────────────────────────────────┘
```

The combined box carries the disclaimer *"not a tax invoice"* on every page, and
the generator never merges line items across GSTINs. `summariseStatement()` is a
pure function so the totals are checked against the same numbers the screen
shows (₹8,088 total, ₹87.50 tax — the exemption is not double-counted and the
lab's IGST is not applied to hospital revenue).

Rendered artifact: **`docs/sample-insurance-statement.pdf`** (3,544 bytes,
A4, verbatim text extracted and checked).

---

## 6. Bugs and edge cases found during the phase

**6.1 Credit exposure was scoped to the wrong rows.** The first draft summed every
bill of the entity, not the account's. It "worked" because the demo has one
account. Fixed by adding `Bill.referrerCode` (indexed) and summing `Bill.balance`
for that account and entity only — a credit limit that counts strangers' bills is
worse than no limit.

**6.2 `refundable()` was computed with a truthiness trick.** The draft used
`...validateRefundAmount(0.01, paid, refunded) && { refundable }`, which drops the
field whenever the guard returns `ok: false`. Replaced with the explicit
`validateRefundAmount(0, paid, refunded).refundable`.

**6.3 Discount percentage was taken against taxable value.** A ₹600 discount on a
₹4,200+₹800 bill measured against the taxable base while the *payable* total is
the rounded gross — so a discount could exceed the bill and produce a negative
payable. Base is now `tax.grandTotal`, with `amount > base` refused and a zero
bill refused outright ("a discount needs a bill to reduce").

**6.4 Refund panel defaulted to the least interesting case.** It opened on the
first paid bill, which was same-entity, so the routing block read "no settlement
impact". It now defaults to the cross-entity bill when one exists — the case the
panel exists to explain.

**6.5 Credit control broke a self-pay flow.** The Phase 8 test *"issuing a
hospital bill consumes only the HSP series"* started failing: the screen's default
account had no hospital credit line, so a plain counter sale was refused. Correct
behaviour would be to fail the test; correct *product* behaviour is a pay-mode
switch. Added `bill-on-credit` (off by default): credit is consulted only for
credit bills, and the credit panel states "Self-pay — credit not used" otherwise.
The existing test passes untouched, and the new test checks the credit path.

**6.6 A CSS class that did not exist.** The refund panel used `filter-grid-3`;
only `-2` and `-4` were defined, so the grid collapsed to a single column. Added.

---

## 7. Migration

No existing column changed meaning, so this is additive. PostgreSQL:

```sql
ALTER TABLE "BillingEntity"
  ADD COLUMN "discountAutoPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
  ADD COLUMN "discountMaxPct"  DOUBLE PRECISION NOT NULL DEFAULT 25;

ALTER TABLE "Bill" ADD COLUMN "referrerCode" TEXT;
CREATE INDEX "Bill_referrerCode_idx" ON "Bill"("referrerCode");

ALTER TABLE "DiscountRequest"
  ADD COLUMN "entityCode"   TEXT,
  ADD COLUMN "policyStatus" TEXT,
  ADD COLUMN "discountPct"  DOUBLE PRECISION;

CREATE TABLE "ReferrerCredit" (
  "id"           TEXT PRIMARY KEY,
  "referrerCode" TEXT NOT NULL,
  "entityId"     TEXT NOT NULL REFERENCES "BillingEntity"("id") ON DELETE CASCADE,
  "creditLimit"  DECIMAL(12,2) NOT NULL DEFAULT 0,
  "updatedAt"    TIMESTAMP(3) NOT NULL,
  UNIQUE ("referrerCode", "entityId")
);
CREATE INDEX "ReferrerCredit_referrerCode_idx" ON "ReferrerCredit"("referrerCode");

CREATE TABLE "EntityRefund" (
  "id"                    TEXT PRIMARY KEY,
  "billId"                TEXT NOT NULL,
  "entityCode"            TEXT NOT NULL,
  "collectedByEntityCode" TEXT NOT NULL,
  "amount"                DECIMAL(12,2) NOT NULL,
  "reason"                TEXT NOT NULL,
  "interEntity"           BOOLEAN NOT NULL DEFAULT false,
  "createdBy"             TEXT,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EntityRefund_billId_idx"     ON "EntityRefund"("billId");
CREATE INDEX "EntityRefund_entityCode_idx" ON "EntityRefund"("entityCode");

-- Per-entity policy: exempt entity vs taxable entity defaults.
UPDATE "BillingEntity" SET "discountAutoPct" = 10, "discountMaxPct" = 25 WHERE "exempt" = true;
UPDATE "BillingEntity" SET "discountAutoPct" =  5, "discountMaxPct" = 15 WHERE "exempt" = false;

-- Existing bills stay on `referrerCode = NULL` (self-pay): no credit exposure is
-- invented for historic bills. Backfill from the old `Referrer.creditLimit` only
-- after a human decides which entity that limit belonged to.
```

Seed (`prisma/seed.ts`) now writes the two policies and three credit lines:
`FR-2203/PATH = 1,50,000`, `FR-2203/HSP = 0` (cash only), `FR-2201/HSP = 40,000`.

---

## 8. API added

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/entities/credit/:referrerCode` | staff | Every entity line + portfolio; no combined limit |
| GET | `/entities/credit/:referrerCode/check?entityCode&amount` | staff | Would this bill fit? |
| PUT | `/entities/credit/:referrerCode/:entityCode` | admin, billing | Set the limit (0 = cash only) |
| POST | `/entities/discounts/evaluate` | staff | `auto-approved` / `needs-approval` / `declined` |
| POST | `/entities/refunds` | admin, billing | Persists refund + settlement adjustment; reason required |
| GET | `/entities/bills/:billId/refundable` | staff | Paid, refunded, refundable |
| GET | `/entities/statement/:visitId` | staff | Statement model + totals (JSON) |
| GET | `/entities/statement/:visitId/pdf` | staff | The PDF above |

`POST /entities/bills` gained an optional `referrerCode` and a **400** when the
entity's credit line cannot carry the bill.

---

## 9. Verification runs

```
backend/  npx tsc --noEmit                     clean
          npm run build                        6.28 s
          npm run test:all                     ALL PASS — 310 assertions
                                               (entity-rules 98, entity-billing 62,
                                                archive 49, invoicing 43, westgard 25,
                                                integrations 20, replica 10, mllp 3)
frontend/ npm run lint (tsc --noEmit)          clean
          npm run build                        6.28 s · index 426.10 kB (117.87 gzip)
                                               css 61.08 kB · precache 20 entries / 970.84 KiB
          npx playwright test                  65 passed (1.6 m)
                                               25 smoke + 26 flows + 3 PWA + 11 visual
```

New e2e coverage: `credit: a hospital cap does not gate pathology billing`,
`credit: each entity's headroom is shown separately, never as one number`,
`discount: policy is set per entity, above the ceiling is refused not queued`,
`refund: refunding partner-collected cash reduces that payable`,
`statement: one document for insurance, still two tax invoices`,
`statement: a newly issued second bill joins the same statement`, plus the
`credit-control.png` visual baseline (near-limit vs cash-only state).

---

## 10. Still open

- Refund approval workflow — the API records and routes, it does not require a
  second signature the way discounts do.
- Credit limits are set per account manually; there is no ageing-based automatic
  review of overdue exposure.
- The statement covers one visit. A date-range statement for a chronic claim is
  the obvious next ask.
- e-invoice / IRN per entity (Phase 8's open item) remains open, and now has to be
  done twice — once per GSTIN.
