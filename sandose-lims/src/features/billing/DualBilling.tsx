import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { exportCsv } from "@/lib/export";
import {
  mockBillingEntities,
  mockEntityBills,
  mockEntityCreditLines,
  mockEntityDiscountPolicies,
  mockEntityServices,
  mockInterEntityPositions,
} from "@/lib/mockData";
import type {
  BillingEntityRecord,
  CreditStatus,
  EntityBill,
  EntityCreditLine,
  EntityService,
  InterEntityPosition,
  RefundPlanLeg,
  ToastState,
} from "@/lib/types";

/**
 * Dual-entity billing — one front desk, two legal entities.
 *
 * The screen is built around the fact that the hospital and the pathology lab are
 * different companies: different GSTIN, different invoice series, different tax
 * treatment. So the entity is chosen *before* anything else, and every number on
 * screen (series, tax columns, totals) follows that choice.
 *
 * A single visit can legitimately produce two bills. They are shown as two
 * invoices — never as one combined invoice — with the combined figure labelled
 * as informational.
 */

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Credit position for one (account, entity) pair, mirroring the backend rule:
 * limit 0 means cash only, exactly-on-limit is allowed, ≥80% is a warning.
 */
const creditPosition = (line: EntityCreditLine, prospectiveBill = 0) => {
  const limit = round2(line.creditLimit);
  const outstanding = round2(line.outstanding);
  const headroom = round2(Math.max(0, limit - outstanding));
  if (limit <= 0) {
    return { status: "cash-only" as CreditStatus, limit: 0, outstanding, headroom: 0, util: 0, allowed: false, projected: outstanding + prospectiveBill };
  }
  const projected = round2(outstanding + prospectiveBill);
  const util = Math.round((projected / limit) * 1000) / 10;
  const allowed = projected <= limit;
  const status: CreditStatus = !allowed ? "blocked" : util >= 80 ? "near-limit" : "ok";
  return { status, limit, outstanding, headroom, util, allowed, projected };
};

const discountVerdict = (pct: number, autoPct: number, maxPct: number, amount: number, base: number) => {
  if (amount <= 0) return { status: "none" as const, note: "No discount on this bill." };
  if (base <= 0) return { status: "declined" as const, note: "Add a service first — a discount needs a bill to reduce." };
  if (amount > base) return { status: "declined" as const, note: `A discount of ${amount} cannot exceed the bill of ${base}.` };
  if (pct > maxPct) {
    return { status: "declined" as const, note: `${pct}% is above the ${maxPct}% ceiling — refused, not queued for approval.` };
  }
  if (pct > autoPct) {
    return { status: "needs-approval" as const, note: `${pct}% is inside the ${maxPct}% ceiling but above the ${autoPct}% auto-approval limit — route to an approver.` };
  }
  return { status: "auto-approved" as const, note: `${pct}% is within the ${autoPct}% a cashier may waive alone.` };
};

const humanTax = (bill: EntityBill) => {
  if (bill.exempt) return "Exempt";
  if (bill.igst > 0) return `IGST ${formatCurrency(bill.igst)}`;
  return `CGST ${formatCurrency(bill.cgst)} + SGST ${formatCurrency(bill.sgst)}`;
};

