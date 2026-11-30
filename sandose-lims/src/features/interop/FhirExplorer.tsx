import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import {
  buildBundle,
  buildCapabilityStatement,
  buildComposition,
  buildConsent,
  buildDiagnosticReport,
  buildEncounter,
  buildObservation,
  buildOrganization,
  buildPatient,
  buildPractitioner,
  buildServiceRequest,
  buildSpecimen,
  validate,
  validateBothVersions,
  type FhirResource,
  type FhirVersion,
} from "@/lib/fhir";
import { mockAbdmConsents, mockFhirPatients, mockFhirResults, mockFhirVisit } from "@/lib/mockData";
import type { ToastState } from "@/lib/types";

/**
 * Resource explorer — the screen that makes FHIR reviewable by a human.
 *
 * Left: the actual JSON that would leave the building. Right: the same resource in
 * plain words, plus the validator's verdict in both FHIR versions. Nothing here
 * is a mock-up of the payload — it is built by the same functions the demo uses
 * to produce it.
 */

type Kind =
  | "Patient"
  | "Encounter"
  | "ServiceRequest"
  | "Specimen"
  | "Observation"
  | "DiagnosticReport"
  | "Bundle (collection)"
  | "Bundle (document)"
  | "Consent"
  | "CapabilityStatement";

const KINDS: Kind[] = [
  "Patient",
  "Encounter",
  "ServiceRequest",
  "Specimen",
  "Observation",
  "DiagnosticReport",
  "Bundle (collection)",
  "Bundle (document)",
  "Consent",
  "CapabilityStatement",
];

const PLAIN: Record<Kind, string> = {
  Patient: "Who this person is, in codes a government system understands: a medical record number we issue, their ABHA number if they have one, name, gender and a birth date. If we only know their age, we send a year — we do not invent a birthday.",
  Encounter: "One visit: was it OPD or inpatient, when it started, at which legal entity. In R4 a finished visit is 'finished'; in R5 the same visit is 'completed'. Same fact, two words.",
  ServiceRequest: "What the doctor ordered, one resource per test, coded to LOINC so the receiving system does not have to guess what 'CBC' means here.",
  Specimen: "The physical sample: our barcode, that it was blood, and when it was drawn. This is what lets an auditor connect a result to a tube.",
  Observation: "A single measured result — 9.4 g/dL haemoglobin — with its unit in UCUM, the reference range, and a flag saying it is low. This is the resource a clinician or an insurer actually reads.",
  DiagnosticReport: "The report itself: the panel it belongs to, the observations it links, the conclusion, and the PDF as an attachment.",
  "Bundle (collection)": "A package of the above for one patient — what $everything returns.",
  "Bundle (document)": "A package that is legally one document: it must start with a Composition (the cover sheet), then the patient and everything the cover sheet cites.",
  Consent: "Who may read the record, for what purpose, and until when. The ABDM artefact in FHIR form. R4 says permit via provision.type; R5 via provision.action.",
  CapabilityStatement: "A machine-readable answer to 'what can you do?' — resources, interactions and operations. It is published so the other side knows before it calls.",
};

function buildResource(kind: Kind, patientIndex: number, version: FhirVersion): FhirResource {
  const patient = mockFhirPatients[patientIndex];
  const observations = mockFhirResults.map((r) => buildObservation(r, patient, mockFhirVisit, version));
  switch (kind) {
    case "Patient":
      return buildPatient(patient, version);
    case "Encounter":
      return buildEncounter(mockFhirVisit, patient, version);
    case "ServiceRequest":
      return buildServiceRequest(mockFhirResults[0], mockFhirVisit, patient, version);
    case "Specimen":
      return buildSpecimen(mockFhirVisit, patient, version);
    case "Observation":
      return observations[0];
    case "DiagnosticReport":
      return buildDiagnosticReport(mockFhirVisit, patient, observations, version);
    case "Bundle (collection)":
      return buildBundle(
        "collection",
        [buildPatient(patient, version), buildEncounter(mockFhirVisit, patient, version), ...observations],
        version,
      );
    case "Bundle (document)":
      return buildBundle(
        "document",
        [
          buildComposition(mockFhirVisit, patient, observations, version),
          buildPatient(patient, version),
          buildOrganization(version),
          buildPractitioner(version),
          buildEncounter(mockFhirVisit, patient, version),
          ...observations,
        ],
        version,
      );
    case "Consent":
      return buildConsent(mockAbdmConsents[0], version);
    case "CapabilityStatement":
      return buildCapabilityStatement(version);
  }
}

