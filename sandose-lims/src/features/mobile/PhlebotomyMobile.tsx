import { useEffect, useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate, todayIso } from "@/lib/format";
import type { HomeCollectionJob, ToastState } from "@/lib/types";

/**
 * Mobile phlebotomy view.
 *
 * Designed for a phone in one hand, gloves on, patchy signal:
 *  - one stop per card, one tap to advance
 *  - offline queue persisted to localStorage, flushed when connectivity returns
 *  - no dependency on the desktop chrome (no nav rail, no search)
 */

const QUEUE_KEY = "sandose.offline.queue.v1";

type QueuedAction = { id: string; bookingNo: string; status: HomeCollectionJob["status"]; at: string };

function readQueue(): QueuedAction[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as QueuedAction[];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedAction[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    /* storage full or blocked — the UI still works for the current session */
  }
}

export function PhlebotomyMobileTool({
  jobs,
  onStatus,
  notify,
}: {
  jobs: HomeCollectionJob[];
  onStatus: (id: string, status: HomeCollectionJob["status"]) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [online, setOnline] = useState<boolean>(typeof navigator === "undefined" ? true : navigator.onLine);
  const [queue, setQueue] = useState<QueuedAction[]>(() => readQueue());
  const [assignedTo, setAssignedTo] = useState<string>("All");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Flush the offline queue as soon as we're back online.
  useEffect(() => {
    if (!online || queue.length === 0) return;
    queue.forEach((q) => onStatus(q.id, q.status));
    notify(`${queue.length} offline update${queue.length > 1 ? "s" : ""} synced.`);
    setQueue([]);
    writeQueue([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const people = useMemo(
    () => ["All", ...Array.from(new Set(jobs.map((j) => j.phlebotomist).filter(Boolean) as string[]))],
    [jobs],
  );

  const mine = jobs.filter((j) => j.status !== "Cancelled" && (assignedTo === "All" || j.phlebotomist === assignedTo));
  const pending = mine.filter((j) => j.status !== "Collected");
  const done = mine.filter((j) => j.status === "Collected");

  const next = (s: HomeCollectionJob["status"]): HomeCollectionJob["status"] | null =>
    s === "Requested" ? "Assigned" : s === "Assigned" ? "En Route" : s === "En Route" ? "Collected" : null;

  const advance = (job: HomeCollectionJob) => {
    const target = next(job.status);
    if (!target) return;

    if (!online) {
      const item: QueuedAction = { id: job.id, bookingNo: job.bookingNo, status: target, at: new Date().toISOString() };
      const updated = [...queue, item];
      setQueue(updated);
      writeQueue(updated);
      onStatus(job.id, target); // optimistic local move so the list stays usable offline
      notify(`Saved offline — will sync ${target} for ${job.bookingNo}.`, "info");
      return;
    }

    onStatus(job.id, target);
    notify(`${job.bookingNo} → ${target}.`);
  };

  const card = (job: HomeCollectionJob) => {
    const target = next(job.status);
    const queued = queue.some((q) => q.id === job.id);
    const isOpen = open === job.id;

    return (
      <article
        key={job.id}
        style={{
          border: `1px solid ${job.status === "En Route" ? "#c08a2e" : "var(--line)"}`,
          borderRadius: 14,
          background: "var(--paper)",
          padding: 14,
          marginBottom: 10,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: 15, display: "block" }}>{job.patient}</strong>
            <span style={{ color: "var(--muted)", fontSize: 12 }}>{job.bookingNo} · {job.phone}</span>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <StatusBadge status={queued ? "Queued offline" : job.status} />
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>{job.slot}</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 10, fontSize: 12, color: "var(--muted)", flexWrap: "wrap" }}>
          <span><Icon name="home" size={13} /> {job.area} · {job.pincode}</span>
          <span><Icon name="wallet" size={13} /> {formatCurrency(job.amount)} · {job.paymentMode}</span>
        </div>

        {isOpen && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: "#fbf8f4", fontSize: 12 }}>
            <div style={{ marginBottom: 6 }}><strong>Tests:</strong> {job.tests}</div>
            {job.notes && <div style={{ marginBottom: 6 }}><strong>Note:</strong> {job.notes}</div>}
            <div><strong>Date:</strong> {formatDate(job.date)}</div>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button
            type="button"
            className="button button-outline"
            style={{ flex: "0 0 auto", padding: "10px 12px", fontSize: 12 }}
            onClick={() => setOpen(isOpen ? null : job.id)}
          >
            {isOpen ? "Hide" : "Details"}
          </button>
          {target && (
            <button
              type="button"
              className="button button-primary"
              style={{ flex: 1, padding: "10px 12px", fontSize: 13, minHeight: 42 }}
              onClick={() => advance(job)}
            >
              <Icon name="check" size={16} /> Mark {target}
            </button>
          )}
        </div>

        {!job.phlebotomist && (
          <div style={{ marginTop: 8, fontSize: 11, color: "var(--warn, #936219)" }}>
            <Icon name="info" size={12} /> Unassigned — assign from the Home Collection screen first.
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="tool-stack" style={{ maxWidth: 640, margin: "0 auto" }}>
      <section
        className="results-panel"
        style={{ position: "sticky", top: 0, zIndex: 5, borderBottom: online ? "1px solid var(--line)" : "2px solid #c08a2e" }}
      >
        <div className="results-heading" style={{ paddingBottom: 10 }}>
          <div>
            <span className="overline">{formatDate(todayIso)}</span>
            <h2 style={{ fontSize: 18 }}>My route</h2>
            <p>
              {pending.length} stop{pending.length === 1 ? "" : "s"} left · {done.length} collected
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
            <StatusBadge status={online ? "Online" : "Offline"} />
            {queue.length > 0 && (
              <span style={{ fontSize: 11, color: "#936219" }}>{queue.length} queued</span>
            )}
          </div>
        </div>
        <div style={{ padding: "0 16px 14px" }}>
          <select
            className="control"
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            style={{ minHeight: 42 }}
          >
            {people.map((p) => (
              <option key={p} value={p}>{p === "All" ? "All phlebotomists" : p}</option>
            ))}
          </select>
        </div>
      </section>

      {!online && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "#fff6df",
            border: "1px solid #f0e2bd",
            color: "#936219",
            fontSize: 12,
          }}
        >
          <Icon name="info" size={13} /> You are offline. Taps are saved on this device and sync automatically when
          signal returns — do not close the tab.
        </div>
      )}

      <section aria-label="Pending stops">{pending.length ? pending.map(card) : (
        <div className="results-panel" style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>
          <Icon name="check" size={22} />
          <p style={{ marginTop: 8 }}>No stops left. Nice work.</p>
        </div>
      )}</section>

      {done.length > 0 && (
        <section aria-label="Collected">
          <div className="results-heading" style={{ padding: "4px 0 8px" }}>
            <div><h2 style={{ fontSize: 14 }}>Collected today</h2></div>
          </div>
          {done.map(card)}
        </section>
      )}
    </div>
  );
}
