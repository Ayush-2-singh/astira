# Phase 8 — Dual-Entity Billing (Hospital + Pathology)

**Scope:** one front desk billing for two legal entities — a hospital and a
pathology lab that is *not* part of the hospital.
**Date:** 22 Nov 2026
**Result:** complete — 58 Playwright tests green, 212 backend assertions green, build clean.

---

## 1. The situation, and what was actually being asked for

The requirement as stated: *"we need 2 bill system, one for hospital and one for
pathology which is not affiliated with the hospital in the billing system."*

That is the classic Indian set-up: a hospital building, a pathology company
renting space inside it (or next door), and one reception desk taking money for
both. The two are **different legal persons** — different GSTIN, different PAN,
different books, often different states. A patient who comes only for a blood
test never appears in the hospital's revenue; an inpatient's CBC is still the
lab's revenue.

So this is not "two bill layouts". It is **two billing identities sharing one
counter**, and the software has to make the separation impossible to break.

### Why the naive options are wrong

| Option | Why it fails |
|---|---|
| One bill, two "departments" | The invoice then carries one GSTIN for services supplied by two suppliers. It is a defective tax invoice: the recipient's input credit is questioned and the supplier cannot be reversed. |
| One bill table with a `type` column, one number series | Two entities sharing one series cannot be audited separately, and GST returns are filed per GSTIN. |
| Two separate databases | The patient, the visit and the money are shared facts. Duplicating them creates reconciliation work forever. |
| One entity, "pathology as a service line" | The lab's own revenue, commission and GST disappear into hospital income — usually the exact thing the pathology partner objects to. |

### The design chosen

**One database, one patient, many bills — where a bill belongs to exactly one
`BillingEntity`.**

1. `BillingEntity` is a legal identity: GSTIN, state code, invoice prefix, and
   tax treatment (`exempt` for hospital healthcare, taxable for pathology).
2. A bill references exactly one entity, and a line that belongs to another
   entity is **rejected with an explanation**, never silently re-homed.
3. Numbering is per entity × financial year × document kind
   (`HSP/2026-27/000231`, `PATH/2026-27/001482`, `PATH/RCPT/2026-27/000915`),
   allocated with an atomic increment so two cashiers cannot collide.
4. Tax treatment follows the entity: hospital = exempt (Notification 12/2017,
   Sl. 74) with GSTIN still printed; pathology = 5% SAC 999312, split CGST+SGST
   or IGST by the patient's state.
5. A visit can produce **two invoices**, shown side by side with the combined
   figure explicitly labelled informational.
6. Money collected by one entity for the other's bill is a **payable**, tracked
   in a settlement ledger and cleared only by a settlement entry.

---

## 2. What was built

### 2.1 Backend

| File | Role |
|---|---|
| `src/common/gst.ts` | GST arithmetic extracted so franchise invoicing and entity billing share one implementation |
| `src/entities/billing-entity.ts` | Pure rules: GSTIN checksum, financial year, per-entity numbering, tax treatment, the two-GSTIN guard, settlement positions, entity validation |
| `src/entities/billing-entities.service.ts` | Entity CRUD, atomic numbering, bill issue, receipts, inter-entity settlement, revenue split |
| `src/entities/billing-entities.controller.ts` | 11 endpoints under `/entities*` |

Schema changes (the interesting part):

```prisma
model BillingEntity { code, legalName, type, gstin, stateCode, invoicePrefix, exempt, gstRate, … }

model EntitySequence {           // one counter row per entity × FY × kind
  entityId, financialYear, kind, value
  @@unique([entityId, financialYear, kind])
}

model Bill {
  visitId  String               // was @unique…
  entityId String?
  billNo   String? @unique
  exempt   Boolean @default(false)
  cgst, sgst, igst …
  @@unique([visitId, entityId]) // …now unique per visit *and* entity
}

model Receipt {
  entityId String?              // who the money belongs to
  collectedByEntityCode String? // who physically took it
}

model EntitySettlement { collectorEntityCode, beneficiaryEntityCode, amount, mode, reference }
```

`Visit.bill Bill?` became `Visit.bills Bill[]`, which forced a compile-checked
sweep of every call site (see bug 3 below).

### 2.2 Frontend

**`/invoicing/dual-billing`** — `src/features/billing/DualBilling.tsx`

