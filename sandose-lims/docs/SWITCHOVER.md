# Switchover — moving a lab off its current LIMS

Written for the person who has to stand in front of a lab owner and answer
"what happens to the data I already have?"

The software part of this is small and tested. The process part is the product.

---

## 1. What is built

| Piece | Where | Status |
|---|---|---|
| CSV parser + normalisers (RFC 4180, BOM, `;` / tab, CRLF, quoted commas) | `backend/src/migration/migration-importer.ts` | done, 52 assertions |
| Dry run: `POST /api/v1/migration/preview` | `backend/src/migration/migration.controller.ts` | done, admin-only |
| Cutover plan + parity table: `GET /api/v1/migration/plan` | same | done |
| Switchover screen | `src/features/admin/Switchover.tsx` → `/administrator/switchover` | done, 3 e2e + visual baseline |
| Shipped sample export | `docs/samples/patient-export.csv` | done — the test suite runs this file |
| **Commit endpoint** (`POST /migration/commit`) | — | **not built** (see §5) |

Nothing in the importer writes to the database. `preview` reads a string and returns an opinion.

## 2. The three rules the importer will not break

1. **Formats are corrected; facts are not.** `M` → `Male`, `22/11/2026` → `2026-11-22`,
   `+91 98123 45678` → `9812345678`, `91123456789012` → `91-1234-5678-9012`. A missing
   age, a missing rate, an unreadable sex stays empty and comes back as a warning.
2. **A rejected row is returned, never dropped.** Every issue carries `row`, `column`,
   a machine `code` (`invalid_age`, `duplicate_patient_no`, `missing_price`, …), a
   human sentence, and the offending `value`. The lab fixes its own file; we do not
   silently invent a patient's sex or zero a test's rate.
3. **Money is not guessed.** A test with no rate is an **error**, not a warning:
   importing it would print a ₹0 bill that reads as paid. A commission above 100 % is
   zeroed and flagged. A negative credit limit becomes 0 (cash only).

Idempotency is by natural key — patient number, test code, referrer code. Re-running
the same file reports duplicates instead of doubling the master.

## 3. The dry-run report, in full

The shipped sample (`docs/samples/patient-export.csv`) is a six-row export with the
dirt a real export contains — a UTF-8 BOM, a quoted comma in a name, `M/F/O` sex codes,
`dd/mm/yyyy` dates, `31/02/2026`, a 13-digit ABHA, an 11-digit phone with a leading
zero, an unknown sex code `U`, a `Maybe` in the consent column and a duplicated patient
number. Result:

| | |
|---|---|
| Rows read | 6 |
| Ready to import | 4 |
| Need attention | 2 |
| Warnings (imported with a blank) | 7 |
| Blocking errors | 2 — `missing_name`, `duplicate_patient_no` |
| Columns not mapped | `REMARKS`, `RATE TYPE` (named in the report, not silently ignored) |

Both the backend test suite and the screen state these numbers; a test asserts the
shipped CSV and the inline fixture produce byte-identical output, so the page cannot
drift from the API.

## 4. The cutover — eight steps, ~6 weeks

1. Freeze the old system for new registrations (1 day) — one ledger during the switch.
2. Export masters as **CSV**, not PDF (2 hours).
3. Dry-run the import and fix the source file (1 hour).
4. Reconcile counts and spot-check 20 rates + one month of bills (half a day).
5. Commit inside one transaction (30 min).
6. Historic reports into the 7-year archive; old bills become **opening balances**, never
   re-issued invoices — otherwise GST reports count the same sale twice (**high risk**).
7. Parallel run on twenty real patients against a paper register (3 days).
8. Go live; keep the old system read-only and powered for 30 days, then retire it in
   writing. Rollback is "read from the old system while we fix", not "undo the import".

## 5. Not built, on purpose

- **`POST /migration/commit`** — the write path. It needs a real PostgreSQL to be
  honest about transactions, and this environment has none (`/api/v1/ready` returns 503
  for exactly that reason). Building it against no database would be a claim, not a
  feature. The dry run, the parser and the normalisers are the parts that decide whether
  a lab trusts the import; they are done and tested.
- **Send-out (outsourced) test tracking** and **structured synoptic reporting** —
  the two "decision needed" rows in the parity table. Both should be priced before
  go-live, not discovered in month two.

## 6. Asking the old vendor for the exit

Five files, in writing: master export in CSV · audit trail of result edits for 12
months · report archive with original dates · opening balances per referrer · notice
period and data-return clause. A vendor who cannot produce these is telling you
something about the next five years.
