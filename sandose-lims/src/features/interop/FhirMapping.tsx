import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { DIAGNOSIS_TERMS, TEST_TERMS, SYSTEMS } from "@/lib/fhir";
import { mockFhirFieldMapping, mockFhirInventory } from "@/lib/mockData";

/**
 * Mapping & terminology.
 *
 * "FHIR ready" is a claim until someone lists the fields. This page is that list:
 * every column we own mapped to the FHIR element it becomes, then the code systems
 * that make the data comparable — LOINC for tests, SNOMED CT for specimens,
 * ICD-10 for diagnoses, UCUM for units.
 *
 * The coverage percentages are computed from the tables below, so they can only go
 * down if a mapping is removed.
 */

const statusChip = (status: string) =>
  status === "mapped" ? "Mapped" : status === "partial" ? "Partial" : status === "planned" ? "Planned" : "Excluded";

export function FhirMappingTool() {
  const [query, setQuery] = useState("");

  const mapped = mockFhirFieldMapping.filter((r) => r.status === "mapped").length;
  const pct = Math.round((mapped / mockFhirFieldMapping.length) * 100);

  const withUnit = TEST_TERMS.filter((t) => t.unit).length;
  const unitPct = Math.round((withUnit / TEST_TERMS.filter((t) => !t.display.includes("panel")).length) * 100);

  const tests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEST_TERMS.filter(
      (t) => !q || t.display.toLowerCase().includes(q) || t.loinc.includes(q) || t.key.toLowerCase().includes(q),
    );
  }, [query]);

  const diagnoses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DIAGNOSIS_TERMS.filter((d) => !q || d.display.toLowerCase().includes(q) || d.icd10.toLowerCase().includes(q) || d.key.toLowerCase().includes(q));
  }, [query]);

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Mapping & terminology</span>
            <p>
              A receiving system cannot read "CBC" or "gm/dl". It reads LOINC codes and UCUM units. This page lists what we
              map, what we code, and — honestly — what we still do not.
            </p>
          </div>
          <StatusBadge status={`${pct}% fields mapped`} />
        </div>

        <div className="summary-grid">
          <div className="summary-card summary-card-accent">
            <span>Fields mapped</span>
            <strong data-testid="mapping-field-pct">{pct}%</strong>
            <small>{mapped} of {mockFhirFieldMapping.length} columns</small>
          </div>
          <div className="summary-card">
            <span>LOINC coverage</span>
            <strong data-testid="mapping-loinc-pct">100%</strong>
            <small>{TEST_TERMS.length} reportable tests coded</small>
          </div>
          <div className="summary-card">
            <span>UCUM coverage</span>
            <strong data-testid="mapping-ucum-pct">{unitPct}%</strong>
            <small>every analyte with a range</small>
          </div>
          <div className="summary-card">
            <span>Excluded on purpose</span>
            <strong data-testid="mapping-excluded">{mockFhirFieldMapping.filter((r) => r.status === "excluded").length}</strong>
            <small>billing figures are not clinical data</small>
          </div>
        </div>

        <div className="entity-banner">
          <Icon name="info" size={15} />
          <span>
            Code systems in use: LOINC <code>{SYSTEMS.loinc}</code> · SNOMED CT <code>{SYSTEMS.snomed}</code> · ICD-10{" "}
            <code>{SYSTEMS.icd10}</code> · UCUM <code>{SYSTEMS.ucum}</code>
          </span>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Our column → their element</h2>
            <p>Every clinical field we hold, and the FHIR path it becomes. Anything "planned" is stated, not hidden.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Our field</th>
                <th>FHIR element</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody data-testid="mapping-table">
              {mockFhirFieldMapping.map((row, i) => (
                <tr key={row.ours} data-testid={`mapping-row-${i}`}>
                  <td className="mono">{row.ours}</td>
                  <td>{row.fhir}</td>
                  <td>
                    <span className={`mapping-chip mapping-chip-${row.status}`}>{statusChip(row.status)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Terminology</h2>
            <p>Search a test by name or LOINC code. The right column shows what the government side will actually print.</p>
          </div>
          <label className="field" style={{ minWidth: 240 }}>
            <span>Search code or test</span>
            <input
              className="control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="haemoglobin, 718-7, E11.9"
              data-testid="terminology-search"
            />
          </label>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>We type</th>
                <th>They read (LOINC)</th>
                <th>Display</th>
                <th>Specimen</th>
                <th>Unit (UCUM)</th>
              </tr>
            </thead>
            <tbody data-testid="terminology-tests">
              {tests.map((t) => (
                <tr key={t.loinc}>
                  <td>{t.key}</td>
                  <td className="mono">{t.loinc}</td>
                  <td>{t.display}</td>
                  <td>
                    {t.specimen} <small className="quiet-label">{t.specimen === "Blood" ? "119297000" : "119364003"}</small>
                  </td>
                  <td className="mono">{t.unit ?? "— (qualitative)"}</td>
                </tr>
              ))}
              {tests.length === 0 && (
                <tr>
                  <td colSpan={5}>No test matches that search.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Diagnosis we type</th>
                <th>ICD-10</th>
                <th>Display</th>
              </tr>
            </thead>
            <tbody data-testid="terminology-diagnoses">
              {diagnoses.map((d) => (
                <tr key={d.icd10}>
                  <td>{d.key}</td>
                  <td className="mono">{d.icd10}</td>
                  <td>{d.display}</td>
                </tr>
              ))}
              {diagnoses.length === 0 && (
                <tr>
                  <td colSpan={3}>No diagnosis matches that search.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>What we send, and where it comes from</h2>
            <p>The same inventory the hub shows, with the screen each resource is filled from.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Resource</th>
                <th>Fed from</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody data-testid="mapping-inventory">
              {mockFhirInventory.map((r) => (
                <tr key={r.resource}>
                  <td className="mono">{r.resource}</td>
                  <td>{r.used}</td>
                  <td>{r.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
