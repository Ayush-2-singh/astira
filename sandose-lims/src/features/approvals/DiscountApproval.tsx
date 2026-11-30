import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { centres } from "@/lib/mockData";
import type { ApprovalRecord } from "@/lib/types";

export type ApprovalFilters = {
  fromDate: string;
  toDate: string;
  visit: string;
  patient: string;
  centre: string;
  status: string;
};

export function DiscountApprovalTool({
  records,
  filters,
  results,
  onChange,
  onSearch,
  onReset,
  onReview,
  onExport,
}: {
  records: ApprovalRecord[];
  filters: ApprovalFilters;
  results: ApprovalRecord[];
  onChange: (key: keyof ApprovalFilters, value: string) => void;
  onSearch: () => void;
  onReset: () => void;
  onReview: (id: number) => void;
  onExport: () => void;
}) {
  return (
    <div className="tool-stack">
      <form
        className="filter-panel"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <div className="panel-label-row">
          <div>
            <span className="overline">Search criteria</span>
            <p>Filter {records.length} approval records by visit, patient or centre.</p>
          </div>
          <button className="text-button" type="button" onClick={onReset}>
            <Icon name="refresh" size={15} /> Reset filters
          </button>
        </div>
        <div className="filter-grid approval-filters">
          <Field label="From date">
            <input className="control" type="date" value={filters.fromDate} onChange={(event) => onChange("fromDate", event.target.value)} />
          </Field>
          <Field label="To date">
            <input className="control" type="date" value={filters.toDate} onChange={(event) => onChange("toDate", event.target.value)} />
          </Field>
          <Field label="Visit number">
            <input className="control" placeholder="e.g. VIS-24188" value={filters.visit} onChange={(event) => onChange("visit", event.target.value)} />
          </Field>
          <Field label="Patient number">
            <input className="control" placeholder="Search patient ID" value={filters.patient} onChange={(event) => onChange("patient", event.target.value)} />
          </Field>
          <Field label="Centre">
            <select className="control" value={filters.centre} onChange={(event) => onChange("centre", event.target.value)}>
              <option value="All centres">All centres</option>
              {centres.slice(1).map((centre) => <option key={centre}>{centre}</option>)}
            </select>
          </Field>
          <Field label="Approval status">
            <select className="control" value={filters.status} onChange={(event) => onChange("status", event.target.value)}>
              <option>Pending</option>
              <option>Approved</option>
              <option>Declined</option>
              <option>All statuses</option>
            </select>
          </Field>
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="lock" size={14} /> Changes are recorded in the approval audit trail.</span>
          <button className="button button-primary" type="submit"><Icon name="search" size={16} /> Search requests</button>
        </div>
      </form>

      <section className="results-panel" aria-label="Discount approval results">
        <div className="results-heading">
          <div>
            <h2>Approval queue</h2>
            <p>{results.length} {results.length === 1 ? "request" : "requests"} match the current search</p>
          </div>
          <button className="button button-outline" type="button" onClick={onExport} disabled={!results.length}>
            <Icon name="downloadSmall" size={16} /> Export CSV
          </button>
        </div>
        {results.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Patient / lab number</th>
                  <th>Requested tests</th>
                  <th>Centre</th>
                  <th>Bill value</th>
                  <th>Discount</th>
                  <th>Requested by</th>
                  <th>Status</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {results.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <button className="table-primary-link" type="button" onClick={() => onReview(record.id)}>{record.patient}</button>
                      <span className="table-secondary">{record.labNo} <span className="separator-dot">/</span> {record.visitNo}</span>
                    </td>
                    <td><span className="cell-main">{record.test}</span><span className="table-secondary">Raised {record.requestedAt}</span></td>
                    <td>{record.centre}</td>
                    <td>{formatCurrency(record.billAmount)}</td>
                    <td><strong className="amount-emphasis">{formatCurrency(record.discountAmount)}</strong></td>
                    <td>{record.requestedBy}</td>
                    <td><StatusBadge status={record.status} /></td>
                    <td><button className="table-action" type="button" onClick={() => onReview(record.id)}>{record.status === "Pending" ? "Review" : "Details"}<Icon name="chevronRight" size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No requests found" detail="Try widening the date range or clearing one of the filters." />
        )}
        <div className="table-footnote"><span className="legend-dot pending-dot" /> Pending requests need a decision <span className="footnote-divider">|</span> Times shown in local time</div>
      </section>
    </div>
  );
}