- entity switch as the *first* decision on the screen: HSP (exempt) or PATH (5%)
- tax banner that explains the treatment in words, not just a rate
- bill form whose "next number" follows the selected entity's series
- service picker with the other entity's items visibly locked — clicking one
  explains *why* it cannot be added
- totals strip that shows `Exempt` instead of fake zero tax for the hospital
- "One visit, two invoices" panel: two documents, two totals, combined figure
  labelled informational
- per-entity ledger with GST columns collapsing to a single "Exempt" cell
- collected-on-behalf table with a Settle action

**`/master/billing-entities`** — `src/features/billing/BillingEntities.tsx`

- entity cards: type, GSTIN, state, treatment, next bill number, billed total
- add-entity form with **live GSTIN check-digit validation** (same base-36
  algorithm as the backend) and prefix-uniqueness checking
- validation appears only after the first edit, not on an untouched form

---

## 3. Verification

```
# backend
cd backend && npm run build            → ok
npm run test:all                       → ALL PASS, 212 assertions

  integrations   20      invoicing   43      entity-billing  62
  westgard       25      archive     49
  mllp            3      replica     10

# frontend
npx tsc --noEmit                       → clean
npm run build                          → 6.75 s
  index-Dy2-yD4r.js   409.66 kB (112.60 gzip)
  charts-CTkp8g-9.js  418.62 kB (113.11 gzip)
  react-BIbPx9o_.js    49.13 kB ( 17.43 gzip)
  query-g5icVRlL.js    25.65 kB (  7.75 gzip)
  index-Da_vaMRt.css   55.77 kB
  PWA generateSW — precache 20 entries (949.59 KiB)

# browser
npx playwright test                    → 58 passed (1.4 m)
  25 smoke   (every route incl. the two new pages)
  20 flows   (7 Phase-5 + 6 Phase-7 + 7 Phase-8)
   3 PWA
  10 visual  (8 prior + dual-billing + billing-entities)
```

Evidence from the entity-billing suite (the assertions that protect the tax position):

```
✅ transposed PAN digit is rejected
✅ series differ by prefix, never by counter
✅ exempt bill has zero CGST/SGST/IGST
✅ exempt bill still carries the GSTIN
✅ inter-state pathology charges IGST — 0/0/60
✅ GST rate 0 is taxable-with-no-tax, not exempt
✅ pathology line is flagged on a hospital bill — 1
✅ a mixed visit plans exactly two bills — 2
✅ duplicate invoice prefix blocks save
✅ GSTIN/state mismatch blocks save
✅ same-entity collection is excluded — 2
✅ collected sums across receipts — 6000
✅ direction is spelled out — HSP owes PATH
```

Browser-level proof that the two identities stay apart:

```
✓ dual billing: switching entity switches the series and the tax treatment
✓ dual billing: a line from the other entity is refused, not re-homed
✓ dual billing: issuing a hospital bill consumes only the HSP series
✓ dual billing: one visit shows two separate invoices
✓ dual billing: collecting for the other entity creates a payable, settlement clears it
✓ billing entities: GSTIN checksum is validated before saving
✓ billing entities: a third entity gets its own prefix and lands in the list
```

---

## 4. Bug write-ups

### 4.1 Extracting shared GST arithmetic broke two exports

Moving `computeGst`/`round2` into `src/common/gst.ts` looked mechanical, but the
slice that removed the old block also removed `financialYear` and
`formatInvoiceNo`, which sat between the types it replaced. `nest build` failed
with `Module './franchise-invoice' has no exported member 'financialYear'` —
caught before commit only because the check script runs against `dist`. The two
functions were restored verbatim; the shared module now owns only the arithmetic
both flows genuinely share.

### 4.2 `Visit.bill` → `Visit.bills` was a schema change with 10 hidden call sites

Dropping `@unique` from `Bill.visitId` is the whole point of the feature — one
visit may hold a hospital bill *and* a pathology bill. But `Visit.bill Bill?`
was a one-to-one relation, so Prisma refused to generate:

```
Error parsing attribute "@relation": A one-to-one relation must use unique fields…
```

Changing it to `bills Bill[]` then surfaced every site that assumed one bill.
TypeScript found all of them (`Property 'bill' does not exist… Did you mean
'bills'?`) across approvals, billing, workflow, portal, patients, reports, MIS,
GST and report PDF. Worth recording the two distinct shapes that looked identical
grep hits but were not:

