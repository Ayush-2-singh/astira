import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { exportCsv, exportExcel } from "@/lib/export";
import { mockFranchiseCharges, mockFranchiseInvoices } from "@/lib/mockData";
import type {
  FranchiseChargeLine,
  FranchiseInvoiceLine,
  FranchiseInvoiceRecord,
  ReferrerAccount,
  ToastState,
} from "@/lib/types";

/**
 * B2B franchise invoicing.
 *
 * The arithmetic here mirrors backend/src/invoicing/franchise-invoice.ts exactly
 * — same rounding, same intra/inter-state split, same rupee round-off — because
 * a screen that disagrees with the invoice it prints is worse than no screen.
 *
 * GST state codes used below: 36 Telangana (the lab), 27 Maharashtra, 29 Karnataka.
 */

const LAB_STATE = "36";
const GST_RATE = 5;
const TDS_PCT = 5;
const SAC = "999312";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function computeLine(line: FranchiseChargeLine, placeOfSupply: string): FranchiseInvoiceLine {
  const taxable = round2(line.quantity * line.rate);
  const tax = round2((taxable * GST_RATE) / 100);
  const intra = placeOfSupply === LAB_STATE;
  const cgst = intra ? Math.floor((tax / 2) * 100) / 100 : 0;
  const sgst = intra ? round2(tax - cgst) : 0;
  const igst = intra ? 0 : tax;
  return {
    description: line.description,
    sacCode: SAC,
    quantity: line.quantity,
    rate: round2(line.rate),
    taxable,
    cgst,
    sgst,
    igst,
    total: round2(taxable + tax),
  };
}

function totalInvoice(lines: FranchiseInvoiceLine[]) {
  const taxable = round2(lines.reduce((s, l) => s + l.taxable, 0));
  const cgst = round2(lines.reduce((s, l) => s + l.cgst, 0));
  const sgst = round2(lines.reduce((s, l) => s + l.sgst, 0));
  const igst = round2(lines.reduce((s, l) => s + l.igst, 0));
  const tax = round2(cgst + sgst + igst);
  const subTotal = round2(taxable + tax);
  const grandTotal = Math.round(subTotal);
  return {
    taxable, cgst, sgst, igst, tax, subTotal,
    roundOff: round2(grandTotal - subTotal),
    grandTotal,
    supplyType: (igst > 0 ? "inter-state" : "intra-state") as "inter-state" | "intra-state",
  };
}

function settlement(commission: number) {
  const gross = round2(commission);
  const tds = round2((gross * TDS_PCT) / 100);
  return { gross, tds, netPayable: round2(gross - tds) };
}

function ageing(dueAt: string, asOf = new Date()) {
  const days = Math.floor((asOf.getTime() - new Date(dueAt).getTime()) / 86_400_000);
  if (days <= 0) return "Current" as const;
  if (days <= 30) return "1-30" as const;
  if (days <= 60) return "31-60" as const;
  return "60+" as const;
}

const INDIAN_STATES = [
  { code: "36", name: "Telangana (36)" },
  { code: "27", name: "Maharashtra (27)" },
  { code: "29", name: "Karnataka (29)" },
  { code: "09", name: "Uttar Pradesh (09)" },
];

