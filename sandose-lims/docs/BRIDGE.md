# ASTM Bridge → SanDose LIMS

How results get from an analyser into the ERP, and what to check when a real
machine is connected for the first time.

```
ASTIRA CX400 ──serial COMx / TCP :5000──► lis-bridge.exe ──► Result/YYYYMMDD_.txt
                                                          ──► DataLog/*_Trace.txt (diagnostics)
                                                                    │
                                            backend BridgeIngestService (poll)
                                                                    ▼
                                                       Results + AnalyzerMessage
```

The bridge owns the wire protocol (ENQ/ACK frames, checksums, retries). The LIMS
never talks to the analyser directly; it only reads the bridge's result files.

---

## 1. Lab PC (Windows)

Bridge config (`config.yaml` next to `lis-bridge.exe`):

```yaml
machine:
  id: "ASTIRA_CMS-467"        # becomes Machine_ID in every result line
communication:
  mode: "serial"              # or "tcp"
logging:
  log_dir: "DataLog"
  result_dir: "Result"
  include_details: true       # Units / RefRange / Flag  ← needed for auto-flagging
```

Run the bridge **before** starting a sample on the analyser, then run a sample.
`Result/YYYYMMDD_.txt` gets one line per test:

```
LabNo:BAR00517,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_CREAT(ENZ),
Suffix:,Reading:1.27,Result:,EntryDate:20261125103301,CompanyId:467,
Units:mg/dL,RefRange:0.7-1.1,Flag:H
```

If the line has no `Units`/`RefRange`/`Flag`, the bridge is an older build
(`include_details` off) — imports still work, flags are then computed only when a
reference range exists in the test master.

---

## 2. Backend (.env)

```ini
BRIDGE_ENABLED=true
BRIDGE_RESULT_DIR=C:\lis-bridge\Result     # or \\PC-NAME\lis-bridge\Result
BRIDGE_POLL_MS=5000
BRIDGE_STATE_FILE=./var/bridge-state.json
BRIDGE_MAP_FILE=./var/bridge-map.json
BRIDGE_UNKNOWN_TESTS=skip                  # create = pilot only
BRIDGE_DEDUPE_SECONDS=300
```

The poller only imports **complete** lines and remembers a byte offset per file
(`BRIDGE_STATE_FILE`), so a restart never duplicates yesterday's results. Deleting
that file re-imports everything, which is exactly what "reset" means.

Endpoints (JWT required):

| Method | Path | Roles | What |
|---|---|---|---|
| POST | `/api/v1/integrations/bridge/scan` | SUPER_ADMIN, CENTRE_ADMIN, LAB_TECHNICIAN | Import now, returns counts |
| GET | `/api/v1/integrations/bridge/status` | + VIEWER | Enabled, dir, last scan, last summary |
| GET | `/api/v1/integrations/status` | + VIEWER | Same, inside the integration board |

**Integrations → ASTM bridge** card shows the watched folder, last scan, imported /
duplicate / skipped counts and every unmapped machine parameter, with a **Scan
now** button (calls the same endpoint as the poller).

---

## 3. Mapping machine parameters to tests

The analyser sends its own parameter names (`CREAT(ENZ)`, `UREA`, `GLU`), the
LIMS stores tests with its own codes (`BIO-026`, …). Resolution order:

1. `Machine_ParamID` and bare param looked up in `BRIDGE_MAP_FILE`:
   ```json
   { "CREAT(ENZ)": "BIO-026", "UREA": "BIO-014", "GLU": "BIO-014" }
   ```
2. Test master by exact `code` or `name` equal to the parameter
   (`code: "CREAT(ENZ)"` also works — simplest for a pilot).
3. Same, ignoring case, spaces and punctuation — but only when exactly one test
   matches. `uric  acid` finds `URIC ACID`; `CREAT` does **not** guess
   `CREAT(ENZ)`, that needs a mapping entry.
4. `BRIDGE_UNKNOWN_TESTS=create` → creates a test named after the parameter,
   department `Biochemistry`, price 0. **Pilot only** — do not leave this on in
   production, it would let an unknown machine parameter create billable masters.

Unmapped parameters are reported in the scan summary, the log and the bridge card
on **Integrations**, never silently dropped as `Normal`.

### Linked vs unlinked results

A result is only useful once it points at a sample. The importer links a bridge line
by the machine's sample ID against `Sample.barcode` (`BC-861305-01`) **or**
`Sample.labNo` (`LAB-861305`) and stores `visitId` so the report can find it.

If neither matches (typo, order not registered yet, wrong ID typed on the analyser)
the value is still stored — never dropped — but it is counted as **unlinked** and
surfaced in three places:

- the scan summary/toast (`… · N unlinked`) and the API log,
- the bridge card (`Unlinked results` stat plus a red panel listing each lab number
  with its values and timestamps),
- `GET /api/v1/workflow/results/unlinked`, grouped per lab number.

To fix: register the order first, or correct the sample ID on the analyser and
re-send. Unlinked rows can never appear on a report because no visit owns them.

### Mapping from the UI

The bridge card lists every unmapped parameter with a test picker. Choosing a test
and pressing **Map** calls `PUT /api/v1/integrations/bridge/mapping`; the backend
validates the test against the master, stores it **by code** in `BRIDGE_MAP_FILE`
(atomic write, parent folder created) and the next scan imports it. Mapped pairs
show as chips with a remove button (`DELETE .../bridge/mapping?param=…`), so the
file never has to be edited by hand on the lab PC.

