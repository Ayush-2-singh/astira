import { useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, EmptyState, StatusBadge } from "@/components/ui";
import { formatDate, todayIso } from "@/lib/format";
import { centres, machines, departments } from "@/lib/mockData";
import type { BillCase, RangeRecord, ToastState } from "@/lib/types";

export type AutoApproveRecord = { id: string; code: string; test: string; department: string; machine: string; enabled: boolean; validated: string };

export const initialAutoApproveTests: AutoApproveRecord[] = [
  { id: "aa1", code: "BIO-014", test: "Glucose, fasting", department: "Biochemistry", machine: "Beckman AU680", enabled: true, validated: "Today, 11:04 AM" },
  { id: "aa2", code: "BIO-026", test: "Creatinine", department: "Biochemistry", machine: "Cobas 6000", enabled: true, validated: "Today, 10:48 AM" },
  { id: "aa3", code: "HEM-001", test: "Complete blood count", department: "Haematology", machine: "Sysmex XN-1000", enabled: false, validated: "Today, 10:22 AM" },
  { id: "aa4", code: "IMM-031", test: "TSH", department: "Immunology", machine: "Architect i1000", enabled: true, validated: "Today, 09:56 AM" },
  { id: "aa5", code: "BIO-048", test: "Liver function panel", department: "Biochemistry", machine: "Beckman AU680", enabled: false, validated: "Yesterday, 05:41 PM" },
];