export function DualBillingTool({
  notify,
}: {
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const entities = mockBillingEntities as BillingEntityRecord[];
  const [activeCode, setActiveCode] = useState(entities[0].code);
  const [bills, setBills] = useState<EntityBill[]>(mockEntityBills as EntityBill[]);
  const [positions, setPositions] = useState<InterEntityPosition[]>(mockInterEntityPositions as InterEntityPosition[]);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [patientName, setPatientName] = useState("Rahul Verma");
  const [visitNo, setVisitNo] = useState("VIS-8841");
  const [placeOfSupply, setPlaceOfSupply] = useState("36");
  const [creditAccount, setCreditAccount] = useState("APEX");
  const [onCredit, setOnCredit] = useState(false);
  const [discountInput, setDiscountInput] = useState("");
  const [refundBillId, setRefundBillId] = useState<string | null>(null);
  const [refundInput, setRefundInput] = useState("");

  const entity = entities.find((e) => e.code === activeCode) ?? entities[0];
  const other = entities.find((e) => e.code !== entity.code);

  const ownServices = mockEntityServices.filter((s) => s.entityCode === entity.code);
  const foreignServices = mockEntityServices.filter((s) => s.entityCode !== entity.code);

  const chosen: EntityService[] = useMemo(
    () => mockEntityServices.filter((s) => selectedServices.includes(s.id)),
    [selectedServices],
  );
  const foreignChosen = chosen.filter((s) => s.entityCode !== entity.code);
  const taxable = round2(chosen.filter((s) => s.entityCode === entity.code).reduce((s, x) => s + x.amount, 0));

  // Same arithmetic as the backend: exempt → no tax; taxable → CGST/SGST or IGST.
  const tax = useMemo(() => {
    if (entity.exempt) {
      const grandTotal = Math.round(taxable);
      return { cgst: 0, sgst: 0, igst: 0, tax: 0, grandTotal, roundOff: round2(grandTotal - taxable) };
    }
    const amount = round2((taxable * entity.gstRate) / 100);
    const intra = entity.stateCode === placeOfSupply;
    const cgst = intra ? Math.floor((amount / 2) * 100) / 100 : 0;
    const sgst = intra ? round2(amount - cgst) : 0;
    const igst = intra ? 0 : amount;
    const subTotal = round2(taxable + amount);
    const grandTotal = Math.round(subTotal);
    return { cgst, sgst, igst, tax: amount, grandTotal, roundOff: round2(grandTotal - subTotal) };
  }, [entity, taxable, placeOfSupply]);

  const nextNumber = useMemo(() => {
    const prefix = `${entity.invoicePrefix}/2026-27/`;
    const seqs = bills
      .filter((b) => b.billNo.startsWith(prefix))
      .map((b) => Number(b.billNo.slice(prefix.length)))
      .filter((n) => Number.isFinite(n));
    const next = (seqs.length ? Math.max(...seqs) : 0) + 1;
    return `${prefix}${String(next).padStart(6, "0")}`;
  }, [bills, entity]);

  const entityBills = bills.filter((b) => b.entityCode === entity.code);
  const entityCollected = entityBills.reduce((s, b) => s + b.paid, 0);
  const entityOutstanding = entityBills.reduce((s, b) => s + (b.grandTotal - b.paid), 0);
  const oweToOther = positions
    .filter((p) => p.collectorEntityCode === entity.code && p.outstanding > 0)
    .reduce((s, p) => s + p.outstanding, 0);
  const owedByOther = positions
    .filter((p) => p.beneficiaryEntityCode === entity.code && p.outstanding > 0)
    .reduce((s, p) => s + p.outstanding, 0);

  // ── Phase 9: credit, discount, refund, statement (all per entity) ──
  const creditLines = (mockEntityCreditLines as EntityCreditLine[]).filter((l) => l.accountCode === creditAccount);
  const creditAccounts = [
    ...new Map((mockEntityCreditLines as EntityCreditLine[]).map((l) => [l.accountCode, l.accountName])).entries(),
  ].map(([code, name]) => ({ code, name }));
  const creditFor = (code: string) =>
    creditLines.find((l) => l.entityCode === code) ?? {
      accountCode: creditAccount, accountName: "", entityCode: code, creditLimit: 0, outstanding: 0,
    };

  const policy = mockEntityDiscountPolicies.find((p) => p.entityCode === entity.code) ?? {
    entityCode: entity.code, autoApprovePct: 0, approvalPct: 0,
  };
  const discountAmount = Math.max(0, Number(discountInput) || 0);
  const discountPct = tax.grandTotal > 0 ? Math.round((discountAmount / tax.grandTotal) * 10000) / 100 : 0;
  const verdict = discountVerdict(discountPct, policy.autoApprovePct, policy.approvalPct, discountAmount, tax.grandTotal);
  const discountApplied = verdict.status === "declined" ? 0 : discountAmount;
  const payableTotal = round2(Math.max(0, tax.grandTotal - discountApplied));

  const activeCredit = creditFor(entity.code);
  const creditCheck = creditPosition(activeCredit, payableTotal);

  const paidBills = bills.filter((b) => b.paid > 0);
  // Default to the cross-entity case: that is the one with routing to explain.
  const refundBill =
    paidBills.find((b) => b.id === refundBillId) ??
    paidBills.find((b) => (b.collectedBy ?? b.entityCode) !== b.entityCode) ??
    paidBills[0];
  const refundAmount = Math.min(Math.max(0, Number(refundInput) || 0), refundBill?.paid ?? 0);
  const refundLegs: RefundPlanLeg[] =
    refundBill && refundAmount > 0
      ? [
          {
            collectorEntityCode: refundBill.collectedBy ?? refundBill.entityCode,
            amount: refundAmount,
            interEntity: (refundBill.collectedBy ?? refundBill.entityCode) !== refundBill.entityCode,
          },
        ]
      : [];
  const refundPayableDrop = refundLegs.filter((l) => l.interEntity).reduce((s, l) => s + l.amount, 0);

  const visitBills = bills.filter((b) => b.visitNo === visitNo.trim());
  // One statement, two suppliers: each entity keeps its own block and its own GSTIN.
  const statementGroups = entities
    .map((e) => {
      const group = visitBills.filter((b) => b.entityCode === e.code);
      return {
        entity: e,
        bills: group,
        taxable: round2(group.reduce((s, b) => s + b.taxable, 0)),
        tax: round2(group.reduce((s, b) => s + b.cgst + b.sgst + b.igst, 0)),
        total: round2(group.reduce((s, b) => s + b.grandTotal, 0)),
        paid: round2(group.reduce((s, b) => s + b.paid, 0)),
      };
    })
    .filter((g) => g.bills.length > 0);
  const statementTotal = round2(statementGroups.reduce((s, g) => s + g.total, 0));
  const statementBalance = round2(statementGroups.reduce((s, g) => s + g.total - g.paid, 0));

  const toggleService = (service: EntityService) => {
    if (service.entityCode !== entity.code) {
      // The guard the whole feature exists for.
      notify(
        `${service.description} belongs to ${service.entityCode}, not ${entity.code}. A bill can only carry one GSTIN — raise a separate ${service.entityCode} bill for it.`,
        "error",
      );
      return;
    }
    setSelectedServices((cur) =>
      cur.includes(service.id) ? cur.filter((id) => id !== service.id) : [...cur, service.id],
    );
  };

  const issueBill = () => {
    if (foreignChosen.length) {
      notify(`Remove ${foreignChosen.length} line(s) from ${foreignChosen[0].entityCode} first.`, "error");
      return;
    }
    if (!chosen.length) {
      notify("Select at least one service to bill.", "error");
      return;
    }
    if (verdict.status === "declined") {
      notify(`${entity.code} policy: ${verdict.note}`, "error");
      return;
    }
    if (onCredit && !creditCheck.allowed) {
      notify(
        `${creditAccount} cannot take ${formatCurrency(payableTotal)} on ${entity.code} credit — ${activeCredit.creditLimit <= 0 ? "no credit line for this entity (cash only)" : "limit would be exceeded"}. The other entity's limit is unaffected.`,
        "error",
      );
      return;
    }
    const bill: EntityBill = {
      id: `eb-${Date.now()}`,
      billNo: nextNumber,
      entityCode: entity.code,
      patientName: patientName.trim() || "Walk-in patient",
      visitNo: visitNo.trim() || "VIS-WALKIN",
      placeOfSupply,
      taxable,
      cgst: tax.cgst,
      sgst: tax.sgst,
      igst: tax.igst,
      roundOff: tax.roundOff,
      grandTotal: payableTotal,
      paid: 0,
      exempt: entity.exempt,
      discount: discountApplied || undefined,
      createdAt: new Date().toISOString().slice(0, 10),
      lines: chosen.filter((s) => s.entityCode === entity.code).map((s) => ({ description: s.description, amount: s.amount })),
    };
    setBills((cur) => [bill, ...cur]);
    notify(`${bill.billNo} issued — ${formatCurrency(bill.grandTotal)} (${entity.exempt ? "exempt" : `GST ${entity.gstRate}%`})`, "success");
    setSelectedServices([]);
    setDiscountInput("");
  };

  const takePayment = (bill: EntityBill) => {
    const due = round2(bill.grandTotal - bill.paid);
    if (due <= 0) {
      notify(`${bill.billNo} is already settled.`);
      return;
    }
    setBills((cur) => cur.map((b) => (b.id === bill.id ? { ...b, paid: b.grandTotal } : b)));
    // Money taken by one entity for the other becomes an inter-entity payable.
    if (bill.entityCode !== entity.code) {
      setPositions((cur) =>
        cur.map((p) =>
          p.collectorEntityCode === entity.code && p.beneficiaryEntityCode === bill.entityCode
            ? { ...p, collected: p.collected + due, outstanding: p.outstanding + due }
            : p,
        ),
      );
      notify(`${formatCurrency(due)} collected for ${bill.entityCode} — recorded as payable to ${bill.entityCode}.`, "info");
    } else {
      notify(`${formatCurrency(due)} received for ${bill.billNo}.`, "success");
    }
  };

  const settle = (position: InterEntityPosition) => {
    if (position.outstanding <= 0) {
      notify("Nothing outstanding in this direction.", "info");
      return;
    }
    setPositions((cur) =>
      cur.map((p) =>
        p === position ? { ...p, remitted: p.remitted + p.outstanding, outstanding: 0 } : p,
      ),
    );
    notify(`${position.collectorEntityCode} settled ${formatCurrency(position.outstanding)} to ${position.beneficiaryEntityCode}.`, "success");
  };

  const exportLedger = () => {
    exportCsv(
      `bills-${entity.code}`,
      entityBills.map((b) => ({
        "Bill no": b.billNo,
        Patient: b.patientName,
        Visit: b.visitNo,
        Taxable: b.taxable,
        CGST: b.cgst,
        SGST: b.sgst,
        IGST: b.igst,
        "Round off": b.roundOff,
        Total: b.grandTotal,
        Paid: b.paid,
        Treatment: b.exempt ? "Exempt" : `GST ${entity.gstRate}%`,
      })),
    );
    notify(`${entity.code} ledger exported (CSV).`);
  };

  const applyRefund = () => {
    if (!refundBill) {
      notify("No paid bill to refund.", "error");
      return;
    }
    if (refundAmount <= 0) {
      notify("Enter a refund amount within the amount actually collected.", "error");
      return;
    }
    const collector = refundBill.collectedBy ?? refundBill.entityCode;
    setBills((cur) => cur.map((b) => (b.id === refundBill.id ? { ...b, paid: round2(b.paid - refundAmount) } : b)));
    if (collector !== refundBill.entityCode) {
      setPositions((cur) =>
        cur.map((pos) =>
          pos.collectorEntityCode === collector && pos.beneficiaryEntityCode === refundBill.entityCode
            ? {
                ...pos,
                remitted: round2(pos.remitted + Math.min(refundAmount, pos.outstanding)),
                outstanding: round2(Math.max(0, pos.outstanding - refundAmount)),
              }
            : pos,
        ),
      );
      notify(
        `${formatCurrency(refundAmount)} refunded on ${refundBill.billNo} by ${refundBill.entityCode}. ${collector} held that money, so the ${collector} payable to ${refundBill.entityCode} drops by ${formatCurrency(refundAmount)}.`,
        "info",
      );
    } else {
      notify(`${formatCurrency(refundAmount)} refunded on ${refundBill.billNo} from ${collector}'s own collection — no settlement impact.`, "success");
    }
    setRefundInput("");
  };

  const downloadStatement = () => {
    if (!statementGroups.length) {
      notify(`No bills for ${visitNo} yet.`, "error");
      return;
    }
    const blocks = statementGroups
      .map((g) => {
        const rows = g.bills
          .map(
            (b) =>
              `<div style="display:flex;justify-content:space-between;font-size:11px;padding:3px 0"><span>${b.billNo} · ${b.createdAt}</span><span>Rs ${b.grandTotal.toFixed(2)}</span></div>`,
          )
          .join("");
        return `<section style="border:1px solid #e6e1d9;border-radius:10px;padding:14px 16px;margin-bottom:12px">
          <header style="display:flex;justify-content:space-between;font-size:12px;color:#24313f"><strong>${g.entity.legalName}</strong><span>${g.entity.code}</span></header>
          <p style="margin:4px 0 10px;font-size:10px;color:#7d8998;font-family:monospace">GSTIN ${g.entity.gstin ?? "unregistered"} · State ${g.entity.stateCode} · ${g.entity.exempt ? "Exempt supply" : `GST ${g.entity.gstRate}%`}</p>
          ${rows}
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:8px;padding-top:8px;border-top:1px dashed #e6e1d9"><span>Taxable Rs ${g.taxable.toFixed(2)} · Tax Rs ${g.tax.toFixed(2)}</span><strong>Rs ${g.total.toFixed(2)}</strong></div>
        </section>`;
      })
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Statement ${visitNo}</title></head>
      <body style="font-family:Georgia,serif;background:#fdfbf8;color:#24313f;padding:32px;max-width:720px;margin:0 auto">
      <h1 style="font-size:18px;margin:0 0 4px">Consolidated patient statement</h1>
      <p style="font-size:11px;color:#7d8998;margin:0 0 18px">${patientName} · ${visitNo} · generated ${new Date().toISOString().slice(0, 10)}</p>
      ${blocks}
      <div style="border:1px dashed #7a4a2b;border-radius:10px;padding:14px 16px;background:#fbf5ef">
        <strong style="font-size:12px">Combined summary (summary only)</strong>
        <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:6px"><span>Invoices</span><span>${statementGroups.reduce((s, g) => s + g.bills.length, 0)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:11px"><span>Total billed</span><span>Rs ${statementTotal.toFixed(2)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:11px"><span>Balance due</span><span>Rs ${statementBalance.toFixed(2)}</span></div>
        <p style="font-size:9.5px;color:#8a5a33;margin:8px 0 0">Each entity above issued its own tax invoice. This combined figure is a summary for the claim form and is not itself a tax invoice.</p>
      </div></body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `statement-${visitNo.trim() || "visit"}.html`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Consolidated statement for ${visitNo} prepared — ${statementGroups.length} suppliers, ${formatCurrency(statementTotal)}.`, "success");
  };

  return (
    <div className="tool-stack">
      {/* ── Entity switch: the first decision on this screen ── */}
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Billing entity</span>
            <p>Two legal entities, two GSTINs, two invoice series. Pick who is billing before anything else.</p>
          </div>
          <span className="quiet-label">Next no. <strong data-testid="next-bill-no">{nextNumber}</strong></span>
        </div>

        <div className="entity-switch" role="tablist" aria-label="Billing entity">
          {entities.map((e) => (
            <button
              key={e.code}
              type="button"
              role="tab"
              aria-selected={e.code === entity.code}
              className={`entity-tab${e.code === entity.code ? " entity-tab-active" : ""}`}
              onClick={() => {
                setActiveCode(e.code);
                setSelectedServices([]);
                notify(`Billing as ${e.name} — ${e.invoicePrefix} series.`, "info");
              }}
            >
              <span className="entity-tab-code">{e.invoicePrefix}</span>
              <span className="entity-tab-body">
                <strong>{e.name}</strong>
                <small>{e.legalName}</small>
                <small className="entity-tab-meta">
                  GSTIN {e.gstin ?? "unregistered"} · {e.exempt ? "Exempt supply" : `GST ${e.gstRate}%`}
                </small>
              </span>
            </button>
          ))}
        </div>

        <div className="entity-banner" data-testid="tax-banner">
          <Icon name={entity.exempt ? "info" : "receipt"} size={15} />
          <span>
            {entity.exempt
              ? "Exempt supply — no GST is charged. The bill still prints the GSTIN and the exemption reference (Notification 12/2017, Sl. 74)."
              : `Taxable supply — SAC ${entity.defaultSacCode} at ${entity.gstRate}%. ${
                  entity.stateCode === placeOfSupply
                    ? "Patient in the lab's state, so CGST + SGST apply."
                    : "Patient outside the lab's state, so IGST applies."
                }`}
          </span>
        </div>

        <div className="summary-grid">
          <div className="summary-card">
            <span>Collected today</span>
            <strong data-testid={`collected-${entity.code}`}>{formatCurrency(entityCollected)}</strong>
            <small>{entity.code} bills only</small>
          </div>
          <div className="summary-card">
            <span>Outstanding</span>
            <strong>{formatCurrency(entityOutstanding)}</strong>
            <small>{entityBills.filter((b) => b.paid < b.grandTotal).length} open bills</small>
          </div>
          <div className="summary-card">
            <span>{entity.code} owes</span>
            <strong>{formatCurrency(oweToOther)}</strong>
            <small>collected on behalf</small>
          </div>
          <div className="summary-card">
            <span>Owed to {entity.code}</span>
            <strong>{formatCurrency(owedByOther)}</strong>
            <small>awaiting settlement</small>
          </div>
        </div>
      </section>

      {/* ── Phase 9: credit belongs to the entity, never to the account ── */}
      <section className="results-panel" data-testid="credit-panel">
        <div className="results-heading">
          <div>
            <h2>Corporate credit — one limit per entity</h2>
            <p>
              An account may hold a credit line with each entity independently. A hospital exposure never
              gates pathology billing, and a lab exposure never gates the hospital.
            </p>
          </div>
          <StatusBadge status={`${entity.code}: ${creditCheck.status}`} />
        </div>

        <div className="filter-grid filter-grid-2" style={{ padding: "12px 16px 0" }}>
          <label className="field">
            <span>Credit account</span>
            <select
              className="control"
              value={creditAccount}
              onChange={(e) => setCreditAccount(e.target.value)}
              data-testid="credit-account"
            >
              {creditAccounts.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>This bill against {entity.code} credit</span>
            <input
              className="control"
              value={
                onCredit
                  ? `${formatCurrency(payableTotal)} → ${creditCheck.allowed ? "fits" : "refused"}`
                  : "Self-pay — credit not used"
              }
              readOnly
              data-testid="credit-check"
            />
          </label>
        </div>

        <label className="credit-toggle">
          <input
            type="checkbox"
            checked={onCredit}
            onChange={(e) => setOnCredit(e.target.checked)}
            data-testid="bill-on-credit"
          />
          <span>
            Bill this visit on <strong>{creditAccount}</strong> credit — untick for self-pay at the counter
          </span>
        </label>

        <div className="credit-grid">
          {entities.map((e) => {
            const line = creditFor(e.code);
            const pos = creditPosition(line, e.code === entity.code ? payableTotal : 0);
            const label =
              pos.status === "cash-only"
                ? "Cash only"
                : pos.status === "blocked"
                  ? "Blocked"
                  : pos.status === "near-limit"
                    ? `Near limit ${pos.util}%`
                    : `OK ${pos.util}%`;
            return (
              <div className={`credit-card credit-card-${pos.status}`} key={e.code} data-testid={`credit-${e.code}`}>
                <div className="credit-card-head">
                  <strong>{e.code}</strong>
                  <span className={`credit-chip credit-chip-${pos.status}`} data-testid={`credit-status-${e.code}`}>
                    {label}
                  </span>
                </div>
                <dl className="credit-figures">
                  <div>
                    <dt>Credit limit</dt>
                    <dd data-testid={`credit-limit-${e.code}`}>
                      {pos.limit > 0 ? formatCurrency(pos.limit) : "Cash only"}
                    </dd>
                  </div>
                  <div>
                    <dt>Outstanding</dt>
                    <dd data-testid={`credit-outstanding-${e.code}`}>{formatCurrency(pos.outstanding)}</dd>
                  </div>
                  <div>
                    <dt>Headroom</dt>
                    <dd data-testid={`credit-headroom-${e.code}`}>
                      {pos.limit > 0 ? formatCurrency(pos.headroom) : "—"}
                    </dd>
                  </div>
                </dl>
                <div className="credit-bar" aria-hidden="true">
                  <span style={{ width: `${pos.limit > 0 ? Math.min(100, pos.util) : 0}%` }} />
                </div>
                <small className="credit-note">
                  {pos.status === "cash-only"
                    ? `No ${e.code} credit line — this account pays ${e.code} bills at the counter.`
                    : pos.status === "blocked"
                      ? `${e.code} line is fully drawn or this bill overshoots it.`
                      : pos.status === "near-limit"
                        ? `${e.code} exposure is above 80% of the limit.`
                        : `Room on the ${e.code} line.`}
                </small>
              </div>
            );
          })}
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> No combined limit is ever shown or enforced
            <span data-testid="credit-no-combined" className="sr-only">
              No combined credit limit — limits are per entity
            </span>
            — the two lines belong to two different companies.
          </span>
        </div>
      </section>

      {/* ── New bill for the selected entity ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Raise a bill — {entity.invoicePrefix} series</h2>
            <p>Only {entity.code} services can be added. A line from another entity is refused, not re-homed.</p>
          </div>
          <StatusBadge status={entity.exempt ? "Exempt" : `GST ${entity.gstRate}%`} />
        </div>

        <div className="filter-grid filter-grid-4" style={{ padding: "12px 16px" }}>
          <label className="field">
            <span>Patient</span>
            <input className="control" value={patientName} onChange={(e) => setPatientName(e.target.value)} />
          </label>
          <label className="field">
            <span>Visit no</span>
            <input className="control" value={visitNo} onChange={(e) => setVisitNo(e.target.value)} />
          </label>
          <label className="field">
            <span>Patient state (place of supply)</span>
            <select className="control" value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)}>
              <option value="36">Telangana (36)</option>
              <option value="27">Maharashtra (27)</option>
              <option value="29">Karnataka (29)</option>
              <option value="09">Uttar Pradesh (09)</option>
            </select>
          </label>
          <label className="field">
            <span>Bill no (allocated on issue)</span>
            <input className="control" value={nextNumber} readOnly />
          </label>
        </div>

        <div className="service-picker">
          <div>
            <span className="quiet-label">{entity.code} services</span>
            {ownServices.map((s) => (
              <label className="service-row" key={s.id}>
                <input
                  type="checkbox"
                  checked={selectedServices.includes(s.id)}
                  onChange={() => toggleService(s)}
                  aria-label={`Add ${s.description}`}
                />
                <span>{s.description}</span>
                <small>{s.department}</small>
                <strong>{formatCurrency(s.amount)}</strong>
              </label>
            ))}
          </div>
          <div>
            <span className="quiet-label">{other?.code} services — not billable here</span>
            {foreignServices.map((s) => (
              <label className="service-row service-row-locked" key={s.id}>
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => toggleService(s)}
                  aria-label={`Try to add ${s.description}`}
                />
                <span>{s.description}</span>
                <small>{s.entityCode}</small>
                <strong>{formatCurrency(s.amount)}</strong>
              </label>
            ))}
          </div>
        </div>

        <div className="summary-grid">
          <div className="summary-card">
            <span>Taxable</span>
            <strong data-testid="dual-taxable">{formatCurrency(taxable)}</strong>
            <small>{chosen.length} line(s)</small>
          </div>
          {entity.exempt ? (
            <div className="summary-card">
              <span>GST</span>
              <strong data-testid="dual-gst">Exempt</strong>
              <small>Notification 12/2017, Sl. 74</small>
            </div>
          ) : (
            <>
              <div className="summary-card">
                <span>{tax.igst > 0 ? "IGST" : "CGST"}</span>
                <strong data-testid="dual-cgst">{formatCurrency(tax.igst > 0 ? tax.igst : tax.cgst)}</strong>
                <small>{tax.igst > 0 ? "inter-state" : "intra-state"}</small>
              </div>
              {tax.igst === 0 && (
                <div className="summary-card">
                  <span>SGST</span>
                  <strong data-testid="dual-sgst">{formatCurrency(tax.sgst)}</strong>
                  <small>intra-state</small>
                </div>
              )}
            </>
          )}
          <div className="summary-card">
            <span>Round off</span>
            <strong>{formatCurrency(Math.abs(tax.roundOff))}</strong>
            <small>{tax.roundOff === 0 ? "no adjustment" : tax.roundOff > 0 ? "added" : "waived"}</small>
          </div>
          <div className="summary-card summary-card-accent">
            <span>Bill total</span>
            <strong data-testid="dual-total">{formatCurrency(tax.grandTotal)}</strong>
            <small>{entity.invoicePrefix} series</small>
          </div>
        </div>

        <div className="policy-strip" data-testid="discount-policy">
          <div className="policy-head">
            <span className="quiet-label">Discount policy — {entity.code}</span>
            <span className="policy-limits" data-testid={`discount-limits-${entity.code}`}>
              Cashier up to {policy.autoApprovePct}% · approver up to {policy.approvalPct}% · above {policy.approvalPct}% refused
            </span>
          </div>
          <div className="policy-body">
            <label className="field">
              <span>Discount amount</span>
              <input
                className="control"
                type="number"
                min={0}
                step="1"
                placeholder="0"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                data-testid="discount-input"
              />
            </label>
            <div className={`policy-verdict policy-verdict-${verdict.status}`} data-testid="discount-verdict">
              <strong>
                {verdict.status === "none"
                  ? "No discount"
                  : verdict.status === "auto-approved"
                    ? `Auto-approved — ${discountPct}%`
                    : verdict.status === "needs-approval"
                      ? `Needs approval — ${discountPct}%`
                      : `Refused — ${discountPct}%`}
              </strong>
              <span>{verdict.note}</span>
            </div>
            <div className="policy-net">
              <span>Payable after discount</span>
              <strong data-testid="discount-net">{formatCurrency(payableTotal)}</strong>
              <small>
                Reduces {entity.code} revenue only{discountApplied > 0 ? ` — ${formatCurrency(discountApplied)} off ${formatCurrency(tax.grandTotal)}` : ""}
              </small>
            </div>
          </div>
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} />{" "}
            {foreignChosen.length > 0
              ? `${foreignChosen.length} wrong-entity line(s) selected — remove them to continue.`
              : `Patient state ${placeOfSupply} vs ${entity.code} state ${entity.stateCode}: ${
                  placeOfSupply === entity.stateCode ? "intra-state" : "inter-state"
                }.`}
          </span>
          <button className="button button-primary" type="button" onClick={issueBill} disabled={foreignChosen.length > 0}>
            <Icon name="receipt" size={16} /> Issue {entity.invoicePrefix} bill
          </button>
        </div>
      </section>

      {/* ── One visit, two invoices ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>One visit, two invoices</h2>
            <p>Visit {visitNo} — the hospital bill and the pathology bill stay separate documents.</p>
          </div>
          <span className="quiet-label">
            Combined {formatCurrency(bills.filter((b) => b.visitNo === visitNo).reduce((s, b) => s + b.grandTotal, 0))} (informational)
          </span>
        </div>
        <div className="split-bills">
          {entities.map((e) => {
            const group = bills.filter((b) => b.visitNo === visitNo && b.entityCode === e.code);
            const total = group.reduce((s, b) => s + b.grandTotal, 0);
            return (
              <div className="split-bill" key={e.code} data-testid={`split-${e.code}`}>
                <div className="split-bill-head">
                  <strong>{e.name}</strong>
                  <span className="quiet-label">{e.invoicePrefix} series</span>
                </div>
                <div className="split-bill-meta">
                  GSTIN {e.gstin} · {e.exempt ? "Exempt" : `GST ${e.gstRate}%`}
                </div>
                {group.length === 0 ? (
                  <p className="muted" style={{ padding: "10px 0" }}>No {e.code} bill for this visit.</p>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Bill</th>
                        <th className="numeric">Total</th>
                        <th className="numeric">Paid</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {group.map((b) => (
                        <tr key={b.id}>
                          <td><strong>{b.billNo}</strong></td>
                          <td className="numeric">{formatCurrency(b.grandTotal)}</td>
                          <td className="numeric">{formatCurrency(b.paid)}</td>
                          <td>
                            {b.paid < b.grandTotal && (
                              <button className="button button-quiet" type="button" onClick={() => takePayment(b)}>
                                Collect
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="split-bill-total">
                  <span>{e.code} total</span>
                  <strong>{formatCurrency(total)}</strong>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Ledger for the active entity ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>{entity.invoicePrefix} ledger</h2>
            <p>{entityBills.length} bills in this series · {entity.exempt ? "exempt, no tax columns" : `GST ${entity.gstRate}%`}</p>
          </div>
          <button className="button" type="button" onClick={exportLedger}>
            <Icon name="download" size={16} /> Export
          </button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Bill no</th>
                <th>Patient</th>
                <th>Visit</th>
                <th className="numeric">Taxable</th>
                <th>GST</th>
                <th className="numeric">Total</th>
                <th className="numeric">Balance</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entityBills.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.billNo}</strong></td>
                  <td>{b.patientName}</td>
                  <td className="muted">{b.visitNo}</td>
                  <td className="numeric">{formatCurrency(b.taxable)}</td>
                  <td className="muted">{humanTax(b)}</td>
                  <td className="numeric"><strong>{formatCurrency(b.grandTotal)}</strong></td>
                  <td className="numeric">{formatCurrency(round2(b.grandTotal - b.paid))}</td>
                  <td className="muted">{formatDate(b.createdAt)}</td>
                  <td>
                    {b.paid < b.grandTotal && (
                      <button className="button button-quiet" type="button" onClick={() => takePayment(b)}>
                        Collect
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Inter-entity settlement ── */}
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Collected on behalf of the other entity</h2>
            <p>
              Cash taken at one entity's counter for the other's bill is a payable, not revenue. It clears only through a
              settlement entry — never by netting it away.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Position</th>
                <th className="numeric">Collected</th>
                <th className="numeric">Remitted</th>
                <th className="numeric">Outstanding</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={`${p.collectorEntityCode}-${p.beneficiaryEntityCode}`}>
                  <td><strong>{p.direction}</strong></td>
                  <td className="numeric">{formatCurrency(p.collected)}</td>
                  <td className="numeric">{formatCurrency(p.remitted)}</td>
                  <td className="numeric" data-testid={`outstanding-${p.collectorEntityCode}-${p.beneficiaryEntityCode}`}>
                    {formatCurrency(p.outstanding)}
                  </td>
                  <td>
                    <button
                      className="button button-quiet"
                      type="button"
                      disabled={p.outstanding <= 0}
                      onClick={() => settle(p)}
                    >
                      Settle
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> Total open between entities{" "}
            {formatCurrency(positions.reduce((s, p) => s + p.outstanding, 0))}. Settlement mode defaults to NEFT.
          </span>
        </div>
      </section>

      {/* ── Phase 9: refund routing through inter-entity payables ── */}
      <section className="results-panel" data-testid="refund-panel">
        <div className="results-heading">
          <div>
            <h2>Refund a payment</h2>
            <p>
              A refund follows the money. If the other entity took the cash, its payable to the owner drops
              by the refunded amount instead of the refund being booked twice.
            </p>
          </div>
          <StatusBadge status={refundPayableDrop > 0 ? "Inter-entity" : "Own collection"} />
        </div>

        {!refundBill ? (
          <p className="helper-copy" style={{ padding: "0 16px 16px" }}>
            <Icon name="info" size={14} /> No paid bill yet — collect a payment first.
          </p>
        ) : (
          <>
            <div className="filter-grid filter-grid-3" style={{ padding: "12px 16px 0" }}>
              <label className="field">
                <span>Paid bill</span>
                <select
                  className="control"
                  value={refundBill.id}
                  onChange={(e) => setRefundBillId(e.target.value)}
                  data-testid="refund-bill"
                >
                  {paidBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNo} — {b.entityCode} · paid {formatCurrency(b.paid)}
                      {b.collectedBy && b.collectedBy !== b.entityCode ? ` (taken by ${b.collectedBy})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Refund amount</span>
                <input
                  className="control"
                  type="number"
                  min={0}
                  max={refundBill.paid}
                  placeholder={`max ${refundBill.paid}`}
                  value={refundInput}
                  onChange={(e) => setRefundInput(e.target.value)}
                  data-testid="refund-input"
                />
              </label>
              <label className="field">
                <span>Refundable</span>
                <input className="control" value={formatCurrency(refundBill.paid)} readOnly data-testid="refund-refundable" />
              </label>
            </div>

            <div className="refund-routes" data-testid="refund-route">
              {refundLegs.length === 0 ? (
                <span className="helper-copy">Enter an amount to see which books it comes out of.</span>
              ) : (
                refundLegs.map((leg, i) => (
                  <div className={`refund-leg${leg.interEntity ? " refund-leg-cross" : ""}`} key={`${leg.collectorEntityCode}-${i}`}>
                    <strong>{formatCurrency(leg.amount)}</strong>
                    <span>
                      refunded by {refundBill.entityCode} · cash held by {leg.collectorEntityCode}
                    </span>
                    <em>
                      {leg.interEntity
                        ? `reduces the ${leg.collectorEntityCode} → ${refundBill.entityCode} payable by ${formatCurrency(leg.amount)}`
                        : "no settlement impact — same entity"}
                    </em>
                  </div>
                ))
              )}
            </div>

            <div className="filter-footer">
              <span className="helper-copy">
                <Icon name="info" size={14} /> A refund never exceeds what was collected on the bill.
              </span>
              <button className="button button-primary" type="button" onClick={applyRefund} data-testid="refund-apply">
                <Icon name="receipt" size={16} /> Refund {refundAmount > 0 ? formatCurrency(refundAmount) : "amount"}
              </button>
            </div>
          </>
        )}
      </section>

      {/* ── Phase 9: one statement for insurance, still two suppliers ── */}
      <section className="results-panel" data-testid="statement-panel">
        <div className="results-heading">
          <div>
            <h2>Insurance statement — {visitNo || "this visit"}</h2>
            <p>
              One document for the claim file. Each entity keeps its own block, its own GSTIN and its own
              totals; the combined figure is labelled as a summary, never as an invoice.
            </p>
          </div>
          <StatusBadge status={`${statementGroups.reduce((s, g) => s + g.bills.length, 0)} invoices`} />
        </div>

        {statementGroups.length === 0 ? (
          <p className="helper-copy" style={{ padding: "0 16px 16px" }}>
            <Icon name="info" size={14} /> No bills raised for {visitNo} yet.
          </p>
        ) : (
          <>
            <div className="statement-blocks">
              {statementGroups.map((g) => (
                <div className="statement-block" key={g.entity.code} data-testid={`statement-entity-${g.entity.code}`}>
                  <div className="statement-block-head">
                    <strong>{g.entity.legalName}</strong>
                    <span>{g.entity.code}</span>
                  </div>
                  <p className="statement-block-meta">
                    GSTIN {g.entity.gstin ?? "unregistered"} · State {g.entity.stateCode} ·{" "}
                    {g.entity.exempt ? "Exempt supply" : `GST ${g.entity.gstRate}%`}
                  </p>
                  {g.bills.map((b) => (
                    <div className="statement-line" key={b.id}>
                      <span>
                        {b.billNo} · {formatDate(b.createdAt)}
                      </span>
                      <span>{formatCurrency(b.grandTotal)}</span>
                    </div>
                  ))}
                  <div className="statement-block-total">
                    <span>
                      Taxable {formatCurrency(g.taxable)} · Tax {formatCurrency(g.tax)}
                    </span>
                    <strong>{formatCurrency(g.total)}</strong>
                  </div>
                </div>
              ))}
            </div>

            <div className="statement-combined" data-testid="statement-combined">
              <div>
                <strong>Combined summary — summary only</strong>
                <small data-testid="statement-disclaimer">
                  Each entity above issued its own tax invoice. This is a summary for the claim form, not a
                  tax invoice.
                </small>
              </div>
              <dl>
                <div>
                  <dt>Invoices</dt>
                  <dd>{statementGroups.reduce((s, g) => s + g.bills.length, 0)}</dd>
                </div>
                <div>
                  <dt>Total billed</dt>
                  <dd data-testid="statement-total">{formatCurrency(statementTotal)}</dd>
                </div>
                <div>
                  <dt>Balance due</dt>
                  <dd data-testid="statement-balance">{formatCurrency(statementBalance)}</dd>
                </div>
              </dl>
            </div>

            <div className="filter-footer">
              <span className="helper-copy">
                <Icon name="info" size={14} /> PDF endpoint: GET /entities/statement/{visitNo}/pdf
              </span>
              <button className="button button-primary" type="button" onClick={downloadStatement} data-testid="statement-download">
                <Icon name="receipt" size={16} /> Consolidated statement
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
