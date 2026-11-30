# Phase 10 — HL7 FHIR R4/R5 interoperability (ABDM / NRCeS)

**Status: implemented, tested and verified.** Build 6.14 s · backend **467 assertions ALL PASS**
(157 of them FHIR) · Playwright **81 passed (1.8 m)** · TypeScript clean on both projects ·
13 new API endpoints answering on a live server.

Phase 1–9 built a laboratory that works *inside* the four walls: registration, worklist,
results, billing, credit, insurance. Phase 10 is the first phase whose consumer is not in the
room. The consumer is a government gateway, a hospital HIS, an insurer, or the patient's own
health locker — and it will not read a PDF.

The design decision that shapes everything below:

> **The website does not "become" FHIR. It keeps showing plain language, and renders FHIR
> underneath it.** The person at the counter never meets a `resourceType`. The data does.

There are two audiences for the same data, so there are two surfaces for it:

| Audience | Surface | Language |
|---|---|---|
| Manager, owner, front desk | `/interop/fhir`, `/interop/fhir-mapping`, `/interop/consent` | plain: "13 resources", "82 % ready", "2 consents active" |
| HIS integration engineer, auditor, ABDM reviewer | `/interop/fhir-resources` | exact JSON payload, R4 and R5 side by side |

---

## 1. What was built

| Piece | File | Purpose |
|---|---|---|
| Resource model | `backend/src/fhir/fhir-model.ts` | R4 + R5 resource/element types actually used |
| Terminology | `backend/src/fhir/fhir-terminology.ts` | LOINC tests, SNOMED specimens, ICD-10 diagnoses, UCUM units, ABDM purpose-of-use codes |
| Builders | `backend/src/fhir/fhir-builders.ts` | Patient, Encounter, Observation, DiagnosticReport, ServiceRequest, Specimen, Organization, Practitioner, Consent, Composition, Bundle, CapabilityStatement |
| Validator | `backend/src/fhir/fhir-validator.ts` | structural + NRCeS profile checks, R4/R5 aware, severity split |
| Service | `backend/src/fhir/fhir.service.ts` | DB read → FHIR build → validate → serialise |
| API | `backend/src/fhir/fhir.controller.ts` | 13 endpoints, JWT-guarded, `/r4` and `/r5` in the path |
| Schema | `prisma/schema.prisma` | `ConsentArtefact` (34th model) — grant, purpose, HI types, validity window, status |
| Checks | `backend/test/fhir.check.js` | **157 assertions** across builders, validator, terminology, version deltas |
| Frontend mirror | `src/lib/fhir.ts` | the same builders in the browser, so the explorer can demo without a DB |
| Screens | `src/features/interop/{FhirHub,FhirExplorer,FhirMapping,AbdmConsent}.tsx` | the 4 pages |
| e2e | `e2e/{smoke,flows,visual}.spec.ts` | 4 routes + 9 flows + `fhir-hub.png` baseline |

Counts after Phase 10: **34 Prisma models, 17 controllers, 129 endpoints, 467 backend
assertions, 81 Playwright tests, 43 pages in 9 groups.**

---

## 2. The 13 resources, and why each one exists

A FHIR export is not a dump of tables. It is a graph with a fixed spine:

```
Organization ──┐
Practitioner ──┼──> Encounter ──> ServiceRequest ──> Specimen
Patient ───────┘        │                             │
                        ├──> Observation  (one per analyte)
                        └──> DiagnosticReport ──> Composition ──> Bundle (document)
```

