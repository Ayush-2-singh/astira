# SanDose LIMS — ASTM Bridge Setup Guide

**Medonic M51 / Meglumi X3 → SanDose LIMS (NestJS + PostgreSQL + React)**

This is the single, end-to-end guide for taking a fresh checkout of this repository and
importing real analyser results from a file-writing ASTM/HL7 bridge into SanDose, on
Windows or Linux/macOS. No API integration is needed between the bridge and the LIMS:
**the result folder is the contract.**

```
┌──────────────┐   TCP/serial   ┌───────────────┐   one line per test   ┌────────────────────┐
│  Analyser    │ ─────────────► │  lis-bridge   │ ────────────────────► │  Result/           │
│  Medonic M51 │  MLLP :5500    │  (Python)     │   YYYYMMDD_.txt       │  (shared folder)   │
│  Meglumi X3  │  ASTM :5700    │               │                       └─────────┬──────────┘
└──────────────┘                └───────────────┘                                 │ poll / scan
                                                                                   ▼
                                                        ┌──────────────────────────────────┐
                                                        │  SanDose backend                 │
                                                        │  BridgeIngestService → Results   │
                                                        └──────────────────────────────────┘
```

---

## Contents

1. [Requirements](#1-requirements)
2. [Get the code](#2-get-the-code)
3. [Database](#3-database)
4. [Backend `.env`](#4-backend-env)
5. [Install, migrate, seed](#5-install-migrate-seed)
6. [Start the API and verify](#6-start-the-api-and-verify)
7. [Connect the bridge folder](#7-connect-the-bridge-folder)
8. [First import](#8-first-import)
9. [Test master and mapping](#9-test-master-and-mapping)
10. [Link results to samples](#10-link-results-to-samples)
11. [Web UI](#11-web-ui)
12. [Run as a service](#12-run-as-a-service)
13. [Production checklist](#13-production-checklist)
14. [Troubleshooting](#14-troubleshooting)
15. [Reset / re-import](#15-reset--re-import)
16. [Appendix A — Result file contract](#appendix-a--result-file-contract)
17. [Appendix B — API reference](#appendix-b--api-reference)
18. [Appendix C — Security notes](#appendix-c--security-notes)
19. [Appendix D — Verify without hardware](#appendix-d--verify-without-hardware)

---

## 1. Requirements

| Component | Minimum | Notes |
|---|---|---|
| Node.js | 20 LTS (22 recommended) | Vite 7 + NestJS 10 + Prisma 5 |
| PostgreSQL | 14+ (15 in compose) | Docker is the easiest path |
| npm | ships with Node | lockfiles are committed |
| OS | Windows 10/11, Linux, macOS | API + bridge usually on the lab PC |
| Disk | ~500 MB node_modules + DB | results and `DataLog/` grow slowly |

Optional but recommended on the lab PC:

- The two bridge projects (`lis-bridge-medonic`, `lis-bridge-meglumi`) placed at
  `C:\lisbridge\`.
- A shared result folder both bridges write to: `C:\lis-bridge\Result`.

---

## 2. Get the code

```bash
git clone <your-repo-url> sandose-lims
cd sandose-lims
```

Repository layout:

```
sandose-lims/
├── src/                  # React + Vite frontend
├── backend/              # NestJS API + Prisma
│   ├── prisma/           # schema, migrations, seed
│   ├── src/integrations/ # bridge parser + ingest service
│   └── test/             # bridge / e2e / smoke checks
├── docs/                 # this guide, BRIDGE.md, API.md
└── e2e/                  # Playwright tests
```

---

## 3. Database

### Option A — Docker (recommended)

```bash
cd backend
docker compose up -d db
docker ps                     # the db container must be Up
```

This starts PostgreSQL 15 with:

| Setting | Value |
|---|---|
| host / port | `localhost` / `5432` |
| database | `sandose_lims` |
| user / password | `sandose` / `password` |

> Start **only** `db`. A bare `docker compose up -d` also builds the `api` image, which
> is unnecessary when you run the API from source.

### Option B — existing PostgreSQL

Create the database and point `DATABASE_URL` at it:

```sql
CREATE DATABASE sandose_lims;
```

### If port 5432 is already taken

Change the host port mapping in `backend/docker-compose.yml`:

```yaml
ports:
  - "5433:5432"
```

and use `localhost:5433` in `DATABASE_URL`.

---

## 4. Backend `.env`

```bash
cd backend
cp .env.example .env          # Windows: copy .env.example .env
```

Generate a real JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Minimum working `.env` for bridge ingestion:

```ini
DATABASE_URL="postgresql://sandose:password@localhost:5432/sandose_lims?schema=public"
JWT_SECRET="<paste the 64-char output here>"
PORT=3001
FRONTEND_URL="http://localhost:5173"

# ── ASTM bridge ─────────────────────────────────────────
BRIDGE_ENABLED=true
BRIDGE_RESULT_DIR='C:\lis-bridge\Result'
BRIDGE_POLL_MS=5000
BRIDGE_STATE_FILE=./var/bridge-state.json
BRIDGE_MAP_FILE=./var/bridge-map.json
BRIDGE_UNKNOWN_TESTS=create
BRIDGE_DEDUPE_SECONDS=300
```

### Bridge variables

| Variable | Default | Meaning |
|---|---|---|
| `BRIDGE_ENABLED` | `false` | Turns the poller on. Without it only the manual scan endpoint works (and it also refuses). |
| `BRIDGE_RESULT_DIR` | empty | Folder the bridge writes to. Windows: `'C:\lis-bridge\Result'`. Remote PC: `'\\LABPC\lis-bridge\Result'`. |
| `BRIDGE_POLL_MS` | `5000` | How often the folder is scanned. |
| `BRIDGE_STATE_FILE` | `./var/bridge-state.json` | Byte offset per file. Deleting it = re-import everything. |
| `BRIDGE_MAP_FILE` | `./var/bridge-map.json` | Machine parameter → test code mapping. |
| `BRIDGE_UNKNOWN_TESTS` | `skip` | `skip` reports unmapped params; `create` builds a test per unknown parameter (**pilot only**). |
| `BRIDGE_DEDUPE_SECONDS` | `300` | Window in which an identical value is treated as a duplicate. `0` disables. |

Notes:

- In `.env`, wrap Windows paths in **single quotes** (`'C:\lis-bridge\Result'`) so
  backslashes are not treated as escapes.
- `.env` and `backend/var/` are git-ignored — never commit them.
- `MLLP_ENABLED` / `MLLP_PORT` are for analysers that push HL7 directly. The
  file-writing bridges in this guide do **not** need them.

---

## 5. Install, migrate, seed

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy      # creates every table
npm run prisma:seed            # centre, admin user, CX400 panel, reference ranges
```

Seed creates:

| Item | Value |
|---|---|
| Admin login | `admin@lapetos.in` / `Admin@123` |
| Role | `SUPER_ADMIN` |
| Test master | CX400 chemistry panel (`CREAT(ENZ)`, `UREA`, `GLU`, …) |
| Reference ranges | for machine `ASTIRA_CMS-467` |
| Franchises / centre | demo data for the rest of the app |

> Change the admin password after the first login in any shared environment.

---

## 6. Start the API and verify

```bash
npm run start:dev        # watch mode, port 3001
# or, production-style:
npm run build && npm run start:prod
```

Verify:

```bash
curl http://127.0.0.1:3001/api/v1/ready
# {"status":"ready", ...}
```

PowerShell equivalent:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/v1/ready
```

`503 not-ready` means the DB is unreachable — recheck `DATABASE_URL` and `docker ps`.

Health endpoints:

| Path | Meaning |
|---|---|
| `/api/v1/live` | process is alive (always 200) |
| `/api/v1/ready` | DB reachable (503 when not) |
| `/api/v1/health` | human-readable status page |

---

## 7. Connect the bridge folder

Both bridges must write into the **same** folder SanDose watches. Keep each bridge's
own `DataLog` local (diagnostics), and point only `result_dir` at the shared folder.

**Medonic** — `lis-bridge-medonic/config.yaml`:

```yaml
communication:
  mode: "tcp"
  tcp:
    host: "0.0.0.0"
    port: 5500
    framing: "mllp"
    idle_timeout: 600      # 60 caused a reconnect every minute; 0 = never close
machine:
  id: "Medonic_M51-467"
  company_id: "467"
logging:
  log_dir: "DataLog"
  result_dir: 'C:\lis-bridge\Result'
  dedup: true
  include_details: true    # Units / RefRange / Flag — required by SanDose
```

**Meglumi** — `lis-bridge-meglumi/config.yaml`:

```yaml
communication:
  mode: "tcp"
  tcp:
    host: "0.0.0.0"
    port: 5700
    framing: "astm"
    idle_timeout: 0
logging:
  log_dir: "DataLog"
  result_dir: 'C:\lis-bridge\Result'
  include_details: true
orders:
  file: "Orders/pending.json"
```

Checklist:

1. `mkdir C:\lis-bridge\Result`
2. Stop the vendor application (`win_Machine.exe` etc.) and make sure ports
   **5500** and **5700** are free: `netstat -ano | findstr ":5500 :5700"`.
3. Allow the ports through the firewall (admin PowerShell):
   ```powershell
   netsh advfirewall firewall add rule name="LIS Bridge 5500" dir=in action=allow protocol=TCP localport=5500
   netsh advfirewall firewall add rule name="LIS Bridge 5700" dir=in action=allow protocol=TCP localport=5700
   ```
4. If the API runs as a service under a different account, grant that account **read**
   access to `C:\lis-bridge\Result` (or run both as the same user).
5. Start the bridges **before** running a sample.

### Bridge on another PC (UNC share)

Point the API at the share instead of a local path:

```ini
BRIDGE_RESULT_DIR='\\LABPC\lis-bridge\Result'
```

The API's service account needs read permission on the share. Nothing else changes.

---

## 8. First import

With the API running and at least one result file present:

```bash
# 1. login
curl -s -X POST http://127.0.0.1:3001/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@lapetos.in","password":"Admin@123"}'
```

Copy `accessToken` from the response, then:

```bash
curl -s -X POST http://127.0.0.1:3001/api/v1/integrations/bridge/scan \
  -H "Authorization: Bearer <token>"
```

PowerShell:

```powershell
$t = (Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/api/v1/auth/login `
      -ContentType 'application/json' `
      -Body '{"email":"admin@lapetos.in","password":"Admin@123"}').accessToken

Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/api/v1/integrations/bridge/scan `
  -Headers @{Authorization="Bearer $t"}
```

Expected response shape:

```json
{
  "imported": 32,
  "skipped": 0,
  "invalid": 0,
  "unmapped": [],
  "unlinked": 32
}
```

| Field | Meaning |
|---|---|
| `imported` | rows written to `Result` |
| `skipped` | lines the parser rejected (check `DataLog/*_JSON.txt`) |
| `invalid` | malformed lines |
| `unmapped` | machine parameters with no test in the master and no mapping entry |
| `unlinked` | rows stored but not attached to a sample (barcode not registered yet) |

The poller (`BRIDGE_POLL_MS`) does the same thing automatically; the endpoint exists
for the UI's **Scan now** button and for scripted checks.

**Pass criteria for a first run:** `skipped: 0`, `invalid: 0`, `unmapped: []`, and
`imported` equal to the number of tests on the samples. `unlinked > 0` is expected until
samples exist (see §10).

### Login rate limit

`POST /auth/login` allows **5 attempts per minute per IP**. A `429` means wait a minute;
do not retry in a loop.

---

## 9. Test master and mapping

The analyser sends its own parameter names (`WBC`, `NEU%`, `PCT II`, `CREAT(ENZ)`).
SanDose stores tests with its own codes (`BIO-026`, …). Resolution order:

1. `Machine_ParamID` (and the bare parameter) looked up in `BRIDGE_MAP_FILE`:
   ```json
   { "WBC": "BIO-001", "PCT II": "BIO-042" }
   ```
2. Test master by exact `code` or `name` equal to the parameter
   (`code: "WBC"` is the simplest pilot setup).
3. Case/space/punctuation-insensitive match — only when exactly one test matches.
   `uric acid` finds `URIC ACID`; `CREAT` does **not** guess `CREAT(ENZ)`.
4. `BRIDGE_UNKNOWN_TESTS=create` → creates a test named after the parameter,
   department `Biochemistry`, price 0. **Pilot only**: an unknown machine parameter
   must never create a billable master in production.

Unmapped parameters are always reported (scan summary, log, Integrations card) — never
silently stored as `Normal`.

### Three ways to resolve unmapped parameters

**A. Pilot — let the importer create them (fastest)**

```ini
BRIDGE_UNKNOWN_TESTS=create
```

Restart the API, scan again. Each unknown parameter becomes a test.

**B. Mapping file (recommended for production)**

```json
{
  "WBC": "HEM-001",
  "NEU%": "HEM-002",
  "PCT II": "IMM-010"
}
```

Write it to `backend/var/bridge-map.json`, keep `BRIDGE_UNKNOWN_TESTS=skip`, rescan.

**C. From the UI**

**Integrations → ASTM bridge** lists every unmapped parameter with a test picker.
Choosing a test and pressing **Map** calls:

```
PUT /api/v1/integrations/bridge/mapping   { "param": "WBC", "testCode": "HEM-001" }
```

The backend validates the test, writes it **by code** into `BRIDGE_MAP_FILE` (atomic
write) and the next scan imports it. Remove a chip with:

```
DELETE /api/v1/integrations/bridge/mapping?param=WBC
```

---

## 10. Link results to samples

A result is attached by matching the machine's sample ID to:

1. `Sample.barcode` (e.g. `BAR00521`), else
2. `Sample.labNo` + test, else
3. `Sample.labNo`.

`visitId` is copied from the sample so reports can find it.

If nothing matches, the value is **still stored** (never dropped) and counted as
`unlinked`, listed in:

- the scan summary and API log,
- the bridge card (red **Unlinked results** panel),
- `GET /api/v1/workflow/results/unlinked`, grouped per lab number.

Fix: register the order first, or correct the barcode on the analyser and re-send.
Unlinked rows can never appear on a report because no visit owns them.

### Re-link after registering the sample

1. Create the sample/order in the UI with the analyser's barcode.
2. Delete `backend/var/bridge-state.json`.
3. Scan again → `unlinked: 0`.

Deleting the state file re-imports every file in the folder; `BRIDGE_DEDUPE_SECONDS`
protects against identical values being duplicated within the window.

---

## 11. Web UI

Frontend lives in the repository root.

Create `.env` in the root (this file is git-ignored):

```ini
VITE_API_URL=http://127.0.0.1:3001/api/v1
```

```bash
npm install
npm run dev          # http://localhost:5173
```

Sign in with `admin@lapetos.in / Admin@123`.

> Without `VITE_API_URL` the UI runs in **mock/demo mode** — screens work but no real
> data appears. Also make sure the backend's `FRONTEND_URL` matches the dev-server
> origin (`http://localhost:5173`), or the browser blocks login as a CORS failure.

What to check after the first import:

| Screen | Expected |
|---|---|
| Integrations → ASTM bridge | watched folder, last scan time, imported / skipped / unmapped, **Scan now** |
| Unmapped parameters | empty once mapping/`create` is done |
| Unlinked results | empty once samples exist |
| Sample → Result Entry | values, units, ref range, flag as sent by the analyser |
| Validation | machine values arrive as `Entered`, a pathologist validates them |
| Report PDF | `GET /api/v1/integrations/reports/:labNo/pdf` returns 400 until a result is validated |

Flag rules: the analyser's own `H`/`L`/`N` wins; `Critical` when the value is beyond
twice the reference range.

---

## 12. Run as a service

### Windows (NSSM)

```powershell
cd C:\sandose\backend
npm run build

nssm install SanDoseAPI "C:\Program Files\nodejs\node.exe" "C:\sandose\backend\dist\main.js"
nssm set SanDoseAPI AppDirectory "C:\sandose\backend"
nssm set SanDoseAPI AppStdout "C:\sandose\backend\var\api.log"
nssm set SanDoseAPI AppStderr "C:\sandose\backend\var\api.err.log"
nssm start SanDoseAPI
```

The service reads `backend/.env`. Make sure the service account can read
`BRIDGE_RESULT_DIR` and write `backend/var/`.

Task Scheduler alternative: trigger **At startup**, action `node.exe`, argument
`dist\main.js`, "Start in" = `C:\sandose\backend`.

### Linux (systemd)

```ini
# /etc/systemd/system/sandose-api.service
[Unit]
Description=SanDose LIMS API
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/sandose/backend
EnvironmentFile=/opt/sandose/backend/.env
ExecStart=/usr/bin/node dist/main.js
Restart=always
User=sandose

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now sandose-api
```

Serve the built frontend (`npm run build` → `dist/`) with Nginx and set
`FRONTEND_URL` to that public origin.

---

## 13. Production checklist

- [ ] `JWT_SECRET` is a random 32+ byte value, not the example.
- [ ] Admin password changed; demo franchises/centres reviewed or removed.
- [ ] `BRIDGE_UNKNOWN_TESTS=skip` and a reviewed `BRIDGE_MAP_FILE`.
- [ ] `BRIDGE_RESULT_DIR` points at the real folder/share; the API account can read it.
- [ ] Database backed up on a schedule (results + audit rows are the lab record).
- [ ] API behind HTTPS (reverse proxy) and `FRONTEND_URL` set to the real origin.
- [ ] Log rotation for `backend/var/*.log` and the bridges' `DataLog/`.
- [ ] Vendor analyser software stopped/disabled on the lab PC, rollback documented.
- [ ] `npm run test:all` (backend) passes on the deployed revision.

---

## 14. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `/ready` returns 503 | PostgreSQL down or `DATABASE_URL` wrong |
| `ECONNREFUSED 127.0.0.1:5432` | `docker compose up -d db` |
| `imported: 0, unmapped: [...]` | tests missing in master and no mapping → `create` or add mapping |
| `imported: 0, skipped: N` | line parse mismatch → inspect `DataLog/*_JSON.txt` |
| `imported: 0, invalid: N` | malformed bridge lines (missing fields) |
| Results imported but sample shows nothing | barcode on the analyser ≠ `Sample.barcode` / `Sample.labNo` |
| `BRIDGE_RESULT_DIR` read error | wrong path, or the API user cannot read the folder/share |
| Same sample imported twice | `BRIDGE_DEDUPE_SECONDS=0` plus deleted state file |
| Values look stale | bridge build without `EntryDate` fields |
| Login returns 429 | 5 attempts/minute limit — wait 60 s |
| UI shows demo data | `VITE_API_URL` missing in the frontend `.env` |
| Browser blocks login (CORS) | backend `FRONTEND_URL` ≠ dev-server origin |
| Bridge closes the socket every minute | Medonic `idle_timeout: 60` → set `600` (or `0`) |
| `EADDRINUSE :5500` / `:5700` | vendor app or an old bridge still running |

---

## 15. Reset / re-import

| Goal | Action |
|---|---|
| Re-import all files | delete `backend/var/bridge-state.json`, scan again |
| Forget mappings | delete `backend/var/bridge-map.json` |
| Clear imported results only | delete the rows in `Result` you want re-created (state file too) |
| Start the folder fresh | stop the bridges, delete `C:\lis-bridge\Result\*.txt` |
| Bridge duplicate suppression | `DataLog/.seen_results.json` (per bridge) |
| Full DB reset (dev only) | `npx prisma migrate reset` — **destroys all data** |

---

## Appendix A — Result file contract

One file per day per bridge: `Result/YYYYMMDD_.txt`, one line per test, comma-separated
`Key:Value` pairs. Details fields are required for auto-flagging:

```
LabNo:BAR00521,Machine_ID:Medonic_M51-467,Machine_ParamID:Medonic_M51-467_WBC,
Suffix:,Reading:7.38,Result:,EntryDate:20261130103301,CompanyId:467,
Units:10*3/uL,RefRange:3.50-9.50,Flag:N
```

| Field | Meaning |
|---|---|
| `LabNo` | sample barcode / lab number from the analyser |
| `Machine_ID` | bridge machine id (from `config.yaml`) |
| `Machine_ParamID` | `<Machine_ID>_<parameter>`; also used for mapping |
| `Reading` | numeric value |
| `EntryDate` | `YYYYMMDDHHMMSS` |
| `CompanyId` | site/company id |
| `Units`, `RefRange`, `Flag` | details (need `include_details: true`) |

The importer only reads **complete** lines and remembers a byte offset per file, so a
restart never duplicates yesterday's results.

---

## Appendix B — API reference

Base URL: `http://<host>:3001/api/v1`. All endpoints below require a JWT:
`Authorization: Bearer <accessToken>`.

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | `{email,password}` → `{accessToken,user}` |
| POST | `/integrations/bridge/scan` | SUPER_ADMIN, CENTRE_ADMIN, LAB_TECHNICIAN | import now, returns counts |
| GET | `/integrations/bridge/status` | + VIEWER | enabled, dir, last scan, last summary |
| GET | `/integrations/bridge/mapping` | + VIEWER | current parameter → test map |
| PUT | `/integrations/bridge/mapping` | SUPER_ADMIN, CENTRE_ADMIN, LAB_TECHNICIAN | `{param,testCode}` |
| DELETE | `/integrations/bridge/mapping?param=…` | SUPER_ADMIN, CENTRE_ADMIN, LAB_TECHNICIAN | remove a mapping |
| GET | `/integrations/status` | + VIEWER | same status inside the integration board |
| GET | `/workflow/results/unlinked` | clinical roles | unlinked rows grouped per lab number |
| GET | `/integrations/reports/:labNo/pdf` | clinical roles | report PDF, 400 until validated |

Example: token + scan (bash):

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:3001/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@lapetos.in","password":"Admin@123"}' \
  | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken")

curl -s -X POST http://127.0.0.1:3001/api/v1/integrations/bridge/scan \
  -H "Authorization: Bearer $TOKEN"
```

---

## Appendix C — Security notes

- `.env`, `backend/var/`, `node_modules/`, `dist/` are git-ignored — keep it that way.
- The bridge folder is a **trust boundary**: anyone who can write to it can inject
  results. Restrict write access to the bridge service account only.
- `BRIDGE_UNKNOWN_TESTS=create` lets unknown machine parameters create masters.
  Keep it `skip` in production.
- Rotate `JWT_SECRET` only with a planned re-login (all sessions invalidate).
- Machine results arrive as `Entered`; a pathologist must validate before a report can
  print. Never bypass that in production.
- Server-side audit: every scanned chunk creates an `AnalyzerMessage` row with the raw
  lines and the error/skip count.

---

## Appendix D — Verify without hardware

The bridges ship replay tools that run the real parser and writer, so the whole
SanDose path can be proven before the analyser is connected.

```powershell
# Medonic: 31 result lines + an ACK
cd C:\lisbridge\lis-bridge-medonic
python tools\replay.py tests\fixtures\m51_normal.hl7 --out C:\lis-bridge --mllp --show-ack

# Meglumi: 1 result line
cd C:\lisbridge\lis-bridge-meglumi
python tools\replay.py tests\fixtures\x3_pct_result.astm --out C:\lis-bridge --show
```

Then run the scan from §8. Expected on the shipped fixtures: `imported: 32`,
`unmapped: []` (with `create`) and `unlinked: 32` until samples are registered.

SanDose's own checks:

```bash
cd backend
npm run test:bridge                                   # parser + ingest, in-memory Prisma
BRIDGE_RESULT_DIR=./var/bridge-e2e/Result npm run test:bridge:e2e   # real DB, API running
```