export function FhirExplorerTool({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [version, setVersion] = useState<FhirVersion>("R4");
  const [kind, setKind] = useState<Kind>("Patient");
  const [patientIndex, setPatientIndex] = useState(0);

  const resource = useMemo(() => buildResource(kind, patientIndex, version), [kind, patientIndex, version]);
  const json = useMemo(() => JSON.stringify(resource, null, 2), [resource]);
  const check = useMemo(() => validate(resource, version), [resource, version]);
  const both = useMemo(() => validateBothVersions(resource), [resource]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      notify(`${kind} JSON copied (${json.length.toLocaleString("en-IN")} characters).`, "success");
    } catch {
      notify("Clipboard is blocked in this preview — use Download instead.", "info");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/fhir+json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${resource.resourceType}-${resource.id ?? "resource"}-${version}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`${a.download} downloaded — this is the exact payload the API returns.`, "success");
  };

  const patient = mockFhirPatients[patientIndex];

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Resource explorer</span>
            <p>
              Pick a resource and read the payload the government would receive. The right-hand panel is the same thing in
              words, so a manager can review an export without reading JSON.
            </p>
          </div>
          <div className="fhir-version-switch" role="tablist" aria-label="FHIR version">
            {(["R4", "R5"] as FhirVersion[]).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={version === v}
                className={`fhir-version${version === v ? " fhir-version-active" : ""}`}
                onClick={() => setVersion(v)}
                data-testid={`explorer-version-${v}`}
              >
                <strong>{v}</strong>
                <small>{v === "R4" ? "ABDM binding" : "Forward compatible"}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="filter-grid filter-grid-2" style={{ padding: "12px 16px 4px" }}>
          <label className="field">
            <span>Patient</span>
            <select className="control" value={patientIndex} onChange={(e) => setPatientIndex(Number(e.target.value))} data-testid="explorer-patient">
              {mockFhirPatients.map((p, i) => (
                <option key={p.id} value={i}>
                  {p.name} — {p.patientNo}
                  {p.abhaId ? ` · ABHA ${p.abhaId}` : " · no ABHA"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Visit</span>
            <input className="control" value={`${mockFhirVisit.visitNo} · ${mockFhirVisit.status} · ${mockFhirVisit.doctor}`} readOnly />
          </label>
        </div>

        <div className="fhir-tabs" role="tablist" aria-label="Resource">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === kind}
              className={`fhir-tab${k === kind ? " fhir-tab-active" : ""}`}
              onClick={() => setKind(k)}
              data-testid={`explorer-kind-${k.replace(/[^A-Za-z]/g, "")}`}
            >
              {k}
            </button>
          ))}
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>
              {resource.resourceType} <span className="mono quiet-label">{resource.id}</span>
            </h2>
            <p>application/fhir+json · {version} · {(json.length / 1024).toFixed(1)} kB</p>
          </div>
          <StatusBadge status={check.valid ? "Valid" : "Invalid"} />
        </div>

        <div className="fhir-explorer">
          <div className="fhir-json-panel">
            <div className="fhir-json-head">
              <span className="quiet-label">Payload</span>
              <div className="fhir-json-actions">
                <button type="button" className="button button-ghost" onClick={copy} data-testid="explorer-copy">
                  <Icon name="file" size={14} /> Copy
                </button>
                <button type="button" className="button button-ghost" onClick={download} data-testid="explorer-download">
                  <Icon name="download" size={14} /> Download
                </button>
              </div>
            </div>
            <pre className="fhir-json" data-testid="explorer-json">
              {json}
            </pre>
          </div>

          <div className="fhir-side">
            <div className="fhir-plain" data-testid="explorer-plain">
              <span className="overline">In plain words</span>
              <p>{PLAIN[kind]}</p>
              {!patient.abhaId && kind === "Patient" ? (
                <small>
                  This patient has no ABHA number, so no ABHA identifier is invented — the validator warns instead. That is the
                  honest behaviour.
                </small>
              ) : null}
            </div>

            <div className="fhir-verdict" data-testid="explorer-portability">
              <div className={`fhir-verdict-row ${both.r4.valid ? "ok" : "bad"}`} data-testid="explorer-r4">
                <strong>{both.r4.valid ? "✓" : "✕"} R4</strong>
                <small>{both.r4.valid ? "valid" : `${both.r4.errors} error(s)`}</small>
              </div>
              <div className={`fhir-verdict-row ${both.r5.valid ? "ok" : "bad"}`} data-testid="explorer-r5">
                <strong>{both.r5.valid ? "✓" : "✕"} R5</strong>
                <small>{both.r5.valid ? "valid" : `${both.r5.errors} error(s)`}</small>
              </div>
              <p data-testid="explorer-portable">
                {both.portable
                  ? "Portable: this resource is valid in both releases, so it can be sent to any consumer."
                  : `Version-specific: ${[...both.onlyR4, ...both.onlyR5][0] ?? "see the issues below"}`}
              </p>
            </div>

            <div className="fhir-issues" data-testid="explorer-issues">
              <span className="overline">Validator · {check.errors} error, {check.warnings} warning</span>
              {check.issues.length === 0 ? (
                <div className="fhir-issue fhir-issue-information">
                  <strong>Clean</strong>
                  <span>No problems found for {version}.</span>
                </div>
              ) : (
                check.issues.map((issue, i) => (
                  <div className={`fhir-issue fhir-issue-${issue.severity}`} key={`${issue.expression}-${i}`} data-testid={`explorer-issue-${i}`}>
                    <strong>{issue.severity}</strong>
                    <code>{issue.expression}</code>
                    <span>{issue.diagnostics}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
