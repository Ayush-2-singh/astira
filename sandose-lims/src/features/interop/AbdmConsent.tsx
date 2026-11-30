import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import {
  HI_TYPES,
  PURPOSE_CODES,
  buildConsent,
  validate,
  type DemoConsent,
  type FhirVersion,
} from "@/lib/fhir";
import { mockAbdmConsents, mockFhirPatients } from "@/lib/mockData";
import type { ToastState } from "@/lib/types";

/**
 * Consent & data sharing.
 *
 * In ABDM the consent artefact is the gate: no consent, no data — not "ask an
 * admin". This screen is written so a patient-facing clerk can use it: who is
 * asking, for what purpose, for which records, until when. The FHIR preview at
 * the bottom shows the same artefact as the gateway will read it.
 */

const today = () => new Date().toISOString().slice(0, 10);

const effectiveStatus = (c: DemoConsent): DemoConsent["status"] => {
  if (c.status === "Revoked") return "Revoked";
  return new Date(c.validTo) < new Date() ? "Expired" : "Active";
};

export function AbdmConsentTool({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [consents, setConsents] = useState<DemoConsent[]>(mockAbdmConsents as DemoConsent[]);
  const [selectedId, setSelectedId] = useState(mockAbdmConsents[0].id);
  const [version, setVersion] = useState<FhirVersion>("R4");

  const [patientId, setPatientId] = useState(mockFhirPatients[0].id);
  const [purpose, setPurpose] = useState<string>("CAREMGT");
  const [hiTypes, setHiTypes] = useState<string[]>(["DiagnosticReport"]);
  const [recipient, setRecipient] = useState("");
  const [validFrom, setValidFrom] = useState(today());
  const [validTo, setValidTo] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().slice(0, 10);
  });

  const selected = consents.find((c) => c.id === selectedId) ?? consents[0];
  const fhir = useMemo(() => buildConsent(selected, version), [selected, version]);
  const check = useMemo(() => validate(fhir, version), [fhir, version]);

  const active = consents.filter((c) => effectiveStatus(c) === "Active").length;

  const toggleHi = (type: string) => {
    setHiTypes((cur) => (cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type]));
  };

  const grant = () => {
    if (!recipient.trim()) {
      notify("Name the recipient — a consent that grants to nobody grants nothing.", "error");
      return;
    }
    if (!hiTypes.length) {
      notify("Tick at least one record type to share.", "error");
      return;
    }
    if (new Date(validTo) <= new Date(validFrom)) {
      notify("The end date must be after the start date.", "error");
      return;
    }
    const patient = mockFhirPatients.find((p) => p.id === patientId)!;
    const row: DemoConsent = {
      id: `consent-${Date.now()}`,
      patientId,
      patientName: patient.name,
      purpose,
      hiTypes,
      grantedTo: recipient.trim(),
      validFrom: new Date(validFrom).toISOString(),
      validTo: new Date(validTo).toISOString(),
      status: "Active",
    };
    setConsents((cur) => [row, ...cur]);
    setSelectedId(row.id);
    setRecipient("");
    notify(`Consent granted to ${row.grantedTo} for ${hiTypes.length} record type(s) until ${validTo}.`, "success");
  };

  const revoke = (c: DemoConsent) => {
    setConsents((cur) => cur.map((row) => (row.id === c.id ? { ...row, status: "Revoked" } : row)));
    notify(`Consent for ${c.grantedTo} revoked — the gateway will refuse further requests immediately.`, "info");
  };

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Consent & data sharing</span>
            <p>
              Before any record leaves this system, there has to be a consent: <strong>who</strong> is asking,{" "}
              <strong>why</strong>, <strong>which records</strong>, and <strong>until when</strong>. This is the ABDM consent
              artefact in the form the government reads.
            </p>
          </div>
          <StatusBadge status={`${active} active`} />
        </div>

        <div className="summary-grid">
          <div className="summary-card summary-card-accent">
            <span>Active consents</span>
            <strong data-testid="consent-active">{active}</strong>
            <small>readable right now</small>
          </div>
          <div className="summary-card">
            <span>Expired</span>
            <strong data-testid="consent-expired">{consents.filter((c) => effectiveStatus(c) === "Expired").length}</strong>
            <small>period ended, record still held</small>
          </div>
          <div className="summary-card">
            <span>Revoked</span>
            <strong data-testid="consent-revoked">{consents.filter((c) => c.status === "Revoked").length}</strong>
            <small>withdrawn by the patient</small>
          </div>
          <div className="summary-card">
            <span>Purposes</span>
            <strong>{new Set(consents.map((c) => c.purpose)).size}</strong>
            <small>of 7 ABDM purpose codes</small>
          </div>
        </div>

        <div className="entity-banner">
          <Icon name="lock" size={15} />
          <span>
            A revoked or expired consent stops the export at the API, not at the screen. The gateway token carries the consent id,
            so there is no path where data leaves without one.
          </span>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Who may see what</h2>
            <p>Select a consent to see the FHIR artefact. Revoking takes effect immediately.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Patient</th>
                <th>Asked by</th>
                <th>Purpose</th>
                <th>Records</th>
                <th>Valid until</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody data-testid="consent-table">
              {consents.map((c) => {
                const status = effectiveStatus(c);
                return (
                  <tr
                    key={c.id}
                    className={c.id === selectedId ? "row-selected" : ""}
                    onClick={() => setSelectedId(c.id)}
                    data-testid={`consent-row-${c.id}`}
                  >
                    <td>{c.patientName}</td>
                    <td>{c.grantedTo}</td>
                    <td className="mono">{c.purpose}</td>
                    <td>{c.hiTypes.join(", ")}</td>
                    <td>{new Date(c.validTo).toISOString().slice(0, 10)}</td>
                    <td>
                      <span className={`mapping-chip mapping-chip-${status.toLowerCase()}`}>{status}</span>
                    </td>
                    <td>
                      {status === "Active" ? (
                        <button
                          type="button"
                          className="button button-ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            revoke(c);
                          }}
                          data-testid={`consent-revoke-${c.id}`}
                        >
                          Revoke
                        </button>
                      ) : (
                        <span className="quiet-label">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Grant a consent</h2>
            <p>Same fields the ABDM gateway asks for — nothing more, nothing less.</p>
          </div>
        </div>
        <div className="filter-grid filter-grid-2" style={{ padding: "12px 16px 0" }}>
          <label className="field">
            <span>Patient</span>
            <select className="control" value={patientId} onChange={(e) => setPatientId(e.target.value)} data-testid="consent-patient">
              {mockFhirPatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.patientNo}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Purpose</span>
            <select className="control" value={purpose} onChange={(e) => setPurpose(e.target.value)} data-testid="consent-purpose">
              {PURPOSE_CODES.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} — {p.display}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Recipient</span>
            <input
              className="control"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Hospital, insurer or department asking"
              data-testid="consent-recipient"
            />
          </label>
          <label className="field">
            <span>Valid from</span>
            <input className="control" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} data-testid="consent-from" />
          </label>
          <label className="field">
            <span>Valid until</span>
            <input className="control" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} data-testid="consent-to" />
          </label>
        </div>

        <div className="hi-types" data-testid="consent-hi-types">
          <span className="quiet-label">Records covered (HI types)</span>
          <div className="hi-type-grid">
            {HI_TYPES.map((type) => (
              <label className="hi-type" key={type}>
                <input type="checkbox" checked={hiTypes.includes(type)} onChange={() => toggleHi(type)} data-testid={`consent-hi-${type}`} />
                <span>{type}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> The patient can revoke at any time; the record itself is never deleted, only unshared.
          </span>
          <button className="button button-primary" type="button" onClick={grant} data-testid="consent-grant">
            <Icon name="check" size={16} /> Grant consent
          </button>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>What the gateway reads</h2>
            <p>
              The same artefact in {version}. In R4 permission is <code>provision.type</code>; in R5 it is{" "}
              <code>provision.action</code>.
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
                data-testid={`consent-version-${v}`}
              >
                <strong>{v}</strong>
                <small>{v === "R4" ? "provision.type" : "provision.action"}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="fhir-explorer fhir-explorer-single">
          <div className="fhir-json-panel">
            <div className="fhir-json-head">
              <span className="quiet-label">Consent/{selected.id}</span>
              <StatusBadge status={check.valid ? "Valid" : "Invalid"} />
            </div>
            <pre className="fhir-json" data-testid="consent-json">
              {JSON.stringify(fhir, null, 2)}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
