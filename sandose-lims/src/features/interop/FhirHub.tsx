import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import {
  VERSION_DELTAS,
  buildBundle,
  buildCapabilityStatement,
  buildDiagnosticReport,
  buildEncounter,
  buildObservation,
  buildOrganization,
  buildPatient,
  buildPractitioner,
  buildSpecimen,
  validate,
  validateBothVersions,
  type FhirVersion,
  type FhirResource,
} from "@/lib/fhir";
import {
  mockFhirCompliance,
  mockFhirInventory,
  mockFhirPatients,
  mockFhirResults,
  mockFhirVisit,
} from "@/lib/mockData";
import type { ToastState } from "@/lib/types";

/**
 * FHIR hub — the "are we actually exchangeable?" screen.
 *
 * Written for two audiences at once. A manager reads the plain-language flow and
 * the readiness score; an engineer reads the version switch, the delta table and
 * the endpoint list. The score is computed from the same list that is displayed,
 * so nobody has to trust a headline number.
 */

const score = Math.round((mockFhirCompliance.filter((i) => i.status === "pass").length / mockFhirCompliance.length) * 100);

const STEPS = [
  {
    n: 1,
    title: "The patient consents",
    body: "A consent artefact records who may read the record, for which purpose and until when. Nobody can pull data without it.",
  },
  {
    n: 2,
    title: "The government asks for one patient",
    body: "The request is a GET on /fhir/r4/Patient/{id}/$everything — one call, not five screens scraped.",
  },
  {
    n: 3,
    title: "We translate and validate",
    body: "Our rows become FHIR resources, then our validator runs the same checks a gateway would: required fields, code systems, reference integrity.",
  },
  {
    n: 4,
    title: "One Bundle goes out",
    body: "Patient, encounter, orders, samples, results and the report travel together, each with its own LOINC/SNOMED code and its NRCeS profile.",
  },
];

const ENDPOINTS = [
  { method: "GET", path: "/fhir/metadata", what: "CapabilityStatement — what this server can do" },
  { method: "GET", path: "/fhir/r4/Patient/{id}", what: "One patient, identifiers included" },
  { method: "GET", path: "/fhir/r4/Patient/{id}/$everything", what: "The whole record in one Bundle" },
  { method: "GET", path: "/fhir/r4/Encounter/{visitNo}", what: "The visit, status translated for R4" },
  { method: "GET", path: "/fhir/r4/Observation?labNo=", what: "Every result of a lab number, LOINC-coded" },
  { method: "GET", path: "/fhir/r4/DiagnosticReport?labNo=", what: "The report plus its PDF" },
  { method: "GET", path: "/fhir/r4/Bundle/visit/{visitNo}", what: "A document Bundle, Composition first" },
  { method: "POST", path: "/fhir/validate", what: "Validate a resource — returns an OperationOutcome" },
  { method: "GET", path: "/fhir/compliance", what: "The scorecard on this page, as JSON" },
];