| # | Resource | Ours | Carries |
|---|---|---|---|
| 1 | `Patient` | `Patient` | name, age → `birthDate` (year precision only), gender, phone, `ABHA` identifier, `PT-000481` as the local `MR` identifier |
| 2 | `Encounter` | `Visit` | OPD/IPD class, status, period, `participant` = Dr Anjali Rao |
| 3 | `ServiceRequest` | `TestOrder` | the ordered panel/billable test, LOINC-coded |
| 4 | `Specimen` | `Sample` | barcode as `accessionIdentifier`, specimen type SNOMED-coded |
| 5 | `Observation` | `Result` | value + UCUM unit, LOINC code, reference range, `interpretation` High/Low/Normal, **exactly one `value[x]`** |
| 6 | `DiagnosticReport` | report header | `status`, `issued` (full instant), `result[]` → Observations |
| 7 | `Bundle` (`collection`) | one visit | the search-set export |
| 8 | `Bundle` (`document`) | a signed report | first entry **must** be `Composition` |
| 9 | `Composition` | report front page | section per discipline, entry links |
| 10 | `Consent` | `ConsentArtefact` | ABDM consent: purpose, HI types, patient, grantee, window |
| 11 | `Organization` | lab entity | centre 13817, GSTIN, address |
| 12 | `Practitioner` | doctor / pathologist | NMC registration as identifier |
| 13 | `CapabilityStatement` | the server itself | what `/r4` and `/r5` claim to support; `fhirVersion` 4.0.1 / 5.0.0 |

The demo export from the hub is these resources for visit VIS-8841:

> **R4 Bundle built — 10 resources | 0 error(s), 0 warning(s)**  · R5 identical count.

---

## 3. R4 and R5 are rendered from one model, not two codebases

The two releases differ in ways that break naive exporters. The deltas below are the ones
that actually bite, and each is a passing assertion in `fhir.check.js`:

| Area | R4 (`4.0.1`) | R5 (`5.0.0`) | Handling |
|---|---|---|---|
| `Encounter.status` | `arrived`, `triaged`, `finished` | those removed; `completed` added | status table per version; "Dispatched" → `finished` (R4) / `completed` (R5) |
| `Consent` provision | `provision.type` = `permit`/`deny` | `provision.action` = `permit`/`deny` | builder switches on version |
| `CapabilityStatement.fhirVersion` | `4.0.1` | `5.0.0` | per-version builder |
| `meta.profile` | `…/fhir/r4/StructureDefinition/…` | `…/fhir/r5/StructureDefinition/…` | NRCeS profile URL rewritten per version |
| `Observation.issued` / `DiagnosticReport.issued` | — | — | always a full instant, never a date |

`validateBothVersions()` builds both and reports per version, which is how the explorer's
verdict line is produced:

> `R4 · valid` `R5 · valid` — *"Portable: this resource is valid in both releases, so it can be
> sent to any consumer."*

**Primary version is R4**, because ABDM's published HIP/HIU APIs are R4 today. R5 is emitted
on request — `GET /api/v1/fhir/r5/...` — and validated continuously, so the day a gateway
moves, only the switch moves.

---

## 4. Validator: honest scores, no invented green

`checkProfile` skips `Bundle` and `CapabilityStatement` because **NRCeS does not profile
them**. Before that fix every clean export carried a bogus "profile not found" warning, which
is worse than no validator at all.

The hub's readiness scorecard is 11 checks, **9 pass = 82 %**. The two that do not are
deliberately visible and are configuration, not code:

| To do | Why it is not code |
|---|---|
| ABDM gateway credentials (HIP/HIU client ID, key) | issued by ABDM after facility registration; we cannot self-provision |
| e-invoice / IRN on the same document | IRP registration + NIC credentials |

Two more honest numbers, from `/interop/fhir-mapping`:

- **Fields mapped 15 / 18 = 83 %.** The three that are not: `QC Observation` (planned),
  and two billing columns marked **excluded** — *a bill amount is not clinical data and must
  not travel in a clinical bundle*.
- **LOINC coverage 100 %** of reportable tests, **UCUM 88 %** of analytes that carry a range.

---

## 5. Consent is a screen, because that is where ABDM actually fails

ABDM's Health Data Management Policy is a consent architecture, not a data format. A lab that
can serialise `Patient` perfectly but cannot answer *"who may read this, for what purpose,
until when, and has it been revoked?"* is not interoperable.

`/interop/consent` holds four artefacts: **2 active · 1 expired · 1 revoked**.

- Grant form: patient, purpose of use, recipient, validity window, HI types (DiagnosticReport,
  Observation, Prescription, …) — the ABDM fields, in the order ABDM asks for them.