export function FranchiseInvoicingTool({
  accounts,
  notify,
}: {
  accounts: ReferrerAccount[];
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const franchises = useMemo(() => accounts.filter((a) => a.type === "Franchise"), [accounts]);
  const [franchiseCode, setFranchiseCode] = useState(franchises[0]?.code ?? "");
  const [placeOfSupply, setPlaceOfSupply] = useState("36");
  const [periodFrom, setPeriodFrom] = useState("2026-11-01");
  const [periodTo, setPeriodTo] = useState("2026-11-30");
  const [charges, setCharges] = useState<FranchiseChargeLine[]>(mockFranchiseCharges);
  const [invoices, setInvoices] = useState<FranchiseInvoiceRecord[]>(
    mockFranchiseInvoices as FranchiseInvoiceRecord[],
  );

  const franchise = franchises.find((f) => f.code === franchiseCode) ?? franchises[0];

  const lines = useMemo(
    () => charges.map((c) => computeLine(c, placeOfSupply)),
    [charges, placeOfSupply],
  );
  const totals = useMemo(() => totalInvoice(lines), [lines]);

  // Commission the franchise earned on collections in the period (mock statement).
  const commissionEarned = useMemo(
    () => Math.round(totals.taxable * ((franchise?.commissionPct ?? 0) / 100) * 10) / 10,
    [totals.taxable, franchise],
  );
  const settle = useMemo(() => settlement(commissionEarned), [commissionEarned]);

  const openInvoices = invoices.filter((i) => i.status !== "Paid");
  const outstanding = openInvoices.reduce((s, i) => s + i.grandTotal, 0);
  const overdue = invoices.filter((i) => i.status === "Overdue").reduce((s, i) => s + i.grandTotal, 0);

  const nextNumber = useMemo(() => {
    const nums = invoices
      .map((i) => Number(i.invoiceNo.slice(i.invoiceNo.lastIndexOf("/") + 1)))
      .filter((n) => Number.isFinite(n));
    const seq = (nums.length ? Math.max(...nums) : 0) + 1;
    return `FI/2026-27/13817/${String(seq).padStart(4, "0")}`;
  }, [invoices]);

  const setQty = (id: string, quantity: number) =>
    setCharges((cur) => cur.map((c) => (c.id === id ? { ...c, quantity: Math.max(0, quantity) } : c)));

  const issue = () => {
    if (!franchise) {
      notify("Pick a franchise first.", "error");
      return;
    }
    if (new Date(periodFrom) > new Date(periodTo)) {
      notify("Billing period start must be before its end.", "error");
      return;
    }
    if (totals.grandTotal <= 0) {
      notify("Nothing to invoice — every line is zero.", "error");
      return;
    }

    const issuedAt = new Date().toISOString().slice(0, 10);
    const dueAt = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
    const record: FranchiseInvoiceRecord = {
      id: `finv-${Date.now()}`,
      invoiceNo: nextNumber,
      franchiseCode: franchise.code,
      franchiseName: franchise.name,
      centreCode: "13817",
      periodFrom,
      periodTo,
      placeOfSupply,
      supplyType: totals.supplyType,
      taxable: totals.taxable,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      commission: settle.gross,
      tds: settle.tds,
      netPayable: settle.netPayable,
      status: "Issued",
      issuedAt,
      dueAt,
      lines,
    };
    setInvoices((cur) => [record, ...cur]);
    notify(`Invoice ${record.invoiceNo} issued — ${formatCurrency(record.grandTotal)}`, "success");
  };

  const markPaid = (id: string) => {
    const inv = invoices.find((i) => i.id === id);
    setInvoices((cur) => cur.map((i) => (i.id === id ? { ...i, status: "Paid" } : i)));
    notify(`${inv?.invoiceNo ?? "Invoice"} marked paid.`, "success");
  };

  const exportInvoices = (kind: "csv" | "excel") => {
    const rows: Record<string, string | number>[] = invoices.map((i) => ({
      "Invoice no": i.invoiceNo,
      Franchise: i.franchiseName,
      Period: `${i.periodFrom} to ${i.periodTo}`,
      Supply: i.supplyType,
      Taxable: i.taxable,
      CGST: i.cgst,
      SGST: i.sgst,
      IGST: i.igst,
      "Round off": i.roundOff,
      Total: i.grandTotal,
      Status: i.status,
      Due: i.dueAt,
    }));
    if (kind === "csv") exportCsv("franchise-invoices", rows);
    else exportExcel("franchise-invoices", rows);
    notify(`Franchise invoice ledger exported (${kind.toUpperCase()}).`);
  };

  const gstRows: Array<[string, number]> = totals.igst
    ? [["IGST", totals.igst]]
    : [["CGST", totals.cgst], ["SGST", totals.sgst]];

  return (
    <div className="tool-stack">
      {/* ── Billing run ── */}
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">B2B franchise billing</span>
            <p>
              GST invoice per franchise for the period. SAC {SAC} · {GST_RATE}% · TDS {TDS_PCT}% u/s 194H on
              commission.
            </p>
          </div>
          <span className="quiet-label">Next no. <strong>{nextNumber}</strong></span>
        </div>

        <div className="filter-grid filter-grid-4">
          <label className="field">
            <span>Franchise</span>
            <select className="control" value={franchiseCode} onChange={(e) => setFranchiseCode(e.target.value)}>
              {franchises.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.name} · {f.code} · {f.commissionPct}% commission
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Period from</span>
            <input className="control" type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>Period to</span>
            <input className="control" type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} />
          </label>
          <label className="field">
            <span>Place of supply</span>
            <select className="control" value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)}>
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> {totals.supplyType === "intra-state"
              ? "Intra-state supply — CGST and SGST at 2.5% each."
              : "Inter-state supply — IGST at 5%. CGST and SGST stay at zero."}
          </span>
          <button className="button button-primary" type="button" onClick={issue}>
            <Icon name="receipt" size={16} /> Issue invoice
          </button>
        </div>
      </section>

      {/* ── Charge lines + totals ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Charge lines</h2>
            <p>Quantities come from the franchise's collection report for the period; edit before issuing.</p>
          </div>
          <span className="quiet-label">{lines.length} lines</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>SAC</th>
                <th className="numeric">Qty</th>
                <th className="numeric">Rate</th>
                <th className="numeric">Taxable</th>
                <th className="numeric">GST</th>
                <th className="numeric">Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={charges[idx].id}>
                  <td>{l.description}</td>
                  <td className="muted">{l.sacCode}</td>
                  <td className="numeric">
                    <input
                      className="control control-inline"
                      type="number"
                      min={0}
                      aria-label={`Quantity for ${l.description}`}
                      value={charges[idx].quantity}
                      onChange={(e) => setQty(charges[idx].id, Number(e.target.value))}
                    />
                  </td>
                  <td className="numeric">{formatCurrency(l.rate)}</td>
                  <td className="numeric">{formatCurrency(l.taxable)}</td>
                  <td className="numeric">{formatCurrency(l.cgst + l.sgst + l.igst)}</td>
                  <td className="numeric"><strong>{formatCurrency(l.total)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="summary-grid">
          <div className="summary-card">
            <span>Taxable value</span>
            <strong data-testid="taxable-value">{formatCurrency(totals.taxable)}</strong>
            <small>{totals.supplyType}</small>
          </div>
          {gstRows.map(([label, value]) => (
            <div className="summary-card" key={label}>
              <span>{label} @ {GST_RATE / 2}%</span>
              <strong data-testid={`gst-${label.toLowerCase()}`}>{formatCurrency(value)}</strong>
              <small>{label === "IGST" ? "inter-state levy" : "intra-state levy"}</small>
            </div>
          ))}
          <div className="summary-card">
            <span>Round off</span>
            <strong>
              {totals.roundOff === 0
                ? formatCurrency(0)
                : `${totals.roundOff > 0 ? "+" : "−"}${formatCurrency(Math.abs(totals.roundOff))}`}
            </strong>
            <small>to the nearest rupee</small>
          </div>
          <div className="summary-card summary-card-accent">
            <span>Invoice total</span>
            <strong data-testid="invoice-total">{formatCurrency(totals.grandTotal)}</strong>
            <small>incl. GST</small>
          </div>
        </div>
      </section>

      {/* ── Commission settlement ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Commission settlement</h2>
            <p>
              {franchise?.name ?? "Franchise"} earns {franchise?.commissionPct ?? 0}% on collections in the period;
              TDS is withheld at {TDS_PCT}%.
            </p>
          </div>
          <span className="quiet-label">Sec 194H</span>
        </div>
        <div className="summary-grid">
          <div className="summary-card">
            <span>Commission earned</span>
            <strong>{formatCurrency(settle.gross)}</strong>
            <small>taxable value × {franchise?.commissionPct ?? 0}%</small>
          </div>
          <div className="summary-card">
            <span>TDS withheld</span>
            <strong data-testid="tds">{formatCurrency(settle.tds)}</strong>
            <small>u/s 194H @ {TDS_PCT}%</small>
          </div>
          <div className="summary-card summary-card-accent">
            <span>Net payable</span>
            <strong data-testid="net-payable">{formatCurrency(settle.netPayable)}</strong>
            <small>paid by NEFT on issue</small>
          </div>
        </div>
      </section>

      {/* ── Ledger ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Franchise ledger</h2>
            <p>{openInvoices.length} open invoices · {overdue > 0 ? `${formatCurrency(overdue)} overdue` : "nothing overdue"}</p>
          </div>
          <div className="heading-actions">
            <button className="button" type="button" onClick={() => exportInvoices("csv")}>
              <Icon name="download" size={16} /> CSV
            </button>
            <button className="button" type="button" onClick={() => exportInvoices("excel")}>
              <Icon name="download" size={16} /> Excel
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Franchise</th>
                <th>Period</th>
                <th>Supply</th>
                <th className="numeric">Total</th>
                <th className="numeric">TDS</th>
                <th>Due</th>
                <th>Ageing</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td><strong>{i.invoiceNo}</strong></td>
                  <td>{i.franchiseName}</td>
                  <td className="muted">{formatDate(i.periodFrom)} – {formatDate(i.periodTo)}</td>
                  <td className="muted">{i.supplyType}</td>
                  <td className="numeric">{formatCurrency(i.grandTotal)}</td>
                  <td className="numeric muted">{formatCurrency(i.tds)}</td>
                  <td className="muted">{formatDate(i.dueAt)}</td>
                  <td className="muted">{i.status === "Paid" ? "—" : ageing(i.dueAt)}</td>
                  <td><StatusBadge status={i.status} /></td>
                  <td>
                    {i.status !== "Paid" && (
                      <button className="button button-quiet" type="button" onClick={() => markPaid(i.id)}>
                        Mark paid
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> Outstanding {formatCurrency(outstanding)} across {openInvoices.length} invoices.
            The signed PDF comes from <code>GET /api/v1/invoicing/franchise/:id/pdf</code>.
          </span>
        </div>
      </section>
    </div>
  );
}
