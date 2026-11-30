import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Icon, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { mockDepartmentLoad, mockReferrers, mockRevenueByCentre, mockTatTrend } from "@/lib/mockData";
import { api, type MisReadSource } from "@/lib/api";
import type { QcControlRecord, ReagentRecord, ToastState } from "@/lib/types";

const BRAND = "#8a5a34";
const OK = "#26735f";
const WARN = "#c08a2e";
const BAD = "#a44640";

// ── 1. MIS / TAT Analytics ──
export function MisDashboardTool() {
  const [days, setDays] = useState(14);
  const trend = useMemo(() => mockTatTrend.slice(-days), [days]);

  /**
   * Reporting reads are offloaded to a replica when one is configured. The badge
   * is shown because replica lag is a real operational fact — an operator
   * comparing MIS with the live worklist should know which database answered.
   */
  const [readSource, setReadSource] = useState<MisReadSource | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .misReadSource()
      .then((res) => alive && setReadSource(res))
      .catch(() => alive && setReadSource(null));
    return () => {
      alive = false;
    };
  }, []);

  const avgCompliance = Math.round(trend.reduce((s, t) => s + t.compliance, 0) / (trend.length || 1));
  const totalVisits = trend.reduce((s, t) => s + t.total, 0);
  const totalBreached = trend.reduce((s, t) => s + t.breached, 0);
  const revenue = mockRevenueByCentre.reduce((s, c) => s + c.collected, 0);

  const kpis = [
    { label: "TAT compliance", value: `${avgCompliance}%`, tone: avgCompliance >= 90 ? OK : WARN, sub: `${totalBreached} breached of ${totalVisits}` },
    { label: "Visits", value: String(totalVisits), tone: BRAND, sub: `last ${days} days` },
    { label: "Collected", value: formatCurrency(revenue), tone: OK, sub: `${mockRevenueByCentre.length} centres` },
    { label: "Pending validation", value: String(mockDepartmentLoad.reduce((s, d) => s + d.pending, 0)), tone: WARN, sub: "across all departments" },
  ];

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Management information</span>
            <h2>Turn-around time & throughput</h2>
            <p>TAT compliance is the single number NABL auditors ask for first.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {readSource && (
              <span
                className="quiet-label"
                data-testid="mis-read-source"
                title={readSource.note}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 999,
                    background: readSource.source === "replica" ? OK : WARN,
                  }}
                />
                Reads: {readSource.source === "replica" ? "read replica" : "primary"}
              </span>
            )}
            <select className="control" style={{ maxWidth: 160 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
            </select>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, padding: 16 }}>
          {kpis.map((k) => (
            <div key={k.label} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)" }}>
              <span style={{ display: "block", color: "var(--muted)", fontSize: 11, fontWeight: 600 }}>{k.label}</span>
              <strong style={{ display: "block", fontSize: 22, marginTop: 4, color: k.tone }}>{k.value}</strong>
              <span style={{ color: "var(--muted)", fontSize: 11 }}>{k.sub}</span>
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 12 }}>
        <section className="results-panel">
          <div className="results-heading"><div><h2>TAT compliance trend</h2><p>Percentage of orders inside their due time</p></div></div>
          <div style={{ padding: "8px 12px 16px" }}>
            <ResponsiveContainer width="100%" height={230}>
              <LineChart data={trend} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7df" />
                <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} fontSize={10} stroke="#9aa5b1" />
                <YAxis domain={[60, 100]} fontSize={10} stroke="#9aa5b1" unit="%" />
                <Tooltip
                  formatter={(v: number | string) => [`${v}%`, "Compliance"]}
                  labelFormatter={(d: string) => formatDate(d)}
                  contentStyle={{ fontSize: 11, borderRadius: 8 }}
                />
                <ReferenceLine y={90} stroke={WARN} strokeDasharray="4 4" label={{ value: "NABL 90%", fontSize: 9, fill: WARN }} />
                <Line type="monotone" dataKey="compliance" stroke={OK} strokeWidth={2} dot={{ r: 2.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="results-panel">
          <div className="results-heading"><div><h2>Department load</h2><p>Pending vs completed results</p></div></div>
          <div style={{ padding: "8px 12px 16px" }}>
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={mockDepartmentLoad} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7df" />
                <XAxis dataKey="department" fontSize={9} stroke="#9aa5b1" interval={0} angle={-12} textAnchor="end" height={44} />
                <YAxis fontSize={10} stroke="#9aa5b1" />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="done" name="Completed" fill={OK} radius={[3, 3, 0, 0]} />
                <Bar dataKey="pending" name="Pending" fill={WARN} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 12 }}>
        <section className="results-panel">
          <div className="results-heading"><div><h2>Revenue by centre</h2><p>Active receipts this period</p></div></div>
          <div style={{ padding: "8px 12px 16px" }}>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={mockRevenueByCentre} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7df" horizontal={false} />
                <XAxis type="number" fontSize={10} stroke="#9aa5b1" tickFormatter={(v: number) => `${Math.round(v / 1000)}k`} />
                <YAxis type="category" dataKey="centre" fontSize={10} width={96} stroke="#9aa5b1" />
                <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                <Bar dataKey="collected" name="Collected" radius={[0, 3, 3, 0]}>
                  {mockRevenueByCentre.map((_, i) => (
                    <Cell key={i} fill={i === 0 ? BRAND : "#c9a883"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="results-panel">
          <div className="results-heading"><div><h2>Top referrers</h2><p>Doctors driving volume and revenue</p></div></div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Doctor</th><th>Visits</th><th>Patients</th><th>Revenue</th><th>Avg / visit</th></tr></thead>
              <tbody>
                {mockReferrers.map((r) => (
                  <tr key={r.doctor}>
                    <td><strong className="cell-main">{r.doctor}</strong></td>
                    <td>{r.visits}</td>
                    <td>{r.patients}</td>
                    <td><strong>{formatCurrency(r.revenue)}</strong></td>
                    <td>{formatCurrency(r.avgPerVisit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-footnote">
            <Icon name="info" size={12} /> Commission is calculated from `Referrer.commissionPct` in the backend.
          </div>
        </section>
      </div>
    </div>
  );
}

// ── 2. Quality Control (Levey-Jennings + Westgard) ──
const verdictLabel = (v: string) =>
  v === "accept" ? "QC accepted" : v === "warning" ? "QC warning" : "QC rejected";

const MONO = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" } as const;

/** Same rules as the backend, so the chart and the API always agree. */
function evaluate(points: number[], mean: number, sd: number) {
  const z = points.map((v) => (v - mean) / sd);
  const side = z.map((n) => (n > 0 ? 1 : n < 0 ? -1 : 0));
  const violations: Array<{ rule: string; severity: "warning" | "reject"; message: string; index: number }> = [];

  z.forEach((zi, i) => {
    const abs = Math.abs(zi);
    if (abs > 3) violations.push({ rule: "1-3s", severity: "reject", index: i, message: `1-3s · point ${i + 1} at ${abs.toFixed(2)}SD (limit 3SD)` });
    else if (abs > 2) violations.push({ rule: "1-2s", severity: "warning", index: i, message: `1-2s · point ${i + 1} at ${abs.toFixed(2)}SD (warning)` });

    if (i >= 1) {
      const p = i - 1;
      if (Math.abs(z[p]) > 2 && abs > 2 && side[p] === side[i]) {
        violations.push({ rule: "2-2s", severity: "reject", index: i, message: `2-2s · two consecutive points beyond ${side[i] > 0 ? "+" : "-"}2SD` });
      }
      if (Math.abs(z[p]) > 2 && abs > 2 && side[p] !== side[i]) {
        violations.push({ rule: "R-4s", severity: "reject", index: i, message: "R-4s · range between consecutive points exceeds 4SD" });
      }
    }
    if (i >= 3 && z.slice(i - 3, i + 1).every((w) => Math.abs(w) > 1 && Math.sign(w) === side[i])) {
      violations.push({ rule: "4-1s", severity: "reject", index: i, message: `4-1s · four consecutive beyond ${side[i] > 0 ? "+" : "-"}1SD` });
    }
    if (i >= 9 && z.slice(i - 9, i + 1).every((w) => Math.sign(w) === side[i] && side[i] !== 0)) {
      violations.push({ rule: "10x", severity: "reject", index: i, message: `10x · ten consecutive on the ${side[i] > 0 ? "positive" : "negative"} side` });
    }
  });

  // Only violations on the latest point can reject the run being released.
  const lastIndex = points.length - 1;
  const currentRun = violations.filter((v) => v.index === lastIndex);
  const verdict = currentRun.some((v) => v.severity === "reject") ? "reject" : currentRun.some((v) => v.severity === "warning") ? "warning" : "accept";
  return { z, violations, currentRun, verdict };
}

export function QualityControlTool({
  controls,
  series,
  reagents,
  onMeasure,
  notify,
}: {
  controls: QcControlRecord[];
  series: Record<string, number[]>;
  reagents: ReagentRecord[];
  onMeasure: (controlId: string, value: number, verdict: string) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [activeId, setActiveId] = useState(controls[0]?.id ?? "");
  const [value, setValue] = useState("");
  const control = controls.find((c) => c.id === activeId) ?? controls[0];
  const points = series[control?.id ?? ""] ?? [];
  const result = useMemo(() => evaluate(points, control?.mean ?? 0, control?.sd ?? 1), [points, control]);

  const mean = control?.mean ?? 0;
  const sd = control?.sd ?? 1;
  const lo = mean - 3.5 * sd;
  const hi = mean + 3.5 * sd;
  // Runs that broke a rule, so the operator can see exactly which points to investigate.
  const violatingRuns = new Set(result.violations.map((v) => v.index));

  const chartData = points.map((v, i) => ({
    run: i + 1,
    value: v,
    mean: control?.mean ?? 0,
    p1: (control?.mean ?? 0) + (control?.sd ?? 0),
    m1: (control?.mean ?? 0) - (control?.sd ?? 0),
    p2: (control?.mean ?? 0) + 2 * (control?.sd ?? 0),
    m2: (control?.mean ?? 0) - 2 * (control?.sd ?? 0),
    p3: (control?.mean ?? 0) + 3 * (control?.sd ?? 0),
    m3: (control?.mean ?? 0) - 3 * (control?.sd ?? 0),
  }));

  const ticks = [mean - 3 * sd, mean - 2 * sd, mean - sd, mean, mean + sd, mean + 2 * sd, mean + 3 * sd].map(
    (v) => Math.round(v * 100) / 100,
  );

  const outliers = chartData.filter((d) => violatingRuns.has(d.run - 1)).map((d) => ({ ...d }));

  const submit = () => {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      notify("Enter a numeric QC value.", "error");
      return;
    }
    const next = [...points, num];
    const ev = evaluate(next, control.mean, control.sd);
    onMeasure(control.id, num, ev.verdict);
    notify(
      ev.verdict === "reject"
        ? `QC rejected — ${ev.violations[ev.violations.length - 1]?.rule}. Do not release patient results.`
        : ev.verdict === "warning"
          ? `QC warning — 1-2s rule. Review before releasing.`
          : `QC accepted — z = ${((num - control.mean) / control.sd).toFixed(2)}.`,
      ev.verdict === "reject" ? "error" : ev.verdict === "warning" ? "info" : "success",
    );
    setValue("");
  };

  const lowStock = reagents.filter((r) => r.quantity <= r.reorderAt);
  const expiringSoon = reagents.filter((r) => {
    if (!r.expiresAt) return false;
    const d = new Date(r.expiresAt).getTime() - Date.now();
    return d > 0 && d < 30 * 86400000;
  });

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Internal quality control</span>
            <p>Every QC run is evaluated against Westgard multi-rules. A reject blocks result release.</p>
          </div>
          <StatusBadge status={verdictLabel(result.verdict)} />
        </div>
        <div className="filter-grid">
          <label className="field">
            <span>Control</span>
            <select className="control" value={activeId} onChange={(e) => setActiveId(e.target.value)}>
              {controls.map((c) => (
                <option key={c.id} value={c.id}>{c.code} · {c.testName} · {c.level}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>New measurement ({control?.unit})</span>
            <input className="control" type="number" step="0.01" placeholder={`target ${control?.mean}`} value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> Mean {control?.mean} {control?.unit} · SD {control?.sd} · CV {(((control?.sd ?? 0) / (control?.mean || 1)) * 100).toFixed(2)}%
          </span>
          <button className="button button-primary" type="button" onClick={submit}>
            <Icon name="plus" size={16} /> Record QC run
          </button>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Levey-Jennings chart</h2>
            <p>{control?.testName} · lot {control?.lotNumber} · {control?.machine} · last {points.length} runs</p>
          </div>
          <span className="quiet-label" style={{ color: result.verdict === "reject" ? BAD : result.verdict === "warning" ? WARN : OK, fontWeight: 700 }}>
            {result.verdict.toUpperCase()}
          </span>
        </div>
        <div style={{ padding: "8px 12px 16px" }}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={chartData} margin={{ top: 12, right: 70, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee7df" />
              <XAxis dataKey="run" fontSize={10} stroke="#9aa5b1" />
              {/*
                A Levey-Jennings chart keeps a fixed ±3SD window so every control is
                read on the same scale. Auto-zoom would hide the ±3SD lines, which are
                exactly the ones the operator needs to see.
              */}
              <YAxis
                domain={[lo, hi]}
                // Ticks sit exactly on mean ± 1/2/3 SD, so reading a point against
                // the bands takes no arithmetic — that is the whole point of LJ.
                ticks={ticks}
                fontSize={10}
                stroke="#9aa5b1"
                tickFormatter={(v: number) => v.toFixed(1)}
                width={52}
              />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8 }}
                formatter={(v: number, name: string) => [`${v}`, name === "value" ? control?.unit ?? "" : name]}
                labelFormatter={(l: number) => `Run ${l}`}
              />
              <ReferenceLine y={mean} stroke={BRAND} strokeWidth={1.6} />
              <ReferenceLine y={mean + sd} stroke="#b8a893" strokeDasharray="2 3" />
              <ReferenceLine y={mean - sd} stroke="#b8a893" strokeDasharray="2 3" />
              <ReferenceLine y={mean + 2 * sd} stroke={WARN} strokeDasharray="5 3" />
              <ReferenceLine y={mean - 2 * sd} stroke={WARN} strokeDasharray="5 3" />
              <ReferenceLine y={mean + 3 * sd} stroke={BAD} strokeDasharray="6 4" />
              <ReferenceLine y={mean - 3 * sd} stroke={BAD} strokeDasharray="6 4" />
              <Line type="linear" dataKey="value" stroke={BRAND} strokeWidth={2} dot={{ r: 2.5, fill: BRAND }} activeDot={{ r: 4 }} isAnimationActive={false} />
              {outliers.length > 0 && (
                <Scatter data={outliers} dataKey="value" fill={BAD} shape="circle" isAnimationActive={false} />
              )}
            </LineChart>
          </ResponsiveContainer>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>
            <span><span style={{ display: "inline-block", width: 14, borderTop: `2px solid ${BRAND}`, verticalAlign: "middle", marginRight: 5 }} />Mean {mean}</span>
            <span><span style={{ display: "inline-block", width: 14, borderTop: `2px dashed ${WARN}`, verticalAlign: "middle", marginRight: 5 }} />±2SD</span>
            <span><span style={{ display: "inline-block", width: 14, borderTop: `2px dashed ${BAD}`, verticalAlign: "middle", marginRight: 5 }} />±3SD (reject)</span>
            <span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: BAD, marginRight: 5 }} />Outlier run</span>
          </div>
        </div>
      </section>

      {result.violations.length > 0 && (
        <section className="results-panel">
          <div className="results-heading">
            <div><h2>Westgard violations</h2><p>{result.violations.length} rule hits in this window</p></div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Rule</th><th>Severity</th><th>Run</th><th>Detail</th></tr></thead>
              <tbody>
                {result.violations.slice().reverse().map((v, i) => (
                  <tr key={i}>
                    <td><strong className="cell-main" style={MONO}>{v.rule}</strong></td>
                    <td><StatusBadge status={v.severity === "reject" ? "Rejected" : "Warning"} /></td>
                    <td>{v.index + 1}</td>
                    <td>{v.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-footnote">
            <Icon name="info" size={12} /> 1-2s is a warning. 1-3s, 2-2s, R-4s, 4-1s and 10x all require rejection of the run.
          </div>
        </section>
      )}

      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Reagent & consumable stock</h2><p>{reagents.length} lots · {lowStock.length} below reorder level · {expiringSoon.length} expiring in 30 days</p></div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Item</th><th>Lot</th><th>Category</th><th>Stock</th><th>Expiry</th><th>Status</th></tr></thead>
            <tbody>
              {reagents.map((r) => {
                const low = r.quantity <= r.reorderAt;
                const exp = r.expiresAt ? new Date(r.expiresAt) : null;
                const daysLeft = exp ? Math.ceil((exp.getTime() - Date.now()) / 86400000) : null;
                const expired = daysLeft !== null && daysLeft < 0;
                const soon = daysLeft !== null && daysLeft >= 0 && daysLeft < 30;
                return (
                  <tr key={r.code}>
                    <td><strong className="cell-main">{r.name}</strong><span className="table-secondary">{r.supplier}</span></td>
                    <td><span className="code-value">{r.lotNumber}</span></td>
                    <td>{r.category}</td>
                    <td><strong style={{ color: low ? BAD : undefined }}>{r.quantity}</strong> <span className="table-secondary">/ reorder {r.reorderAt} {r.unit}</span></td>
                    <td>{r.expiresAt ? formatDate(r.expiresAt) : "—"}</td>
                    <td>
                      {expired ? <StatusBadge status="Expired" /> : low ? <StatusBadge status="Low stock" /> : soon ? <StatusBadge status="Expiring" /> : <StatusBadge status="In stock" />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
