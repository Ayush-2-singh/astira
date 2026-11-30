# Rebrand — itDose LIMS → SanDose LIMS

Done in one pass, everywhere, including the technical names. Nothing in the running
application still says "itDose".

## What changed

| Layer | Before | After |
|---|---|---|
| Wordmark / page titles | itDose, `itDose LIMS` | **SanDose**, `SanDose LIMS` (`Dashboard \| SanDose LIMS`) |
| PWA manifest | `itDose LIMS — Lapetos Healthcare` / `itDose` | `SanDose LIMS — Lapetos Healthcare` / `SanDose` |
| API greeting | `itDose LIMS API running on …` | `SanDose LIMS API running on …` |
| Health payload | `service: 'itdose-lims-api'` | `service: 'sandose-lims-api'` |
| Report PDF footer | `… · itDose LIMS · Lab …` | `… · SanDose LIMS · Lab …` |
| Insurance statement footer | `itDose LIMS · consolidated statement …` | `SanDose LIMS · consolidated statement …` |
| FHIR `CapabilityStatement` | id `itdose-lims-fhir`, name `ItDoseLimsFhir` | id `sandose-lims-fhir`, name `SanDoseLimsFhir` |
| FHIR `Organization` display | `itDose LIMS` | `SanDose LIMS` |
| HL7 MSH sending application | `ITDOSE` | `SANDOSE` |
| UPI payment reference prefix | `ITD-` | `SND-` |
| npm packages | `itdose-lims`, `itdose-lims-backend` | `sandose-lims`, `sandose-lims-backend` |
| Project folder | `itdose-lims/` | `sandose-lims/` |
| Postgres | db `itdose_lims`, user `itdose` | db `sandose_lims`, user `sandose` (docker-compose + `.env` + `.env.example`, same password) |
| Replica test DSNs | `…/itdose` | `…/sandose` |
| S3 buckets | `itdose-lims-reports`, `itdose-reports` | `sandose-lims-reports`, `sandose-reports` |
| Docker image | `itdose-api` | `sandose-api` |
| Hosts | `app.itdose.in`, `api.itdose.in`, `staging.itdose.in` | `app.sandose.in`, `api.sandose.in`, `staging.sandose.in` |
| Browser storage | `itdose_user`, `itdose.offline.queue.v1` | `sandose_user`, `sandose.offline.queue.v1` |
| Docs | README, `docs/*.md`, plan file | all rewritten; plan file renamed `SanDose-LIMS-End-to-End-Plan.md` |

Not touched on purpose: `uploads/` (your original uploaded prototype, kept as-is),
`CLAUDE.md`-style tooling files, and the client brand **Lapetos Healthcare** — that is
the customer's name, not ours.

## If you have already run this project

1. **Folder** — commands now run from `sandose-lims/`. If you have a clone or CI job
   pointing at `itdose-lims/`, rename it (`mv itdose-lims sandose-lims`) or check it out
   again; `node_modules/` moves with it, so no reinstall is needed.
2. **Database** — the Postgres database and role are renamed. On an existing volume:
   ```bash
   docker compose exec db psql -U postgres -c "ALTER DATABASE itdose_lims RENAME TO sandose_lims;"
   docker compose exec db psql -U postgres -c "ALTER ROLE itdose RENAME TO sandose;"
   ```
   On a fresh volume just run `docker compose up -d` — the new names are in
   `docker-compose.yml`. `.env` already points at them.
3. **Browser** — the session key changed, so every signed-in user is logged out once
   (they log in again). Any *unsent* offline phlebotomy queue saved under
   `itdose.offline.queue.v1` is not migrated; drain it before deploying this build.
4. **Payment links** — new links get the `SND-` prefix. Existing `ITD-` references stay
   valid because they are stored strings, not parsed.
5. **Analyzer interfaces** — if an analyzer was configured to send to
   `ITDOSE|LIMS|LAPETOS`, the sender application name is now `SANDOSE`. HL7 v2 readers
   do not route on it, but update the analyzer config to keep the log readable.
6. **ABDM / FHIR** — the `CapabilityStatement` software name and id changed; nothing
   else in the payload did.


## One gotcha found while verifying

The 12 visual baselines were regenerated **from scratch** (deleted, then
`--update-snapshots`) rather than updated in place. Reason: `playwright.config.ts` allows
`maxDiffPixelRatio: 0.01`, and the wordmark is well under 1 % of a full-page screenshot —
so the old `itDose` baselines still "passed" and Playwright never rewrote them. Deleting
first forces the real image to be written. If you ever rebrand again, do the same.
The `fhir-hub.png` baseline also now captures the page with the export toast dismissed.

## Verification of the rename

| Gate | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | clean |
| `npm run build` (frontend) | clean — 484.72 kB / 134.66 kB gzip, 20 precache entries |
| `npm run build` + `tsc --noEmit` (backend) | clean |
| `npm run test:all` (backend) | **467 ✅ / 8 ALL PASS** |
| `npx playwright test` | **81 passed (1.9 m)** — 29 smoke + 37 flows + 3 PWA + 12 visual (baselines regenerated) |
| Running API log | `SanDose LIMS API running on http://localhost:3001/api/v1` |
| Browser | `document.title` = `Dashboard \| SanDose LIMS`; wordmark `SanDose / LAB MANAGEMENT`; `aria-label="SanDose LIMS home"` |
| Manifest served | `name: SanDose LIMS — Lapetos Healthcare`, `short_name: SanDose` |
| FHIR explorer | `"id": "sandose-lims-fhir"`, `"name": "SanDoseLimsFhir"`, title `SanDose LIMS — laboratory record exchange` |
| PDFs (text-extracted with PyMuPDF) | report: `… · SanDose LIMS · Lab LAB-861274` · statement: `SanDose LIMS · consolidated statement for Rahul Verma · visit VIS-8841` |
| Console errors during the checks | 0 |
