import { useState } from "react";
import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import type { MasterRecord, ManageablePage } from "@/lib/types";
import { pageCatalog } from "@/lib/catalog";

export function MasterManagementTool({
  pageId,
  records,
  onToggle,
  onAdd,
}: {
  pageId: ManageablePage;
  records: MasterRecord[];
  onToggle: (id: string) => void;
  onAdd: () => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All statuses");
  const visible = records.filter((record) => {
    const queryMatch = `${record.name} ${record.code} ${record.detail}`.toLowerCase().includes(query.toLowerCase());
    const statusMatch = status === "All statuses" || (status === "Active" ? record.active : !record.active);
    return queryMatch && statusMatch;
  });
  const meta = pageCatalog[pageId];

  return <div className="tool-stack">
    <section className="filter-panel">
      <div className="panel-label-row"><div><span className="overline">Master data</span><p>Maintain controlled options with a clear status and update history.</p></div><button className="button button-primary" type="button" onClick={onAdd}><Icon name="plus" size={16} /> Add new</button></div>
      <div className="filter-grid master-filters"><Field label={`Search ${meta.shortTitle.toLowerCase()}`}><input className="control" placeholder="Name, code or description" value={query} onChange={(event) => setQuery(event.target.value)} /></Field><Field label="Status"><select className="control" value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option><option>Active</option><option>Inactive</option></select></Field></div>
    </section>
    <section className="results-panel">
      <div className="results-heading"><div><h2>{meta.title}</h2><p>{visible.length} of {records.length} configured records</p></div><span className="quiet-label">Changes take effect immediately</span></div>
      {visible.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Code</th><th>Name</th><th>Details</th><th>Last updated</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{visible.map((record) => <tr key={record.id}><td><span className="code-value">{record.code}</span></td><td><strong className="cell-main">{record.name}</strong></td><td>{record.detail}</td><td>{record.updated}</td><td><StatusBadge status={record.active ? "Active" : "Inactive"} /></td><td><button className="table-action" type="button" onClick={() => onToggle(record.id)}>{record.active ? "Deactivate" : "Activate"}<Icon name="chevronRight" size={14} /></button></td></tr>)}</tbody>
      </table></div> : <EmptyState title="No matching records" detail="Change the filters or add a new master record." />}
    </section>
  </div>;
}