export function FhirHubTool({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [version, setVersion] = useState<FhirVersion>("R4");
  const [exported, setExported] = useState<{
    version: FhirVersion;
    bundle: FhirResource;
    errors: number;
    warnings: number;
    notes: string[];
  } | null>(null);

  const patient = mockFhirPatients[0];
  const versionNote = version === "R4" ? "ABDM and NRCeS publish R4 today, so R4 is the safe default." : "R5 is generated from the same data, translated where the two releases differ.";

  const runExport = () => {
    const observations = mockFhirResults.map((r) => buildObservation(r, patient, mockFhirVisit, version));
    const resources = [
      buildPatient(patient, version),
      // The organization and practitioner travel with the record so every
      // reference inside the Bundle resolves — no dangling pointers.
      buildOrganization(version),
      buildPractitioner(version),
      buildCapabilityStatement(version),
      buildEncounter(mockFhirVisit, patient, version),
      buildSpecimen(mockFhirVisit, patient, version),
      ...observations,
      buildDiagnosticReport(mockFhirVisit, patient, observations, version),
    ];
    const bundle = buildBundle("collection", resources, version);
    const result = validate(bundle, version);
    setExported({
      version,
      bundle,
      errors: result.errors,
      warnings: result.warnings,
      notes: result.issues.filter((i) => i.severity !== "information").map((i) => `${i.expression}: ${i.diagnostics}`),
    });
    notify(
      `Sample ${version} export built: ${resources.length} resources, ${result.errors} error(s), ${result.warnings} warning(s).`,
      result.errors ? "error" : "success",
    );
  };

  const coverageNote = useMemo(() => {
    const all = mockFhirInventory.length;
    return `${all} resource types in the exchange set`;
  }, []);

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Interoperability</span>
            <p>
              The government does not ask for screenshots — it asks for <strong>HL7 FHIR</strong> resources: coded,
              validated, packaged. This section is how SanDose speaks that language, and what a normal user should
              expect to see when a patient or an insurer asks for a record.
            </p>
          </div>
          <div className="fhir-version-switch" role="tablist" aria-label="FHIR version">
            {(["R4", "R5"] as FhirVersion[]).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={version === v}
                data-testid={`fhir-version-${v}`}
                className={`fhir-version${version === v ? " fhir-version-active" : ""}`}
                onClick={() => setVersion(v)}
              >
                <strong>{v}</strong>
                <small>{v === "R4" ? "ABDM binding" : "Forward compatible"}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="entity-banner" data-testid="fhir-version-note">
          <Icon name="info" size={15} />
          <span>{versionNote} One internal model, two projections — the JSON changes, the data does not.</span>
        </div>

        <div className="summary-grid">
          <div className="summary-card summary-card-accent">
            <span>Readiness</span>
            <strong data-testid="fhir-score">{score}%</strong>
            <small>{mockFhirCompliance.filter((i) => i.status === "pass").length} of {mockFhirCompliance.length} checks passing</small>
          </div>
          <div className="summary-card">
            <span>Resources</span>
            <strong data-testid="fhir-resource-count">{mockFhirInventory.length}</strong>
            <small>{coverageNote}</small>
          </div>
          <div className="summary-card">
            <span>Primary version</span>
            <strong data-testid="fhir-primary-version">R4</strong>
            <small>4.0.1 · R5 also served</small>
          </div>
          <div className="summary-card">
            <span>Version deltas</span>
            <strong data-testid="fhir-delta-count">{VERSION_DELTAS.length}</strong>
            <small>documented, translated in code</small>
          </div>
        </div>
      </section>

      {/* ── Plain-language flow ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>How a government request actually works</h2>
            <p>Four steps, in the order they happen. If any step is missing, the exchange is not compliant — not slow, not compliant.</p>
          </div>
          <StatusBadge status="Consent-gated" />
        </div>
        <div className="fhir-steps" data-testid="fhir-flow">
          {STEPS.map((s) => (
            <div className="fhir-step" key={s.n}>
              <span className="fhir-step-n">{s.n}</span>
              <strong>{s.title}</strong>
              <p>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Scorecard ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Readiness scorecard</h2>
            <p>Computed from the code, not claimed: each row links to something that exists and can be demonstrated.</p>
          </div>
        </div>
        <div className="fhir-checks">
          {mockFhirCompliance.map((item) => (
            <div className={`fhir-check fhir-check-${item.status}`} key={item.id} data-testid={`fhir-check-${item.id}`}>
              <span className="fhir-check-chip">{item.status === "pass" ? "Ready" : "To do"}</span>
              <div>
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </div>
            </div>
          ))}
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> Two rows are configuration, not code: ABDM gateway credentials and HFR facility registration.
          </span>
          <button className="button button-primary" type="button" onClick={runExport} data-testid="fhir-export">
            <Icon name="download" size={16} /> Run a sample {version} export
          </button>
        </div>
        {exported && (
          <div className="fhir-export-result" data-testid="fhir-export-result">
            <strong>
              {exported.version} Bundle built — {exported.bundle.entry ? (exported.bundle.entry as unknown[]).length : 0} resources
            </strong>
            <span>
              {exported.errors} error(s), {exported.warnings} warning(s) · validated with the same rules the gateway applies
            </span>
            {exported.notes.length > 0 && (
              <ul className="fhir-export-notes" data-testid="fhir-export-notes">
                {exported.notes.slice(0, 4).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            <small>Preview it resource by resource on the Resource Explorer page.</small>
          </div>
        )}
      </section>

      {/* ── R4 vs R5 ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>R4 vs R5 — what actually changes</h2>
            <p>
              Only a handful of elements differ for the data we exchange. They are listed here once, translated in code, and
              checked by the validator per version.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Element</th>
                <th>R4</th>
                <th>R5</th>
                <th>How we handle it</th>
              </tr>
            </thead>
            <tbody data-testid="fhir-deltas">
              {VERSION_DELTAS.map((d) => (
                <tr key={d.element}>
                  <td className="mono">{d.element}</td>
                  <td>{d.r4}</td>
                  <td>{d.r5}</td>
                  <td>{d.handling}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Resource inventory ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>What we send, and why</h2>
            <p>One row per FHIR resource. The middle column is the version a receptionist would understand.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>FHIR resource</th>
                <th>In plain words</th>
                <th>Fed from</th>
              </tr>
            </thead>
            <tbody data-testid="fhir-inventory">
              {mockFhirInventory.map((r) => (
                <tr key={r.resource}>
                  <td className="mono">{r.resource}</td>
                  <td>{r.purpose}</td>
                  <td>{r.used}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Endpoints ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Endpoints</h2>
            <p>
              Read-only by design: external systems can fetch a record, never write one. Every call sits behind JWT and, for ABDM,
              behind a consent artefact id.
            </p>
          </div>
          <StatusBadge status="Read-only" />
        </div>
        <div className="fhir-endpoints" data-testid="fhir-endpoints">
          {ENDPOINTS.map((e) => (
            <div className="fhir-endpoint" key={e.path}>
              <span className={`fhir-method fhir-method-${e.method.toLowerCase()}`}>{e.method}</span>
              <code>{e.path.replace("r4", version.toLowerCase())}</code>
              <small>{e.what}</small>
            </div>
          ))}
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="lock" size={14} /> CapabilityStatement advertises read + search only — a claim we can keep.
          </span>
        </div>
      </section>
    </div>
  );
}

/** Renders one resource plus its verdict in both versions — used by the explorer. */
export function versionVerdict(resource: FhirResource) {
  const both = validateBothVersions(resource);
  return {
    ...both,
    label: both.portable ? "Valid in R4 and R5" : both.onlyR4.length ? `R5-only problem: ${both.onlyR4[0]}` : `R4-only problem: ${both.onlyR5[0] ?? "see issues"}`,
  };
}
