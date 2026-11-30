import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import { formatCurrency, formatDate, billLineAmount, todayIso } from "@/lib/format";
import { centres } from "@/lib/mockData";
import type { ApprovalRecord, BillCase, ReceiptRecord, ToastState } from "@/lib/types";

export function RevertDiscountTool({
  records,
  onRevert,
  notify,
}: {
  records: ApprovalRecord[];
  onRevert: (record: ApprovalRecord) => void;
  notify: (message: string, tone?: ToastState["tone"]) => void;
}) {
  const [labNumber, setLabNumber] = useState("");
  const [searchedId, setSearchedId] = useState<number | null>(null);
  const record = records.find((item) => item.id === searchedId) ?? null;

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = labNumber.trim().toLowerCase();
    if (!value) {
      notify("Enter a lab number to search.", "error");
      setSearchedId(null);
      return;
    }
    const found = records.find((item) => item.labNo.toLowerCase() === value && item.status === "Approved");
    setSearchedId(found?.id ?? -1);
    if (!found) notify("No approved discount was found for that lab number.", "info");
  };

  return (
    <div className="tool-stack">
      <form className="filter-panel compact-search-panel" onSubmit={search}>
        <div className="panel-label-row"><div><span className="overline">Find an approved discount</span><p>Search the audit trail by the original lab number.</p></div></div>
        <div className="compact-search-row">
          <Field label="Lab number"><input className="control" placeholder="e.g. LAB-861230" value={labNumber} onChange={(event) => setLabNumber(event.target.value)} /></Field>
          <button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search</button>
        </div>
      </form>
      {record ? (
        <section className="record-panel">
          <div className="results-heading">
            <div><span className="overline">Discount record</span><h2>{record.patient}</h2><p>{record.labNo} <span className="separator-dot">/</span> {record.visitNo}</p></div>
            <StatusBadge status={record.status} />
          </div>
          <div className="record-facts">
            <div><span>Centre</span><strong>{record.centre}</strong></div>
            <div><span>Requested tests</span><strong>{record.test}</strong></div>
            <div><span>Approved by</span><strong>Clinic administrator</strong></div>
            <div><span>Approval date</span><strong>{formatDate(record.createdDate)} at {record.requestedAt}</strong></div>
          </div>
          <div className="amount-strip">
            <div><span>Bill amount</span><strong>{formatCurrency(record.billAmount)}</strong></div>
            <div><span>Approved discount</span><strong className="amount-emphasis">{formatCurrency(record.discountAmount)}</strong></div>
            <div><span>Patient payable</span><strong>{formatCurrency(record.billAmount - record.discountAmount)}</strong></div>
          </div>
          <div className="record-footer">
            <p><Icon name="info" size={15} /> Reverting this status returns the request to Pending and keeps the original approval in the audit history.</p>
            <button className="button button-outline" type="button" onClick={() => onRevert(record)}><Icon name="undo" size={16} /> Revert approval</button>
          </div>
        </section>
      ) : searchedId === -1 ? (
        <EmptyState title="No approved record found" detail="Check the lab number or use Discount Approval to review pending requests." />
      ) : null}
    </div>
  );
}

