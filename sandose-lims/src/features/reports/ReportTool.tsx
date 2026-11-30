import { useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, EmptyState } from "@/components/ui";
import { formatCurrency, formatDate, todayIso } from "@/lib/format";
import { centres, departments, employees } from "@/lib/mockData";
import { pageCatalog } from "@/lib/catalog";
import type { PageId, ReportCriteria } from "@/lib/types";
import { exportCsv, exportExcel } from "@/lib/export";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

export function ReportTool({ pageId }: { pageId: PageId }) {
  const [criteria, setCriteria] = useState<ReportCriteria>({
    centre: "All centres",
    department: "All departments",
    fromDate: todayIso,
    toDate: todayIso,
    fromTime: "00:00",
    toTime: "23:59",
    employee: "All employees",
    doctor: "All doctors",
    documentType: "PDF",
    reportType: "Summary",
    rateType: "All rate types",
    paymentMode: "All modes",
  });
  const [generated, setGenerated] = useState(false);
  const isCollection = pageId.startsWith("collection");
  const isDiscount = pageId === "discountReport" || pageId === "discountReportType";
  const isOutstanding = pageId === "outstandingReport";
  const isUserWise = pageId === "collectionUserWise";

  const change = (key: keyof ReportCriteria, value: string) => setCriteria((current) => ({ ...current, [key]: value }));
  const rows: Record<string, string | number>[] = isOutstanding
    ? [
        { "Client / patient": "Veda Diagnostics", Centre: "Banjara Hills", "Open bills": 18, "Last payment": formatDate(todayIso), Outstanding: 78500 },
        { "Client / patient": "Arjun Nair", Centre: "Jubilee Hills", "Open bills": 2, "Last payment": formatDate(todayIso), Outstanding: 12400 },
        { "Client / patient": "Lotus Wellness Group", Centre: "Madhapur", "Open bills": 11, "Last payment": "19 Nov 2026", Outstanding: 63800 },
      ]
    : isDiscount
      ? [
          { "Discount type": pageId === "discountReportType" ? "Corporate agreement" : "All approved", Requests: 42, "Approved amount": 68400, "Average discount": "8.4%", Centre: "All centres" },
          { "Discount type": pageId === "discountReportType" ? "Patient loyalty" : "All pending", Requests: 19, "Approved amount": 24850, "Average discount": "5.1%", Centre: "All centres" },
          { "Discount type": pageId === "discountReportType" ? "Service recovery" : "Needs review", Requests: 7, "Approved amount": 9300, "Average discount": "3.2%", Centre: "All centres" },
        ]
      : [
          { Group: isUserWise ? "L. Anitha" : "Haematology", Bills: 142, Cash: 28400, UPI: 43180, Card: 14520, Total: 86100 },
          { Group: isUserWise ? "M. Farooq" : "Biochemistry", Bills: 118, Cash: 19800, UPI: 37800, Card: 22100, Total: 79700 },
          { Group: isUserWise ? "S. Rao" : "Clinical Pathology", Bills: 87, Cash: 12600, UPI: 20500, Card: 15800, Total: 48900 },
          { Group: isUserWise ? "K. Nair" : "Immunology", Bills: 53, Cash: 9200, UPI: 14900, Card: 10100, Total: 34200 },
        ];
  const rowTotal = rows.reduce((total, row) => total + Number(row.Total ?? row.Outstanding ?? row["Approved amount"] ?? 0), 0);
  const rowCount = rows.reduce((total, row) => total + Number(row.Bills ?? row.Requests ?? row["Open bills"] ?? 0), 0);

  const generate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (criteria.fromDate && criteria.toDate && criteria.fromDate > criteria.toDate) return;
    setGenerated(true);
  };

  const download = () => {
    const csvRows = rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value)])));
    if (criteria.documentType === "Excel") {
      exportExcel(`${pageId}-${todayIso}.xls`, csvRows);
    } else {
      exportCsv(`${pageId}-${todayIso}.csv`, csvRows);
    }
  };

  const chartData = rows.map((row) => ({
    name: String(row.Group ?? row["Discount type"] ?? row["Client / patient"] ?? "Other"),
    value: Number(row.Total ?? row.Outstanding ?? row["Approved amount"] ?? 0),
  }));

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={generate}>
        <div className="panel-label-row"><div><span className="overline">Report parameters</span><p>Set the period and organizational scope before generating the report.</p></div><span className="quiet-label">Times use your local timezone</span></div>
        <div className="filter-grid report-filters">
          <Field label="Centre"><select className="control" value={criteria.centre} onChange={(event) => change("centre", event.target.value)}><option>All centres</option>{centres.slice(1).map((centre) => <option key={centre}>{centre}</option>)}</select></Field>
          {isCollection && <Field label="Department"><select className="control" value={criteria.department} onChange={(event) => change("department", event.target.value)}>{departments.map((department) => <option key={department}>{department}</option>)}</select></Field>}
          <Field label="From date"><input className="control" type="date" value={criteria.fromDate} onChange={(event) => change("fromDate", event.target.value)} /></Field>
          <Field label="From time"><input className="control" type="time" value={criteria.fromTime} onChange={(event) => change("fromTime", event.target.value)} /></Field>
          <Field label="To date"><input className="control" type="date" value={criteria.toDate} onChange={(event) => change("toDate", event.target.value)} /></Field>
          <Field label="To time"><input className="control" type="time" value={criteria.toTime} onChange={(event) => change("toTime", event.target.value)} /></Field>
          {isCollection && !isUserWise && <Field label="Doctor"><select className="control" value={criteria.doctor} onChange={(event) => change("doctor", event.target.value)}><option>All doctors</option><option>Dr. K. Nair</option><option>Dr. S. Rao</option></select></Field>}
          {isCollection && <Field label="Employee"><select className="control" value={criteria.employee} onChange={(event) => change("employee", event.target.value)}>{employees.map((employee) => <option key={employee}>{employee}</option>)}</select></Field>}
          {!isCollection && <Field label={isOutstanding ? "Balance status" : "Discount status"}><select className="control" value={criteria.reportType} onChange={(event) => change("reportType", event.target.value)}><option>Summary</option><option>Detailed</option><option>Pending review</option><option>Completed</option></select></Field>}
          {isCollection && <Field label="Document type"><select className="control" value={criteria.documentType} onChange={(event) => change("documentType", event.target.value)}><option>PDF</option><option>Excel</option><option>CSV</option></select></Field>}
        </div>
        {criteria.fromDate && criteria.toDate && criteria.fromDate > criteria.toDate && <p className="inline-validation" role="alert">The start date must be before the end date.</p>}
        <div className="filter-footer"><span className="helper-copy"><Icon name="lock" size={14} /> Report access follows your assigned centre permissions.</span><button className="button button-primary" type="submit"><Icon name="chart" size={16} /> Generate report</button></div>
      </form>

      {generated ? (
        <section className="results-panel report-results">
          <div className="results-heading"><div><span className="overline">Generated {formatDate(todayIso)}</span><h2>{pageCatalog[pageId].title}</h2><p>{formatDate(criteria.fromDate)} - {formatDate(criteria.toDate)} <span className="separator-dot">/</span> {criteria.centre}</p></div><button className="button button-outline" type="button" onClick={download}><Icon name="downloadSmall" size={16} /> Export {criteria.documentType}</button></div>
          <div className="report-summary-line">
            <div><span>{isOutstanding ? "Total outstanding" : isDiscount ? "Discount value" : "Total collections"}</span><strong>{formatCurrency(rowTotal)}</strong></div>
            <div><span>{isOutstanding ? "Open accounts" : isDiscount ? "Requests reviewed" : "Transactions"}</span><strong>{rowCount.toLocaleString("en-IN")}</strong></div>
            <div><span>Report period</span><strong>{formatDate(criteria.fromDate)} - {formatDate(criteria.toDate)}</strong></div>
          </div>
          {isCollection && <div className="report-visual" aria-label="Collection by payment mode">
            <div className="visual-title"><div><span className="overline">Collection mix</span><strong>Payments by mode</strong></div><span className="visual-caption">Selected period</span></div>
            <div className="bar-row"><span>UPI</span><div className="bar-track"><i style={{ width: "68%" }} /></div><strong>{formatCurrency(116380)}</strong></div>
            <div className="bar-row"><span>Cash</span><div className="bar-track"><i style={{ width: "38%" }} /></div><strong>{formatCurrency(70000)}</strong></div>
            <div className="bar-row"><span>Card</span><div className="bar-track"><i style={{ width: "26%" }} /></div><strong>{formatCurrency(62520)}</strong></div>
          </div>}
          <div className="report-visual" aria-label="Report chart">
            <div className="visual-title"><div><span className="overline">Breakdown</span><strong>{isOutstanding ? "Outstanding by account" : isDiscount ? "Discount by type" : "Collections by group"}</strong></div><span className="visual-caption">Selected period</span></div>
            <div style={{ width: "100%", height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} tickFormatter={(v: number) => `₹${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(v: unknown) => formatCurrency(Number(v))} />
                  <Bar dataKey="value" fill="#ba8d3d" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="table-scroll report-table-scroll"><table className="data-table">
            <thead><tr>{Object.keys(rows[0]).map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{Object.entries(row).map(([key, value]) => <td key={key}>{key === "Total" || key === "Outstanding" || key === "Approved amount" ? <strong>{formatCurrency(Number(value))}</strong> : value}</td>)}</tr>)}</tbody>
          </table></div>
          <div className="table-footnote">This report reflects the filters selected above. Generated reports are read-only.</div>
        </section>
      ) : (
        <EmptyState title="Your report will appear here" detail="Choose your filters above, then generate a report to review or export the results." />
      )}
    </div>
  );
}

