import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import { formatCurrency, formatDate, todayIso } from "@/lib/format";
import { exportCsv, exportExcel } from "@/lib/export";
import { mockPhlebotomists, testCatalog } from "@/lib/mockData";
import type {
  HomeCollectionJob,
  ReferrerAccount,
  ReferrerStatement,
  ToastState,
} from "@/lib/types";

// ── 1. Referrer & Corporate Portal ──
export function ReferrerPortalTool({
  accounts,
  statements,
  notify,
}: {
  accounts: ReferrerAccount[];
  statements: Record<string, { visits: number; patients: number; billed: number; collected: number; outstanding: number; paidCommission: number }>;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [selected, setSelected] = useState(accounts[0]?.code ?? "");
  const [typeFilter, setTypeFilter] = useState<"All" | ReferrerAccount["type"]>("All");

  const visible = accounts.filter((a) => typeFilter === "All" || a.type === typeFilter);
  const account = accounts.find((a) => a.code === selected) ?? accounts[0];

  const statement: ReferrerStatement = useMemo(() => {
    const s = statements[account?.code ?? ""] ?? {
      visits: 0, patients: 0, billed: 0, collected: 0, outstanding: 0, paidCommission: 0,
    };
    const commission = Math.round((s.collected * (account?.commissionPct ?? 0)) / 100);
    return {
      referrerCode: account?.code ?? "",
      period: `1 Nov 2026 – ${formatDate(todayIso)}`,
      visits: s.visits,
      patients: s.patients,
      billed: s.billed,
      collected: s.collected,
      outstanding: s.outstanding,
      commission,
      paidCommission: s.paidCommission,
    };
  }, [account, statements]);

  const commissionDue = statement.commission - statement.paidCommission;

  const creditUsed = statement.outstanding;
  const creditPct = account?.creditLimit ? Math.min(100, Math.round((creditUsed / account.creditLimit) * 100)) : 0;

  const exportStatement = (kind: "csv" | "excel") => {
    // Exports expect an array of flat records; one row per metric keeps the sheet readable.
    const rows: Record<string, string | number>[] = [
      { Section: "Account", Metric: "Referrer", Value: account?.name ?? "" },
      { Section: "Account", Metric: "Code", Value: account?.code ?? "" },
      { Section: "Account", Metric: "Type", Value: account?.type ?? "" },
      { Section: "Account", Metric: "Commission %", Value: account?.commissionPct ?? 0 },
      { Section: "Period", Metric: "Statement period", Value: statement.period },
      { Section: "Volume", Metric: "Visits", Value: statement.visits },
      { Section: "Volume", Metric: "Patients", Value: statement.patients },
      { Section: "Revenue", Metric: "Billed", Value: statement.billed },
      { Section: "Revenue", Metric: "Collected", Value: statement.collected },
      { Section: "Revenue", Metric: "Outstanding", Value: statement.outstanding },
      { Section: "Commission", Metric: "Earned", Value: statement.commission },
      { Section: "Commission", Metric: "Paid", Value: statement.paidCommission },
      { Section: "Commission", Metric: "Due", Value: commissionDue },
    ];
    const name = `statement-${account?.code}`;
    if (kind === "csv") exportCsv(name, rows);
    else exportExcel(name, rows);
    notify(`Commission statement exported (${kind.toUpperCase()}).`);
  };

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Business partners</span>
            <h2>Referrer accounts</h2>
            <p>Doctors, hospitals, corporates and franchises that send you work.</p>
          </div>
          <select className="control" style={{ maxWidth: 170 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}>
            <option>All</option><option>Doctor</option><option>Hospital</option><option>Corporate</option><option>Franchise</option>
          </select>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Account</th><th>Type</th><th>Speciality</th><th>Commission</th><th>Credit limit</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.id} style={a.code === selected ? { background: "var(--paper)" } : undefined}>
                  <td><strong className="cell-main">{a.name}</strong><span className="table-secondary">{a.code}</span></td>
                  <td>{a.type}</td>
                  <td>{a.speciality ?? "—"}</td>
                  <td><strong>{a.commissionPct}%</strong></td>
                  <td>{a.creditLimit ? formatCurrency(a.creditLimit) : <span className="table-secondary">Not set</span>}</td>
                  <td><StatusBadge status={a.isActive ? "Active" : "Inactive"} /></td>
                  <td>
                    <button className="table-action" type="button" onClick={() => setSelected(a.code)}>
                      Statement <Icon name="chevronRight" size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {account && (
        <section className="results-panel">
          <div className="results-heading">
            <div>
              <span className="overline">Commission statement</span>
              <h2>{account.name}</h2>
              <p>{statement.period} · commission {account.commissionPct}% of collected</p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="button button-outline" type="button" onClick={() => exportStatement("csv")}><Icon name="download" size={16} /> CSV</button>
              <button className="button button-primary" type="button" onClick={() => exportStatement("excel")}><Icon name="download" size={16} /> Excel</button>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, padding: 16 }}>
            {[
              { label: "Visits", value: String(statement.visits) },
              { label: "Patients", value: String(statement.patients) },
              { label: "Billed", value: formatCurrency(statement.billed) },
              { label: "Collected", value: formatCurrency(statement.collected) },
              { label: "Outstanding", value: formatCurrency(statement.outstanding) },
              { label: "Commission due", value: formatCurrency(commissionDue) },
            ].map((k) => (
              <div key={k.label} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)" }}>
                <span style={{ display: "block", color: "var(--muted)", fontSize: 11, fontWeight: 600 }}>{k.label}</span>
                <strong style={{ display: "block", fontSize: 18, marginTop: 4 }}>{k.value}</strong>
              </div>
            ))}
          </div>

          {account.creditLimit > 0 && (
            <div style={{ padding: "0 16px 18px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>
                <span>Credit used</span>
                <span>{formatCurrency(creditUsed)} of {formatCurrency(account.creditLimit)} · {creditPct}%</span>
              </div>
              <div style={{ height: 8, borderRadius: 6, background: "#efe7de", overflow: "hidden" }}>
                <div style={{ width: `${creditPct}%`, height: "100%", background: creditPct > 80 ? "#a44640" : creditPct > 60 ? "#c08a2e" : "#26735f" }} />
              </div>
              <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>
                <Icon name="info" size={11} /> New orders are blocked once the credit limit is exhausted.
              </div>
            </div>
          )}

          <div className="table-footnote">
            <Icon name="info" size={12} /> Commission is calculated on <strong>collected</strong> revenue, not billed — so unpaid invoices don't generate payouts.
          </div>
        </section>
      )}
    </div>
  );
}