export function BillAfterTool({
  kind,
  cases,
  activities,
  notify,
  onSubmit,
  initialQuery = "",
}: {
  kind: "discount" | "refund";
  cases: BillCase[];
  activities: Record<string, string>;
  notify: (message: string, tone?: ToastState["tone"]) => void;
  onSubmit: (payload: { kind: "discount" | "refund"; bill: BillCase; amount: number; reason: string; method: string }) => void;
  initialQuery?: string;
}) {
  const [labNumber, setLabNumber] = useState(initialQuery);
  const [bill, setBill] = useState<BillCase | null>(() => cases.find((item) => item.labNo === initialQuery) ?? null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("Original payment method");
  const isDiscount = kind === "discount";

  useEffect(() => {
    if (!initialQuery) return;
    setLabNumber(initialQuery);
    setBill(cases.find((item) => item.labNo === initialQuery) ?? null);
  }, [initialQuery, cases]);

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = labNumber.trim().toLowerCase();
    const found = cases.find((item) => item.labNo.toLowerCase() === value || item.visitNo.toLowerCase() === value);
    setBill(found ?? null);
    setAmount("");
    setReason("");
    if (!value) notify("Enter a lab number or visit number to search.", "error");
    else if (!found) notify("No completed bill matched that number.", "info");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bill) return;
    const numericAmount = Number(amount);
    const limit = isDiscount ? bill.billAmount : bill.paidAmount;
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      notify("Enter an amount greater than zero.", "error");
      return;
    }
    if (numericAmount > limit) {
      notify(`The amount cannot exceed ${formatCurrency(limit)}.`, "error");
      return;
    }
    if (!reason.trim()) {
      notify("Select a reason before submitting.", "error");
      return;
    }
    onSubmit({ kind, bill, amount: numericAmount, reason, method });
  };

  return (
    <div className="tool-stack">
      <form className="filter-panel compact-search-panel" onSubmit={search}>
        <div className="panel-label-row"><div><span className="overline">Bill lookup</span><p>Enter a lab number or visit number to load the completed bill.</p></div></div>
        <div className="compact-search-row">
          <Field label="Lab number / visit number"><input className="control" placeholder="e.g. LAB-861274" value={labNumber} onChange={(event) => setLabNumber(event.target.value)} /></Field>
          <button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search bill</button>
          <span className="example-hint">Sample: LAB-861274</span>
        </div>
      </form>

      {bill && (
        <div className="billing-layout">
          <section className="record-panel bill-summary-panel">
            <div className="results-heading">
              <div><span className="overline">Completed bill</span><h2>{bill.patient}</h2><p>{bill.labNo} <span className="separator-dot">/</span> {bill.visitNo}</p></div>
              <StatusBadge status={bill.balance > 0 ? "Partially paid" : "Paid"} />
            </div>
            <div className="bill-meta"><span><Icon name="home" size={14} /> {bill.centre}</span><span><Icon name="calendar" size={14} /> {formatDate(bill.date)}</span><span><Icon name="user" size={14} /> {bill.patientNo}</span></div>
            <div className="bill-lines">
              <div className="bill-line bill-line-heading"><span>Billed service</span><span>Amount</span></div>
              {bill.items.map((item, index) => <div className="bill-line" key={item}><span>{item}</span><span>{formatCurrency(billLineAmount(bill, index))}</span></div>)}
            </div>
            <div className="bill-totals">
              <div><span>Bill total</span><strong>{formatCurrency(bill.billAmount)}</strong></div>
              <div><span>Paid to date</span><strong>{formatCurrency(bill.paidAmount)}</strong></div>
              <div><span>Outstanding</span><strong>{formatCurrency(bill.balance)}</strong></div>
            </div>
            {activities[bill.labNo] && <div className="inline-success"><Icon name="check" size={17} /><span>{activities[bill.labNo]}</span></div>}
          </section>

          <form className="action-panel" onSubmit={submit}>
            <div className="panel-label-row"><div><span className="overline">{isDiscount ? "Discount request" : "Refund request"}</span><h2>{isDiscount ? "Adjust the billed amount" : "Start a refund"}</h2><p>{isDiscount ? "Add a reason and amount for audit review." : "Refunds are limited to the amount already paid."}</p></div></div>
            <Field label={isDiscount ? "Discount amount" : "Refund amount"}>
              <div className="input-with-prefix"><span>INR</span><input className="control" type="number" min="1" max={isDiscount ? bill.billAmount : bill.paidAmount} step="1" placeholder="0" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
            </Field>
            <Field label="Reason">
              <select className="control" value={reason} onChange={(event) => setReason(event.target.value)}>
                <option value="">Select a reason</option>
                <option>Corporate contract adjustment</option>
                <option>Billing correction</option>
                <option>Patient service recovery</option>
                <option>Duplicate payment</option>
              </select>
            </Field>
            {!isDiscount && <Field label="Refund to">
              <select className="control" value={method} onChange={(event) => setMethod(event.target.value)}>
                <option>Original payment method</option><option>UPI</option><option>Bank transfer</option><option>Cash</option>
              </select>
            </Field>}
            <div className="action-note"><Icon name="info" size={15} /><span>{isDiscount ? "A discount request does not change the receipt until approved." : "Refunds require an authorized approval before payment is released."}</span></div>
            <button className="button button-primary button-wide" type="submit"><Icon name={isDiscount ? "approval" : "refund"} size={16} /> {isDiscount ? "Submit discount request" : "Submit refund request"}</button>
          </form>
        </div>
      )}
    </div>
  );
}