export function TransferRangesTool({
  ranges,
  setRanges,
  notify,
}: {
  ranges: RangeRecord[];
  setRanges: React.Dispatch<React.SetStateAction<RangeRecord[]>>;
  notify: (message: string, tone?: ToastState["tone"]) => void;
}) {
  const [fromCentre, setFromCentre] = useState("All centres");
  const [fromMachine, setFromMachine] = useState("All machines");
  const [toCentre, setToCentre] = useState("");
  const [toMachine, setToMachine] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const visible = ranges.filter((range) =>
    (fromCentre === "All centres" || range.centre === fromCentre) &&
    (fromMachine === "All machines" || range.machine === fromMachine),
  );

  const toggle = (id: string) => {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const toggleAll = () => {
    const visibleIds = visible.map((range) => range.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
    setSelected((current) => allSelected ? current.filter((id) => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])]);
  };

  const transfer = () => {
    if (!selected.length) {
      notify("Select at least one reference range to transfer.", "error");
      return;
    }
    if (!toCentre || !toMachine) {
      notify("Choose a destination centre and machine.", "error");
      return;
    }
    if (selected.some((id) => {
      const item = ranges.find((range) => range.id === id);
      return item?.centre === toCentre && item.machine === toMachine;
    })) {
      notify("The selected range is already assigned to that machine.", "error");
      return;
    }
    setRanges((current) => current.map((range) => selected.includes(range.id) ? { ...range, centre: toCentre, machine: toMachine, updated: "Just now" } : range));
    notify(`${selected.length} reference ${selected.length === 1 ? "range was" : "ranges were"} transferred to ${toCentre}.`);
    setSelected([]);
    setFromCentre("All centres");
    setFromMachine("All machines");
  };

  return (
    <div className="tool-stack">
      <section className="filter-panel transfer-panel">
        <div className="panel-label-row">
          <div><span className="overline">Transfer setup</span><p>Choose the source and destination analyzer for the selected ranges.</p></div>
          <span className="selection-count">{selected.length} selected</span>
        </div>
        <div className="transfer-grid">
          <Field label="From centre">
            <select className="control" value={fromCentre} onChange={(event) => setFromCentre(event.target.value)}>
              <option>All centres</option>{centres.slice(1).map((centre) => <option key={centre}>{centre}</option>)}
            </select>
          </Field>
          <Field label="From machine">
            <select className="control" value={fromMachine} onChange={(event) => setFromMachine(event.target.value)}>
              <option>All machines</option>{machines.filter((machine) => machine !== "Select a machine").map((machine) => <option key={machine}>{machine}</option>)}
            </select>
          </Field>
          <button className="transfer-action" type="button" onClick={transfer} aria-label="Transfer selected ranges">
            <Icon name="arrowRight" size={19} /><span>Transfer</span>
          </button>
          <Field label="To centre">
            <select className="control" value={toCentre} onChange={(event) => setToCentre(event.target.value)}>
              <option value="">Select centre</option>{centres.slice(1).map((centre) => <option key={centre}>{centre}</option>)}
            </select>
          </Field>
          <Field label="To machine">
            <select className="control" value={toMachine} onChange={(event) => setToMachine(event.target.value)}>
              <option value="">Select machine</option>{machines.filter((machine) => machine !== "Select a machine").map((machine) => <option key={machine}>{machine}</option>)}
            </select>
          </Field>
        </div>
      </section>
      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Reference ranges</h2><p>{visible.length} ranges in the current source selection</p></div>
          <button className="text-button" type="button" onClick={toggleAll}>{visible.length && visible.every((range) => selected.includes(range.id)) ? "Clear selection" : "Select all"}</button>
        </div>
        {visible.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th className="checkbox-cell"><input type="checkbox" aria-label="Select all visible ranges" checked={visible.length > 0 && visible.every((range) => selected.includes(range.id))} onChange={toggleAll} /></th><th>Test / analyte</th><th>Centre</th><th>Machine</th><th>Reference range</th><th>Unit</th><th>Last updated</th></tr></thead>
              <tbody>{visible.map((range) => <tr key={range.id}>
                <td className="checkbox-cell"><input type="checkbox" aria-label={`Select ${range.test}`} checked={selected.includes(range.id)} onChange={() => toggle(range.id)} /></td>
                <td><strong className="cell-main">{range.test}</strong></td><td>{range.centre}</td><td>{range.machine}</td><td>{range.low} - {range.high}</td><td>{range.unit}</td><td>{range.updated}</td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : <EmptyState title="No reference ranges" detail="Choose a different source centre or machine." />}
      </section>
    </div>
  );
}

export function TestAutoApproveTool({
  tests,
  onToggle,
}: {
  tests: AutoApproveRecord[];
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("All departments");
  const visible = tests.filter((test) => {
    const searchMatch = `${test.code} ${test.test} ${test.machine}`.toLowerCase().includes(query.toLowerCase());
    return searchMatch && (department === "All departments" || test.department === department);
  });
  const enabledCount = tests.filter((test) => test.enabled).length;

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row"><div><span className="overline">Release rules</span><p>Only enable auto-approval for tests with verified reference ranges and quality controls.</p></div><div className="rule-count"><strong>{enabledCount}</strong><span>enabled tests</span></div></div>
        <div className="filter-grid auto-filters">
          <Field label="Search test"><input className="control" placeholder="Name or test code" value={query} onChange={(event) => setQuery(event.target.value)} /></Field>
          <Field label="Department"><select className="control" value={department} onChange={(event) => setDepartment(event.target.value)}><option>All departments</option>{departments.slice(1).map((item) => <option key={item}>{item}</option>)}</select></Field>
        </div>
      </section>
      <section className="results-panel">
        <div className="results-heading"><div><h2>Test auto-approval rules</h2><p>Changes apply to new results after quality checks pass.</p></div><span className="quiet-label">{visible.length} tests</span></div>
        {visible.length ? <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Test</th><th>Department</th><th>Analyzer</th><th>Last validated</th><th>Auto approval</th><th><span className="sr-only">Rule status</span></th></tr></thead>
          <tbody>{visible.map((test) => <tr key={test.id}>
            <td><strong className="cell-main">{test.test}</strong><span className="table-secondary">{test.code}</span></td><td>{test.department}</td><td>{test.machine}</td><td>{test.validated}</td>
            <td><button className={`toggle-control ${test.enabled ? "is-on" : ""}`} type="button" role="switch" aria-checked={test.enabled} aria-label={`${test.test} auto approval`} onClick={() => onToggle(test.id)}><span /></button></td>
            <td><StatusBadge status={test.enabled ? "Enabled" : "Disabled"} /></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState title="No tests match" detail="Try a different test name or department." />}
        <div className="table-footnote"><Icon name="info" size={14} /> Auto-approval does not apply to results outside validated reference limits.</div>
      </section>
    </div>
  );
}

export function ConsentDownloadTool({ cases, notify }: { cases: BillCase[]; notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState(false);
  const [bill, setBill] = useState<BillCase | null>(null);

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = query.trim().toLowerCase();
    const found = cases.find((item) => item.labNo.toLowerCase() === value || item.visitNo.toLowerCase() === value || item.patientNo.toLowerCase() === value);
    setBill(found ?? null);
    setSearched(true);
    if (!value) notify("Enter a lab, visit or patient number.", "error");
    else if (!found) notify("No consent form is available for that record.", "info");
  };

  const download = () => {
    if (!bill) return;
    const documentHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Consent form - ${bill.labNo}</title><style>body{font:16px Arial,sans-serif;max-width:760px;margin:48px auto;color:#1e293b;line-height:1.6}h1{font-size:24px}hr{border:0;border-top:1px solid #cbd5e1;margin:24px 0}.signature{margin-top:80px;display:flex;gap:80px}.signature span{border-top:1px solid #64748b;padding-top:8px;min-width:230px}</style></head><body><h1>Consent for laboratory testing</h1><p><strong>Patient:</strong> ${bill.patient}</p><p><strong>Patient number:</strong> ${bill.patientNo}</p><p><strong>Visit / lab number:</strong> ${bill.visitNo} / ${bill.labNo}</p><p><strong>Centre:</strong> ${bill.centre}</p><hr><p>I consent to the collection and laboratory analysis of the samples requested for this visit. I understand that my results will be handled confidentially and shared with the healthcare professionals involved in my care.</p><p><strong>Tests:</strong> ${bill.items.join(", ")}</p><p>I have had the opportunity to ask questions and confirm that the information provided for this visit is accurate.</p><div class="signature"><span>Patient / guardian signature</span><span>Date and time</span></div><p style="margin-top:70px;color:#64748b;font-size:12px">Generated by SanDose LIMS | ${formatDate(todayIso)} | ${bill.labNo}</p></body></html>`;
    const blob = new Blob([documentHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `consent-${bill.labNo.toLowerCase()}.html`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Consent form downloaded. Open it in a browser to print or save as PDF.");
  };

  return (
    <div className="tool-stack">
      <form className="filter-panel compact-search-panel" onSubmit={search}>
        <div className="panel-label-row"><div><span className="overline">Patient lookup</span><p>Search by lab number, visit number or patient number.</p></div></div>
        <div className="compact-search-row"><Field label="Patient / visit / lab number"><input className="control" placeholder="e.g. LAB-861274" value={query} onChange={(event) => setQuery(event.target.value)} /></Field><button className="button button-primary" type="submit"><Icon name="search" size={16} /> Find consent</button></div>
      </form>
      {bill ? <section className="results-panel consent-result">
        <div className="results-heading"><div><span className="overline">Available document</span><h2>Laboratory testing consent</h2><p>Patient record verified against the selected visit.</p></div><StatusBadge status="Available" /></div>
        <div className="consent-document-row"><div className="document-icon"><Icon name="file" size={24} /></div><div className="document-details"><strong>{bill.patient} <span className="separator-dot">/</span> {bill.patientNo}</strong><span>{bill.labNo} <span className="separator-dot">/</span> {bill.visitNo} <span className="separator-dot">/</span> {bill.centre}</span><small>Consent for laboratory testing <span className="separator-dot">/</span> Updated {formatDate(bill.date)}</small></div><button className="button button-primary" type="button" onClick={download}><Icon name="downloadSmall" size={16} /> Download</button></div>
        <div className="table-footnote"><Icon name="info" size={14} /> The downloaded file is print-ready HTML and can be saved as PDF from your browser.</div>
      </section> : searched ? <EmptyState title="No consent form available" detail="Check the patient or visit number, or contact the centre administrator." /> : null}
    </div>
  );
}