// ── 2. Home Sample Collection ──
export function HomeCollectionTool({
  jobs,
  onCreate,
  onAssign,
  onStatus,
  notify,
}: {
  jobs: HomeCollectionJob[];
  onCreate: (j: HomeCollectionJob) => void;
  onAssign: (id: string, phleb: string) => void;
  onStatus: (id: string, status: HomeCollectionJob["status"]) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [form, setForm] = useState({ patient: "", phone: "", area: "Banjara Hills", pincode: "500034", slot: "07:00 – 08:00", paymentMode: "Prepaid" as HomeCollectionJob["paymentMode"], notes: "" });
  const [tests, setTests] = useState<string[]>(["Complete blood count"]);
  const [statusFilter, setStatusFilter] = useState<"All" | HomeCollectionJob["status"]>("All");

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const toggleTest = (name: string) => setTests((cur) => (cur.includes(name) ? cur.filter((t) => t !== name) : [...cur, name]));

  const amount = tests.reduce((s, name) => s + (testCatalog.find((t) => t.name === name)?.price ?? 0), 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.patient.trim() || !form.phone.trim()) {
      notify("Patient name and phone are required.", "error");
      return;
    }
    if (!tests.length) {
      notify("Select at least one test.", "error");
      return;
    }
    onCreate({
      id: `h${Date.now()}`,
      bookingNo: `HC-${2205 + jobs.length}`,
      patient: form.patient.trim(),
      phone: form.phone,
      area: form.area,
      pincode: form.pincode,
      tests: [...tests],
      slot: form.slot,
      date: todayIso,
      status: "Requested",
      amount,
      paymentMode: form.paymentMode,
      notes: form.notes || undefined,
    });
    notify(`Home collection booked for ${form.patient} · ${form.slot} · ${formatCurrency(amount)}.`);
    setForm({ ...form, patient: "", phone: "", notes: "" });
    setTests(["Complete blood count"]);
  };

  const visible = jobs.filter((j) => statusFilter === "All" || j.status === statusFilter);

  // Area clustering — how a phlebotomist plans a route
  const byArea = useMemo(() => {
    const map = new Map<string, HomeCollectionJob[]>();
    jobs.filter((j) => j.status !== "Cancelled" && j.status !== "Collected").forEach((j) => {
      map.set(j.area, [...(map.get(j.area) ?? []), j]);
    });
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [jobs]);

  const counts = {
    requested: jobs.filter((j) => j.status === "Requested").length,
    active: jobs.filter((j) => j.status === "Assigned" || j.status === "En Route").length,
    collected: jobs.filter((j) => j.status === "Collected").length,
    revenue: jobs.filter((j) => j.status !== "Cancelled").reduce((s, j) => s + j.amount, 0),
  };

  const nextStatus = (s: HomeCollectionJob["status"]): HomeCollectionJob["status"] | null =>
    s === "Requested" ? "Assigned" : s === "Assigned" ? "En Route" : s === "En Route" ? "Collected" : null;

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Phlebotomy at home</span>
            <h2>Today's route</h2>
            <p>{counts.requested} to assign · {counts.active} in progress · {counts.collected} collected · {formatCurrency(counts.revenue)} booked</p>
          </div>
          <span className="quiet-label">{formatDate(todayIso)}</span>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", padding: "0 16px 16px" }}>
          {byArea.length ? byArea.map(([area, list]) => (
            <div key={area} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", background: "var(--paper)", minWidth: 150 }}>
              <strong style={{ fontSize: 12 }}>{area}</strong>
              <div style={{ color: "var(--muted)", fontSize: 11 }}>{list.length} stop{list.length > 1 ? "s" : ""} · {list[0].pincode}</div>
            </div>
          )) : <span style={{ color: "var(--muted)", fontSize: 12 }}>No pending stops.</span>}
        </div>
      </section>

      <form className="filter-panel" onSubmit={submit}>
        <div className="panel-label-row">
          <div><span className="overline">New booking</span><p>Slot-based booking; assign a phlebotomist and the job enters the route.</p></div>
          <span className="quiet-label">Total {formatCurrency(amount)}</span>
        </div>
        <div className="filter-grid">
          <Field label="Patient name *"><input className="control" value={form.patient} onChange={(e) => set("patient", e.target.value)} placeholder="e.g. Sana Iqbal" /></Field>
          <Field label="Phone *"><input className="control" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="98490 12345" /></Field>
          <Field label="Area"><input className="control" value={form.area} onChange={(e) => set("area", e.target.value)} /></Field>
          <Field label="Pincode"><input className="control" value={form.pincode} onChange={(e) => set("pincode", e.target.value)} /></Field>
          <Field label="Slot">
            <select className="control" value={form.slot} onChange={(e) => set("slot", e.target.value)}>
              <option>07:00 – 08:00</option><option>08:00 – 09:00</option><option>09:00 – 10:00</option><option>10:00 – 11:00</option><option>17:00 – 18:00</option>
            </select>
          </Field>
          <Field label="Payment">
            <select className="control" value={form.paymentMode} onChange={(e) => set("paymentMode", e.target.value)}>
              <option>Prepaid</option><option>Cash on collection</option>
            </select>
          </Field>
          <Field label="Notes"><input className="control" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Fasting, ring bell twice…" /></Field>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {testCatalog.map((t) => (
            <button key={t.code} type="button" onClick={() => toggleTest(t.name)} className={tests.includes(t.name) ? "button button-primary" : "button button-outline"} style={{ fontSize: 12, padding: "6px 12px" }}>
              {t.name} · {formatCurrency(t.price)}
            </button>
          ))}
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="home" size={14} /> Home collection fee can be added as a line item at billing.</span>
          <button className="button button-primary" type="submit"><Icon name="plus" size={16} /> Book collection</button>
        </div>
      </form>

      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Bookings</h2><p>{visible.length} jobs</p></div>
          <select className="control" style={{ maxWidth: 170 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
            <option>All</option><option>Requested</option><option>Assigned</option><option>En Route</option><option>Collected</option><option>Cancelled</option>
          </select>
        </div>
        {visible.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Booking</th><th>Area / Slot</th><th>Tests</th><th>Amount</th><th>Phlebotomist</th><th>Status</th><th>Move</th></tr></thead>
              <tbody>
                {visible.map((j) => {
                  const next = nextStatus(j.status);
                  return (
                    <tr key={j.id}>
                      <td><strong className="cell-main">{j.patient}</strong><span className="table-secondary">{j.bookingNo} · {j.phone}</span></td>
                      <td>{j.area}<span className="table-secondary">{j.slot} · {j.pincode}</span></td>
                      <td><span className="cell-main">{j.tests.join(", ")}</span><span className="table-secondary">{j.paymentMode}</span></td>
                      <td><strong>{formatCurrency(j.amount)}</strong></td>
                      <td>
                        <select className="control" style={{ fontSize: 11, padding: "3px 6px" }} value={j.phlebotomist ?? ""} onChange={(e) => { onAssign(j.id, e.target.value); notify(`${e.target.value} assigned to ${j.bookingNo}.`); }}>
                          <option value="">Unassigned</option>
                          {mockPhlebotomists.map((p) => <option key={p}>{p}</option>)}
                        </select>
                      </td>
                      <td><StatusBadge status={j.status} /></td>
                      <td>
                        {next ? (
                          <button className="table-action" type="button" onClick={() => { onStatus(j.id, next); notify(`${j.bookingNo} → ${next}.`); }}>
                            {next} <Icon name="chevronRight" size={14} />
                          </button>
                        ) : <span className="table-secondary">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No bookings" detail="Create a home collection booking above." />}
      </section>
    </div>
  );
}