- Active rows expose **Revoke**; expired and revoked rows do not — a revoked consent cannot be
  re-revoked, and the API returns 409 if you try.
- Side-by-side R4/R5 JSON of the same artefact shows `provision.type` vs `provision.action`.

The visible effect in the demo: 2 active → grant one → **3 active**.

---

## 6. What a normal user actually reads

The plain panel on `/interop/fhir-resources` is written to be readable by a manager who will
never read JSON:

> *"A single measured result — 9.4 g/dL haemoglobin — with its unit in UCUM, the reference
> range, and a flag saying it is low. This is the resource a clinician or an insurer actually
> reads."*

No page puts `resourceType`, `meta.profile`, `valueQuantity` or a LOINC code in a headline.
Codes live in `<code>` chips and JSON panels, where the engineer looks for them.

---

## 7. Verification (all re-run for this document)

| Gate | Command | Result |
|---|---|---|
| Backend types + build | `npm run build` (in `backend/`) | clean |
| FHIR checks | `npm run test:fhir` | **157 ✅** |
| Backend, all suites | `npm run test:all` | **467 ✅, ALL PASS** |
| Frontend types | `npx tsc --noEmit` | clean |
| Production build | `npm run build` | 484.70 kB / **134.66 kB gzip** · css 68.45 kB · 20 precache entries |
| e2e, full suite | `npx playwright test` | **81 passed (1.8 m)** = 29 smoke + 37 flows + 3 PWA + 12 visual |
| API, live | `node dist/main.js` then `curl` | 13 routes mapped; all FHIR routes **401** unauthenticated; `/health` → `200 {"status":"degraded","database":"unavailable"}` |

Route registration, read from the running server's own log:

```
Mapped {/api/v1/fhir/metadata, GET}
Mapped {/api/v1/fhir/compliance, GET}      Mapped {/api/v1/fhir/mapping, GET}
Mapped {/api/v1/fhir/terminology, GET}     Mapped {/api/v1/fhir/terminology/loinc/:code, GET}
Mapped {/api/v1/fhir/validate, POST}       Mapped {/api/v1/fhir/consent, GET|POST}
Mapped {/api/v1/fhir/consent/:id/revoke, POST}
Mapped {/api/v1/fhir/:version/Patient/:patientId, GET}
Mapped {/api/v1/fhir/:version/Patient/:patientId/$everything, GET}
Mapped {/api/v1/fhir/:version/Encounter/:visitId, GET}
Mapped {/api/v1/fhir/:version/Observation, GET}
Mapped {/api/v1/fhir/:version/DiagnosticReport, GET}
Mapped {/api/v1/fhir/:version/Bundle/visit/:visitId, GET}
```

### Limitation, stated plainly

**No PostgreSQL in this environment (no root), so no DB-backed FHIR response was executed.**
`/health` reports `degraded / database unavailable`, and every FHIR endpoint answers `401`
before it ever reaches Prisma. What *is* verified for real: the builders, validator,
terminology and version handling (157 assertions on the compiled `dist/`), and the entire
frontend against the same builder code running in the browser. The DB read path
(`fhir.service.ts` → `prisma.visit.findUnique` → builders) is typechecked and compiled but
not run end-to-end here; it needs `docker compose up -d` on a machine with Docker.

---

## 8. Flow, for the person who has three minutes

1. **`/interop/fhir` — "Are we ready?"** 13 resources, 82 % scorecard, the two open items
   named, the resource inventory, the R4/R5 delta table, the endpoint list, one export button
   that proves the payload.
2. **`/interop/fhir-resources` — "What exactly do they get?"** pick a patient, pick a resource,
   read JSON on the left and plain English on the right, with a per-version verdict.
3. **`/interop/fhir-mapping` — "Where do our fields go?"** 18 rows, honest 83 %, then the
   code systems that make the data comparable.
4. **`/interop/consent` — "Who is allowed to read it?"** four artefacts, grant and revoke,
   R4/R5 JSON of the same consent.

The group sits under **Interoperability** in the top navigation, and is reachable from the
Administrator → Integrations hub.
