import { useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, StatusBadge } from "@/components/ui";
import type { BillCase, ToastState } from "@/lib/types";

export function ChangeSampleStatusTool({ cases, notify }: { cases: BillCase[]; notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [labNo, setLabNo] = useState("");
  const [sample, setSample] = useState<BillCase | null>(null);
  const [status, setStatus] = useState("Received");
  const [saved, setSaved] = useState(false);
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = cases.find((item) => item.labNo.toLowerCase() === labNo.trim().toLowerCase());
    setSample(found ?? null);
    setSaved(false);
    if (!labNo.trim()) notify("Enter a lab number.", "error");
    else if (!found) notify("No sample was found for that lab number.", "info");
  };
  return <div className="tool-stack">
    <form className="filter-panel compact-search-panel" onSubmit={search}><div className="panel-label-row"><div><span className="overline">Sample lookup</span><p>Find the sample before changing a processing status.</p></div></div><div className="compact-search-row"><Field label="Lab number"><input className="control" placeholder="e.g. LAB-861274" value={labNo} onChange={(event) => setLabNo(event.target.value)} /></Field><button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search sample</button></div></form>
    {sample && <section className="record-panel"><div className="results-heading"><div><span className="overline">Sample details</span><h2>{sample.patient}</h2><p>{sample.labNo} <span className="separator-dot">/</span> {sample.visitNo} <span className="separator-dot">/</span> {sample.centre}</p></div><StatusBadge status={saved ? "Updated" : "In process"} /></div><div className="record-facts"><div><span>Sample type</span><strong>Serum</strong></div><div><span>Requested tests</span><strong>{sample.items.join(", ")}</strong></div><div><span>Current location</span><strong>Biochemistry reception</strong></div></div><div className="inline-edit-row"><Field label="New sample status"><select className="control" value={status} onChange={(event) => { setStatus(event.target.value); setSaved(false); }}><option>Received</option><option>In process</option><option>On hold</option><option>Rejected</option><option>Completed</option></select></Field><button className="button button-primary" type="button" onClick={() => { setSaved(true); notify(`Sample status updated to ${status}.`); }}><Icon name="check" size={16} /> Save status</button></div>{saved && <div className="inline-success"><Icon name="check" size={16} /> Status saved to the sample history.</div>}</section>}
  </div>;
}

export function ChangeBarcodeTool({ cases, notify }: { cases: BillCase[]; notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [labNo, setLabNo] = useState("");
  const [barcode, setBarcode] = useState("");
  const [sample, setSample] = useState<BillCase | null>(null);
  const [updated, setUpdated] = useState(false);
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = cases.find((item) => item.labNo.toLowerCase() === labNo.trim().toLowerCase());
    setSample(found ?? null);
    setBarcode(found ? `BC-${found.labNo.slice(-6)}` : "");
    setUpdated(false);
    if (!labNo.trim()) notify("Enter a lab number.", "error");
    else if (!found) notify("No sample was found for that lab number.", "info");
  };
  return <div className="tool-stack">
    <form className="filter-panel compact-search-panel" onSubmit={search}><div className="panel-label-row"><div><span className="overline">Barcode lookup</span><p>Search the lab number to check the existing sample label.</p></div></div><div className="compact-search-row"><Field label="Lab number"><input className="control" placeholder="e.g. LAB-861274" value={labNo} onChange={(event) => setLabNo(event.target.value)} /></Field><button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search sample</button></div></form>
    {sample && <section className="record-panel"><div className="results-heading"><div><span className="overline">Sample identity</span><h2>{sample.patient}</h2><p>{sample.labNo} <span className="separator-dot">/</span> {sample.centre}</p></div><StatusBadge status={updated ? "Updated" : "Verified"} /></div><div className="barcode-layout"><div className="barcode-preview"><Icon name="scan" size={22} /><span>{barcode}</span><small>Current barcode</small></div><Field label="New barcode"><input className="control" value={barcode} onChange={(event) => { setBarcode(event.target.value); setUpdated(false); }} /></Field><button className="button button-primary" type="button" onClick={() => { if (barcode.trim().length < 5) { notify("Enter a barcode with at least five characters.", "error"); return; } setUpdated(true); notify("Barcode updated and sample history retained."); }}><Icon name="check" size={16} /> Save barcode</button></div>{updated && <div className="inline-success"><Icon name="check" size={16} /> Barcode change saved. The original label remains in the audit history.</div>}</section>}
  </div>;
}