- `visit.findUnique({ include: { bill: … } })` → `bills: …` (visit side)
- `discountRequest.findMany({ include: { bill: … } })` → **unchanged** (that
  `bill` hangs off `DiscountRequest`, which still has one bill per request)

A blanket find-and-replace would have silently broken the discount approval
list. `tsc` caught it because Prisma types the include per model.

### 4.3 A default selection that made the first screenshot look broken

The dual-billing screen initially defaulted to one preselected pathology service
while booting into the hospital entity — so the page opened saying *"1
wrong-entity line(s) selected"* and a ₹0 total. The guard was working; the
default state was nonsense. Fixed by starting with no lines selected. Screenshot
review caught this, tests would not have — the tests assert the guard, not the
first impression.

### 4.4 Same class of Playwright strict-mode trap, third time

`getByPlaceholder("FRN")` matched both the *Code* field (`placeholder="e.g. FRN"`)
and the *Invoice prefix* field (`placeholder="FRN"`), and
`/Combined .* informational/` failed because the rendered text is
`Combined ₹8,088 (informational)` — no space before the parenthesis. Fixed by
addressing fields through their labels and by matching word boundaries. Pattern
worth stating once: **when a locator matches two elements, fix the locator; do
not add `.first()`.**

---

## 5. Migration notes (for a live database)

This is a real schema change, not an additive one. On an existing deployment:

```sql
-- 1. create the entities and their counters
-- 2. backfill every existing bill to the pathology entity (the only biller today)
UPDATE "Bill" SET "entityId" = (SELECT id FROM "BillingEntity" WHERE code = 'PATH');
ALTER TABLE "Bill" ALTER COLUMN "entityId" SET NOT NULL;

-- 3. replace the visit-level uniqueness with (visit, entity)
ALTER TABLE "Bill" DROP CONSTRAINT "Bill_visitId_key";
CREATE UNIQUE INDEX "Bill_visitId_entityId_key" ON "Bill"("visitId", "entityId");

-- 4. bill numbers are assigned going forward; historical rows keep billNo NULL
--    rather than being renumbered (renumbering an issued invoice is worse than a gap)
```

Two deliberate choices: backfill to **pathology** (that is who has been billing),
and **do not renumber** existing bills.

---

## 6. API additions (11 endpoints)

| Method | Path | Purpose |
|---|---|---|
| GET | `/entities` | List legal entities with tax treatment |
| POST | `/entities` | Create an entity (GSTIN checksum + prefix uniqueness enforced) |
| PATCH | `/entities/:code` | Update an entity |
| GET | `/entities/:code/next-numbers` | Next bill and receipt number for the FY |
| POST | `/entities/bills` | Issue a bill; mixed-entity lines → 400 with the owners named |
| GET | `/entities/bills?entityCode=&visitId=` | Bills for an entity or a visit |
| GET | `/entities/bills/by-visit/:visitId` | One visit grouped by entity + combined (informational) |
| POST | `/entities/receipts` | Collect, recording beneficiary vs collector |
| GET | `/entities/settlement` | Inter-entity positions |
| POST | `/entities/settlement/settle` | Record a remittance (cannot exceed the open position) |
| GET | `/entities/revenue` | Revenue, tax and collection split per entity |

---

## 7. Counts after Phase 8

| Metric | Before | After |
|---|---|---|
| Frontend pages | 37 | **39** |
| Backend controllers | 15 | **16** |
| HTTP endpoints | 95 | **106** (+11) |
| Prisma models | 28 | **31** (+3) |
| Backend assertions | 150 | **212** |
| Playwright tests | 47 | **58** |

---

## 8. What I would do next on this thread

1. **Per-entity credit control** — a corporate patient's credit limit belongs to
   the pathology company, not the hospital. Today `creditBlocked` is global.
2. **Refund routing** — a refund on a bill collected by the other entity must
   reverse the inter-entity payable, not just the receipt.
3. **Consolidated patient statement** — one PDF listing both entities' bills for
   a visit, clearly split, for the patient's insurance claim (insurers routinely
   ask for exactly this).
4. **Entity-level discount policy** — hospital discounts should not erode
   pathology revenue; approval thresholds need to be per entity.
