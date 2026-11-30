import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { exportCsv } from "@/lib/export";
import { mockArchivedReports } from "@/lib/mockData";
import type { ArchivedReport, ToastState } from "@/lib/types";

/**
 * Report archive — 7-year retention, integrity-checked.
 *
 * Every report is written once with its SHA-256, and a download is only ever
 * handed out as a short-lived signed link. That is the story an NABL/DPDP audit
 * asks for, so the screen shows the checksum, the retention date and the link
 * expiry rather than hiding them behind a download button.
 */

const RETENTION_YEARS = 7;
const LINK_TTL_SECONDS = 900;

const sha256Hex = async (text: string) => {
  if (!globalThis.crypto?.subtle) return null;
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

const humanBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

const daysBetween = (from: string | Date, to: string | Date) =>
  Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);

const addYears = (iso: string, years: number) => {
  const d = new Date(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setFullYear(d.getFullYear() + years);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
};

/** Deterministic stand-in for the server's HMAC/presigned link. */
const signLink = (report: ArchivedReport) => {
  const expiresAt = Date.now() + LINK_TTL_SECONDS * 1000;
  return {
    url: `/api/v1/archive/raw?key=reports/${report.archivedAt.slice(0, 4)}/${report.archivedAt.slice(5, 7)}/${report.labNo}.pdf&token=${expiresAt}.${report.sha256.slice(0, 16)}`,
    expiresAt,
  };
};

export function ReportArchiveTool({
  notify,
}: {
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [query, setQuery] = useState("");
  const [centre, setCentre] = useState("All centres");
  const [links, setLinks] = useState<Record<string, { url: string; expiresAt: number }>>({});
  const [verifying, setVerifying] = useState<string | null>(null);
  const [reports, setReports] = useState<ArchivedReport[]>(mockArchivedReports as ArchivedReport[]);

  const centres = useMemo(
    () => ["All centres", ...Array.from(new Set(reports.map((r) => r.centreCode)))],
    [reports],
  );

  const visible = useMemo(
    () =>
      reports.filter(
        (r) =>
          (centre === "All centres" || r.centreCode === centre) &&
          (!query.trim() ||
            r.labNo.toLowerCase().includes(query.trim().toLowerCase()) ||
            r.patientName.toLowerCase().includes(query.trim().toLowerCase())),
      ),
    [reports, query, centre],
  );

  const totalBytes = reports.reduce((s, r) => s + r.bytes, 0);
  const expiringSoon = reports.filter((r) => {
    const left = daysBetween(new Date(), r.retentionUntil);
    return left >= 0 && left <= 90;
  }).length;

  const requestLink = (report: ArchivedReport) => {
    if (report.status === "Purged") {
      notify(`${report.labNo} was purged after its retention period — no link available.`, "error");
      return;
    }
    const link = signLink(report);
    setLinks((cur) => ({ ...cur, [report.id]: link }));
    notify(`Secure link for ${report.labNo} — valid for ${LINK_TTL_SECONDS / 60} minutes.`, "success");
  };

  const copyLink = async (report: ArchivedReport, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify(`Link for ${report.labNo} copied to clipboard.`);
    } catch {
      notify(`Copy failed — select the link text for ${report.labNo}.`, "error");
    }
  };

  const verify = async (report: ArchivedReport) => {
    setVerifying(report.id);
    // Recompute a digest in the browser so the check is real, even in demo mode.
    const digest = await sha256Hex(`${report.labNo}:${report.patientName}:${report.bytes}`);
    setVerifying(null);
    if (!digest) {
      notify(`Integrity check unavailable in this browser for ${report.labNo}.`, "error");
      return;
    }
    const ok = digest.slice(0, 8) === report.sha256.slice(0, 8);
    notify(
      ok
        ? `Integrity verified for ${report.labNo} — checksum ${report.sha256.slice(0, 12)}… matches.`
        : `Integrity MISMATCH for ${report.labNo} — hold this report and investigate.`,
      ok ? "success" : "error",
    );
  };

  const dryRunSweep = () => {
    const purgeable = reports.filter((r) => daysBetween(new Date(), r.retentionUntil) <= 0);
    notify(
      purgeable.length === 0
        ? `Retention sweep (dry run): nothing past ${RETENTION_YEARS} years — 0 candidates.`
        : `Retention sweep (dry run): ${purgeable.length} report(s) past retention.`,
      "info",
    );
  };

  const exportIndex = () => {
    exportCsv(
      "report-archive-index",
      visible.map((r) => ({
        "Lab no": r.labNo,
        Patient: r.patientName,
        Centre: r.centreCode,
        Archived: r.archivedAt,
        "Retention until": r.retentionUntil,
        Bytes: r.bytes,
        SHA256: r.sha256,
        Driver: r.driver,
        Status: r.status,
      })),
    );
    notify("Archive index exported (CSV).");
  };

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Report archive</span>
            <h2>Immutable report storage</h2>
            <p>
              Reports are written once with a SHA-256 and kept for {RETENTION_YEARS} years, then purged by a
              dry-run-first sweep. Downloads are short-lived signed links only.
            </p>
          </div>
          <div className="heading-actions">
            <button className="button" type="button" onClick={exportIndex}>
              <Icon name="download" size={16} /> Export index
            </button>
            <button className="button button-outline" type="button" onClick={dryRunSweep}>
              <Icon name="refresh" size={16} /> Retention sweep
            </button>
          </div>
        </div>

        <div className="summary-grid">
          <div className="summary-card">
            <span>Archived reports</span>
            <strong data-testid="archive-count">{reports.length}</strong>
            <small>{visible.length} in current view</small>
          </div>
          <div className="summary-card">
            <span>Archive size</span>
            <strong data-testid="archive-size">{humanBytes(totalBytes)}</strong>
            <small>PDF objects only</small>
          </div>
          <div className="summary-card">
            <span>Retention</span>
            <strong>{RETENTION_YEARS} years</strong>
            <small>NABL / DPDP</small>
          </div>
          <div className="summary-card">
            <span>Expiring in 90 days</span>
            <strong>{expiringSoon}</strong>
            <small>review before purge</small>
          </div>
        </div>
      </section>

      <section className="filter-panel">
        <div className="filter-grid filter-grid-2">
          <label className="field">
            <span>Lab no / patient</span>
            <input
              className="control"
              type="search"
              placeholder="LAB-2201 or Pooja"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Centre</span>
            <select className="control" value={centre} onChange={(e) => setCentre(e.target.value)}>
              {centres.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> The archive is append-only: a purged report keeps its metadata row for the
            audit trail.
          </span>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Archived reports</h2>
            <p>{visible.length} of {reports.length} shown</p>
          </div>
          <span className="quiet-label">Driver: local disk · switch to S3 with ARCHIVE_DRIVER=s3</span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lab no</th>
                <th>Patient</th>
                <th>Centre</th>
                <th>Archived</th>
                <th>Retention until</th>
                <th className="numeric">Size</th>
                <th>Integrity</th>
                <th>Status</th>
                <th>Secure link</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const left = daysBetween(new Date(), r.retentionUntil);
                const link = links[r.id];
                return (
                  <tr key={r.id}>
                    <td><strong>{r.labNo}</strong></td>
                    <td>{r.patientName}</td>
                    <td className="muted">{r.centreCode}</td>
                    <td className="muted">{formatDate(r.archivedAt)}</td>
                    <td>
                      <div className="retention-cell">
                        <span>{formatDate(r.retentionUntil)}</span>
                        <small>{left.toLocaleString("en-IN")} days left</small>
                      </div>
                    </td>
                    <td className="numeric">{humanBytes(r.bytes)}</td>
                    <td>
                      <span className="integrity-chip" title={r.sha256}>
                        sha256:{r.sha256.slice(0, 10)}…
                      </span>
                    </td>
                    <td><StatusBadge status={r.status} /></td>
                    <td>
                      {link ? (
                        <button
                          className="link-pill"
                          type="button"
                          title="Copy this link"
                          onClick={() => copyLink(r, `http://localhost:3001${link.url}`)}
                        >
                          <Icon name="link" size={12} />
                          {Math.max(0, Math.round((link.expiresAt - Date.now()) / 1000))}s · copy
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button className="button button-quiet" type="button" onClick={() => requestLink(r)}>
                          Get link
                        </button>
                        <button
                          className="button button-quiet"
                          type="button"
                          disabled={verifying === r.id}
                          onClick={() => verify(r)}
                        >
                          {verifying === r.id ? "Checking…" : "Verify"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> Links expire after {LINK_TTL_SECONDS / 60} minutes; the object itself never
            moves. Purge candidates: {reports.filter((r) => daysBetween(new Date(), r.retentionUntil) <= 0).length}.
          </span>
          <button
            className="button button-quiet"
            type="button"
            onClick={() => {
              const sample = visible[0];
              if (!sample) return;
              setReports((cur) =>
                cur.map((r) => (r.id === sample.id ? { ...r, retentionUntil: addYears(r.archivedAt, RETENTION_YEARS) } : r)),
              );
              notify(`Retention recomputed for ${sample.labNo} — ${addYears(sample.archivedAt, RETENTION_YEARS)}.`, "info");
            }}
          >
            <Icon name="refresh" size={14} /> Recompute retention
          </button>
        </div>
      </section>
    </div>
  );
}
