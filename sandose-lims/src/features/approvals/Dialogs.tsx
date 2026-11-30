import { Icon, StatusBadge, Field } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import type { ApprovalRecord, BillCase } from "@/lib/types";

export function ApprovalDrawer({
  record,
  note,
  onNoteChange,
  onClose,
  onDecision,
}: {
  record: ApprovalRecord;
  note: string;
  onNoteChange: (value: string) => void;
  onClose: () => void;
  onDecision: (status: "Approved" | "Declined") => void;
}) {
  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="approval-detail-title">
      <div className="drawer-header"><div><span className="overline">Discount request</span><h2 id="approval-detail-title">Review request</h2></div><button className="icon-button" type="button" aria-label="Close request details" onClick={onClose}><Icon name="close" /></button></div>
      <div className="drawer-scroll">
        <div className="drawer-patient"><span className="patient-avatar">{record.patient.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><div><strong>{record.patient}</strong><span>{record.patientNo} <span className="separator-dot">/</span> {record.centre}</span></div><StatusBadge status={record.status} /></div>
        <div className="drawer-section"><h3>Visit details</h3><div className="detail-grid"><div><span>Lab number</span><strong>{record.labNo}</strong></div><div><span>Visit number</span><strong>{record.visitNo}</strong></div><div><span>Requested</span><strong>{formatDate(record.createdDate)} at {record.requestedAt}</strong></div><div><span>Requested by</span><strong>{record.requestedBy}</strong></div></div></div>
        <div className="drawer-section"><h3>Request summary</h3><div className="service-summary"><span>Tests and services</span><strong>{record.test}</strong><span>Reason provided</span><p>{record.reason}</p></div><div className="drawer-amounts"><div><span>Bill amount</span><strong>{formatCurrency(record.billAmount)}</strong></div><div><span>Discount requested</span><strong className="amount-emphasis">{formatCurrency(record.discountAmount)}</strong></div><div><span>Payable after discount</span><strong>{formatCurrency(record.billAmount - record.discountAmount)}</strong></div></div></div>
        {record.status === "Pending" ? <div className="drawer-section"><h3>Decision note <span className="optional-label">Required to decline</span></h3><textarea className="control textarea-control" placeholder="Add a short note for the audit history" value={note} onChange={(event) => onNoteChange(event.target.value)} rows={3} /></div> : record.decisionNote ? <div className="drawer-section decision-history"><h3>Decision note</h3><p>{record.decisionNote}</p></div> : null}
      </div>
      {record.status === "Pending" ? <div className="drawer-footer"><button className="button button-danger-outline" type="button" onClick={() => onDecision("Declined")}>Decline</button><button className="button button-primary" type="button" onClick={() => onDecision("Approved")}><Icon name="check" size={16} /> Approve discount</button></div> : <div className="drawer-footer"><p className="helper-copy"><Icon name="lock" size={14} /> This request has already been resolved.</p><button className="button button-outline" type="button" onClick={onClose}>Close details</button></div>}
    </aside>
  </div>;
}

export type Confirmation = {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  reasonPrompt?: string;
  reasonRequired?: boolean;
  onConfirm: (reason?: string) => void;
};

export function ConfirmDialog({
  confirmation,
  reason,
  onReasonChange,
  onClose,
  onConfirm,
}: {
  confirmation: Confirmation;
  reason: string;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description">
      <span className={`confirm-icon ${confirmation.danger ? "confirm-icon-danger" : ""}`}><Icon name={confirmation.danger ? "info" : "check"} size={22} /></span>
      <h2 id="confirm-title">{confirmation.title}</h2>
      <p id="confirm-description">{confirmation.description}</p>
      {confirmation.reasonPrompt && <Field label={confirmation.reasonPrompt}><textarea className="control textarea-control" rows={3} placeholder="Add a clear reason for the audit trail" value={reason} onChange={(event) => onReasonChange(event.target.value)} /></Field>}
      <div className="confirm-actions"><button className="button button-outline" type="button" onClick={onClose}>Go back</button><button className={`button ${confirmation.danger ? "button-danger" : "button-primary"}`} type="button" disabled={Boolean(confirmation.reasonRequired && reason.trim().length < 4)} onClick={onConfirm}>{confirmation.confirmLabel}</button></div>
    </section>
  </div>;
}

export function QuickLookupDialog({ bill, onClose, onOpen }: { bill: BillCase; onClose: () => void; onOpen: () => void }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="quick-dialog" role="dialog" aria-modal="true" aria-labelledby="quick-lookup-title">
      <div className="drawer-header"><div><span className="overline">Quick patient lookup</span><h2 id="quick-lookup-title">Record found</h2></div><button className="icon-button" type="button" aria-label="Close lookup" onClick={onClose}><Icon name="close" /></button></div>
      <div className="quick-person"><span className="patient-avatar">{bill.patient.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><div><strong>{bill.patient}</strong><span>{bill.patientNo} <span className="separator-dot">/</span> {bill.centre}</span></div></div>
      <div className="detail-grid quick-facts"><div><span>Lab number</span><strong>{bill.labNo}</strong></div><div><span>Visit number</span><strong>{bill.visitNo}</strong></div><div><span>Bill total</span><strong>{formatCurrency(bill.billAmount)}</strong></div><div><span>Balance</span><strong>{formatCurrency(bill.balance)}</strong></div></div>
      <div className="confirm-actions"><button className="button button-outline" type="button" onClick={onClose}>Close</button><button className="button button-primary" type="button" onClick={onOpen}>Open bill adjustment <Icon name="chevronRight" size={15} /></button></div>
    </section>
  </div>;
}

export function AddMasterDialog({
  title,
  value,
  onChange,
  onClose,
  onSave,
}: {
  title: string;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="confirm-dialog add-master-dialog" onSubmit={(event) => { event.preventDefault(); onSave(); }}>
      <span className="confirm-icon"><Icon name="plus" size={22} /></span>
      <span className="overline">New master record</span>
      <h2>{title}</h2>
      <p>Add a clearly named record. A unique code is generated automatically.</p>
      <Field label="Record name"><input autoFocus className="control" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Enter a name" /></Field>
      <div className="confirm-actions"><button className="button button-outline" type="button" onClick={onClose}>Cancel</button><button className="button button-primary" type="submit"><Icon name="plus" size={16} /> Create record</button></div>
    </form>
  </div>;
}