export function CancelReceiptTool({
  receipts,
  onCancel,
  notify,
}: {
  receipts: ReceiptRecord[];
  onCancel: (record: ReceiptRecord) => void;
  notify: (message: string, tone?: ToastState["tone"]) => void;
}) {
  const [filters, setFilters] = useState({
    term: "",
    centre: "All centres",
    mode: "All modes",
    fromDate: todayIso,
    toDate: todayIso,
    status: "Active",
  });
  const [applied, setApplied] = useState(filters);
  const visible = receipts.filter((receipt) => {
    const termMatch = !applied.term || `${receipt.receiptNo} ${receipt.labNo} ${receipt.patient}`.toLowerCase().includes(applied.term.toLowerCase());
    const centreMatch = applied.centre === "All centres" || receipt.centre === applied.centre;
    const modeMatch = applied.mode === "All modes" || receipt.mode === applied.mode;
    const statusMatch = applied.status === "All statuses" || receipt.status === applied.status;
    const dateMatch = (!applied.fromDate || receipt.date >= applied.fromDate) && (!applied.toDate || receipt.date <= applied.toDate);
    return termMatch && centreMatch && modeMatch && statusMatch && dateMatch;
  });

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={(event) => {
        event.preventDefault();
        if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
          notify("The start date must be before the end date.", "error");
          return;
        }
        setApplied(filters);
      }}>
        <div className="panel-label-row"><div><span className="overline">Receipt search</span><p>Use a receipt, lab number or patient name to narrow the register.</p></div></div>
        <div className="filter-grid receipt-filters">
          <Field label="Receipt / lab number"><input className="control" placeholder="Search receipt or lab no." value={filters.term} onChange={(event) => setFilters({ ...filters, term: event.target.value })} /></Field>
          <Field label="Centre"><select className="control" value={filters.centre} onChange={(event) => setFilters({ ...filters, centre: event.target.value })}><option>All centres</option>{centres.slice(1).map((centre) => <option key={centre}>{centre}</option>)}</select></Field>
          <Field label="Payment mode"><select className="control" value={filters.mode} onChange={(event) => setFilters({ ...filters, mode: event.target.value })}><option>All modes</option><option>Cash</option><option>UPI</option><option>Card</option></select></Field>
          <Field label="From date"><input className="control" type="date" value={filters.fromDate} onChange={(event) => setFilters({ ...filters, fromDate: event.target.value })} /></Field>
          <Field label="To date"><input className="control" type="date" value={filters.toDate} onChange={(event) => setFilters({ ...filters, toDate: event.target.value })} /></Field>
          <Field label="Receipt status"><select className="control" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option>Active</option><option>Cancelled</option><option>All statuses</option></select></Field>
        </div>
        <div className="filter-footer"><span className="helper-copy"><Icon name="info" size={14} /> A cancelled receipt cannot be restored from this screen.</span><button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search receipts</button></div>
      </form>
      <section className="results-panel">
        <div className="results-heading"><div><h2>Receipt register</h2><p>{visible.length} {visible.length === 1 ? "receipt" : "receipts"} found</p></div><span className="quiet-label">Sorted by most recent</span></div>
        {visible.length ? <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Receipt / lab number</th><th>Patient</th><th>Centre</th><th>Payment</th><th>Rate type</th><th>Date / time</th><th>Amount</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{visible.map((receipt) => <tr key={receipt.id}>
            <td><strong className="cell-main">{receipt.receiptNo}</strong><span className="table-secondary">{receipt.labNo}</span></td>
            <td>{receipt.patient}</td><td>{receipt.centre}</td><td>{receipt.mode}</td><td>{receipt.rateType}</td><td>{formatDate(receipt.date)} <span className="table-secondary">{receipt.time}</span></td><td><strong>{formatCurrency(receipt.amount)}</strong></td><td><StatusBadge status={receipt.status} />{receipt.cancelReason && <span className="table-secondary">{receipt.cancelReason}</span>}</td>
            <td>{receipt.status === "Active" ? <button className="table-action table-action-danger" type="button" onClick={() => onCancel(receipt)}>Cancel receipt</button> : <span className="quiet-label">No action</span>}</td>
          </tr>)}</tbody>
        </table></div> : <EmptyState title="No receipts found" detail="Adjust the search criteria and try again." />}
        <div className="table-footnote">Receipt cancellations are recorded with user, time and reason.</div>
      </section>
    </div>
  );
}