`npm run prisma:seed` pre-loads the CX400 chemistry panel with codes equal to the
machine's own parameter names (`CREAT(ENZ)`, `UREA`, `URIC ACID`, `GLU`,
`ALT (SGPT)`, `AST (SGOT)`, `ALP`, `T.BIL`, `D.BIL`, `TP`, `ALB`, `CHOL`, `TG`,
`HDL`, `CALCIUM`, `NA+`, `K+`) plus reference ranges for `ASTIRA_CMS-467` — so a
fresh install can import a sample without any mapping work. Confirm the exact
spelling on the analyser's printout; anything different shows up as unmapped.

---

## 4. Where the result lands

- `Result` row: `labNo`, `testId`, `value`, `unit`, `refLow`, `refHigh`, `flag`,
  `machine`, `status = Entered` (so a pathologist still validates it).
- Sample link: by `Sample.barcode == LabNo`, else `Sample.labNo + testId`, else
  `Sample.labNo`. `visitId` is copied from the sample so the report finds it.
  No sample found → stored but **unlinked** (counted, listed on the card and at
  `GET /workflow/results/unlinked`); the value is never lost.
- Review → validate → dispatch happen on the live screens, not in demo state:
  Result Entry (manual entry included), Validation (e-signature) and Dispatch.
  The report PDF (`GET /integrations/reports/:labNo/pdf`) returns HTTP 400 until
  at least one result of that lab number is validated, and prints only
  validated/dispatched rows — an unsigned machine value can never reach a report.
- `AnalyzerMessage` row per scanned file chunk: protocol `ASTM`, messageType
  `BRIDGE`, raw lines kept for audit, `error` shows the skipped count.
- Flag: the analyser's own `H`/`L`/`N` wins; `Critical` when the value is beyond
  twice the reference range.

---

## 5. First run with a real machine — checklist

1. **Register the sample in the LIMS with the analyser's barcode.** The machine
   sends `BAR00517`; the LIMS must have a Sample with `barcode = BAR00517`
   (otherwise the result is stored unattached).
2. **Make the tests exist.** Either create them in Masters with `code` equal to
   the machine parameter, or write `var/bridge-map.json`.
3. Start bridge → run one sample → confirm a new line in `Result/`.
4. Start backend with `BRIDGE_ENABLED=true` (or press `POST /bridge/scan`).
5. Check the scan response: `imported` should equal the number of tests on the
   sample; `unmapped` should be empty.
6. Open the sample in the UI: values, units and flags should match the analyser.

### Verify the whole path without the analyser

```bash
cd backend
npx prisma migrate deploy && npm run prisma:seed      # seeds the CX400 panel + ranges
BRIDGE_ENABLED=true BRIDGE_RESULT_DIR=./var/bridge-demo/Result npm run start:dev

# second terminal
API_URL=http://127.0.0.1:3001 BRIDGE_RESULT_DIR=./var/bridge-demo/Result \
  npm run test:bridge:e2e
```

That script registers a patient, creates an order for `CREAT(ENZ)` / `UREA` / `GLU`,
writes a bridge-shaped result file into the watched folder, scans, and asserts the
`Result` rows came back attached to the samples with the right unit, reference
range and flag (plus one deliberately unknown parameter). `npm run test:bridge`
runs the same parser/ingest logic with an in-memory Prisma stub — no database needed.

To prove the **UI** path too (JWT sign-in, authenticated calls, the bridge card),
run the SPA against that API and drive headless Chrome:

```bash
# terminal 1: API as above, with FRONTEND_URL matching the dev server
FRONTEND_URL=http://localhost:5173 BRIDGE_POLL_MS=600000 npm run start:dev
# terminal 2
VITE_API_URL=http://localhost:3001/api/v1 npm run dev
# terminal 3
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-smoke about:blank
RESULT_DIR=./var/bridge-demo/Result APP_URL=http://localhost:5173 npm run test:bridge:smoke
```

The smoke check clears storage, expects the sign-in screen, signs in with the
seeded admin, opens **Integrations**, reads the real watched folder from the card,
presses **Scan now** and asserts the imported / skipped / unmapped counters. It
then maps the unmapped parameter from the card (and unmaps it), registers a patient,
creates an order from the real test master and confirms the order exists server-side,
loads the collection / result-entry / validation / dispatch screens, and finally
plants a bad token to confirm a 401 returns to sign-in.
`FRONTEND_URL` must match the dev-server origin or the browser blocks the login
call as a CORS failure.

### Troubleshooting

| Symptom | Cause |
|---|---|
| `imported: 0, unmapped: [...]` | tests missing in master / no mapping entry |
| `imported: 0, skipped: N` | parse mismatch in the line — check `DataLog/*_JSON.txt` |
| `BRIDGE_RESULT_DIR` read error | Windows path wrong, or the API user cannot read the share |
| Results imported but sample shows nothing | barcode in machine ≠ `Sample.barcode` |
| Same sample imported twice | `BRIDGE_DEDUPE_SECONDS` set to 0 and state file deleted |
| Values look stale | bridge wrote an older build without `EntryDate` fields |

Note on Windows: run the API and the bridge on the same machine (or point
`BRIDGE_RESULT_DIR` at a UNC share) — the bridge has no HTTP client by design.
