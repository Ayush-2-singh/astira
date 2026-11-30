import { Icon } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { pageCatalog } from "@/lib/catalog";
import type { PageId } from "@/lib/types";

type Props = {
  onNavigate: (page: PageId) => void;
  pendingCount: number;
  labStats?: { orders: number; samples: number; pendingValidation: number; readyDispatch: number };
};

export function Dashboard({ onNavigate, pendingCount, labStats }: Props) {
  const kpis = [
    { label: "Pending approvals", value: String(pendingCount), sub: "Need your decision", icon: "approval", page: "discountApproval" as PageId, tone: "warning" },
    { label: "Collections today", value: formatCurrency(248900), sub: "Across 5 centres", icon: "chart", page: "collectionReport" as PageId, tone: "success" },
    { label: "Outstanding", value: formatCurrency(154700), sub: "31 open accounts", icon: "report", page: "outstandingReport" as PageId, tone: "info" },
    { label: "Active masters", value: "13", sub: "Payment, consent, membership", icon: "settings", page: "paymentMode" as PageId, tone: "neutral" },
  ];

  const quick: PageId[] = ["patientRegistration", "labOrder", "sampleCollection", "validation", "dispatch", "analyzerInbox", "qualityControl", "misDashboard"];

  return (
    <div className="tool-stack">
      <section className="results-panel" aria-label="Overview">
        <div className="results-heading">
          <div>
            <span className="overline">Good morning, Admin</span>
            <h2>Today at Lapetos Healthcare</h2>
            <p>Here's what needs your attention across centres.</p>
          </div>
          <span className="quiet-label">Centre 13817 · Live</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, padding: 16 }}>
          {kpis.map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => onNavigate(k.page)}
              style={{ textAlign: "left", border: "1px solid var(--line)", borderRadius: 10, padding: 16, background: "var(--paper)", cursor: "pointer" }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 12, fontWeight: 600 }}>
                <Icon name={k.icon} size={16} /> {k.label}
              </span>
              <strong style={{ display: "block", fontSize: 24, marginTop: 8 }}>{k.value}</strong>
              <span style={{ color: "var(--muted)", fontSize: 12 }}>{k.sub}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="results-panel" aria-label="Lab workflow">
        <div className="results-heading">
          <div>
            <span className="overline">Core lab workflow</span>
            <h2>Patient → Order → Sample → Result → Validate → Dispatch</h2>
            <p>Live counts from today's lab activity.</p>
          </div>
          <span className="quiet-label">Phase 2 · Live</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, padding: 16 }}>
          {[
            { label: "Lab orders", value: String(labStats?.orders ?? 0), page: "labOrder" as PageId, icon: "file" },
            { label: "Samples collected", value: String(labStats?.samples ?? 0), page: "sampleCollection" as PageId, icon: "scan" },
            { label: "Awaiting validation", value: String(labStats?.pendingValidation ?? 0), page: "validation" as PageId, icon: "check" },
            { label: "Ready to dispatch", value: String(labStats?.readyDispatch ?? 0), page: "dispatch" as PageId, icon: "download" },
          ].map((s) => (
            <button key={s.label} type="button" onClick={() => onNavigate(s.page)} style={{ textAlign: "left", border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)", cursor: "pointer" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--muted)", fontSize: 11, fontWeight: 600 }}><Icon name={s.icon} size={14} /> {s.label}</span>
              <strong style={{ display: "block", fontSize: 22, marginTop: 6 }}>{s.value}</strong>
              <span style={{ color: "var(--accent-dark)", fontSize: 11, fontWeight: 600 }}>Open →</span>
            </button>
          ))}
        </div>
      </section>

      <section className="results-panel" aria-label="Quick actions">
        <div className="results-heading">
          <div>
            <h2>Quick actions</h2>
            <p>Jump straight to the tools you use most.</p>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10, padding: 16 }}>
          {quick.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--line)", borderRadius: 8, padding: "12px 14px", background: "var(--paper)", cursor: "pointer", textAlign: "left" }}
            >
              <span className="search-result-icon"><Icon name={pageCatalog[id].icon} size={16} /></span>
              <span>
                <strong style={{ display: "block", fontSize: 13 }}>{pageCatalog[id].shortTitle}</strong>
                <span style={{ color: "var(--muted)", fontSize: 11 }}>{pageCatalog[id].description}</span>
              </span>
              <Icon name="chevronRight" size={14} />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
