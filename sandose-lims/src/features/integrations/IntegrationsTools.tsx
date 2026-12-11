import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import { api } from "@/lib/api";
import { formatCurrency, todayIso } from "@/lib/format";
import type {
  AnalyzerMessage,
  BridgeMapping,
  BridgeStatus,
  IntegrationStatus,
  TestOption,
  UnlinkedResults,
  ParsedAnalyzerResult,
  PaymentLinkRecord,
  PageId,
  ToastState,
} from "@/lib/types";

// ── 1. Analyzer Inbox (HL7 / ASTM) ──
const DEMO_HL7 = [
  "MSH|^~\\&|Architect_i1000|SANDOSE|LIMS|LAPETOS|20261122101500||ORU^R01|MSG00012345|P|2.5",
  "PID|1||PAT-09821||Reddy^Pooja|||||||||||||||||||||||||",
  "OBR|1|LAB-861301|LAB-861301|PANEL^Panel|||20261122101500",
  "OBX|1|NM|IMM-031^TSH^L||6.4|uIU/mL|0.35-4.94|N|||F",
  "OBX|2|NM|BIO-026^Creatinine^L||0.9|mg/dL|0.6-1.2|N|||F",
  "OBX|3|NM|HEM-012^HbA1c^L||7.9|%|4.0-5.6|N|||F",
].join("\r");

const DEMO_ASTM = [
  "H|\\^&|||SYSMEX_XN1000^1|||||||P|1|20261122101500",
  "P|1||PAT-11403||Verma^Rahul",
  "O|1|LAB-861302||ALL|R||20261122101500||||||||||||||||||F",
  "R|1|^^^HEM-001^Complete blood count|8.2|10^3/uL||N|||||F||||||1",
  "R|2|^^^BIO-014^Glucose, fasting|112|mg/dL||N|||||F||||||2",
  "L|1|N",
].join("\r");

/** Minimal client-side mirror of the backend parser so the page works in mock mode. */
function parseLocally(protocol: "HL7" | "ASTM", raw: string): ParsedAnalyzerResult[] {
  const text = raw.replace(/\r\n/g, "\r").replace(/\n/g, "\r").trim();
  const segs = text.split("\r").filter(Boolean);
  const out: ParsedAnalyzerResult[] = [];

  if (protocol === "HL7") {
    let labNo = "";
    for (const s of segs) {
      const f = s.split("|");
      if (s.startsWith("OBR")) labNo = (f[3] ?? "").split("^")[0];
      if (s.startsWith("OBX")) {
        const ident = (f[3] ?? "").split("^");
        const range = (f[7] ?? "").split("-");
        out.push({
          labNo,
          testCode: ident[0] ?? "",
          testName: ident[1] ?? ident[0] ?? "",
          value: (f[5] ?? "").trim(),
          unit: f[6] || undefined,
          refLow: range[0]?.trim() || undefined,
          refHigh: range[1]?.trim() || undefined,
        });
      }
    }
  } else {
    let labNo = "";
    for (const s of segs) {
      const f = s.split("|");
      if (s.startsWith("O|")) labNo = f[2] || f[3] || "";
      if (s.startsWith("R|")) {
        const parts = (f[2] ?? "").split("^");
        if (!parts[3]) continue;
        out.push({
          labNo,
          testCode: parts[3],
          testName: parts[4] || parts[3],
          value: (f[3] ?? "").trim(),
          unit: f[4] || undefined,
        });
      }
    }
  }
  return out.filter((r) => r.value !== "");
}

function flagFor(r: ParsedAnalyzerResult): "Normal" | "High" | "Low" | "Critical" {
  const num = Number(r.value);
  if (!Number.isFinite(num) || !r.refLow || !r.refHigh) return "Normal";
  const low = Number(r.refLow);
  const high = Number(r.refHigh);
  if (num < low) return "Low";
  if (num > high) return num > high * 2 ? "Critical" : "High";
  return "Normal";
}

export function AnalyzerInboxTool({
  messages,
  onImport,
  notify,
}: {
  messages: AnalyzerMessage[];
  onImport: (m: AnalyzerMessage) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [protocol, setProtocol] = useState<"HL7" | "ASTM">("HL7");
  const [raw, setRaw] = useState(DEMO_HL7);
  const [parsed, setParsed] = useState<ParsedAnalyzerResult[] | null>(null);

  const loadDemo = (p: "HL7" | "ASTM") => {
    setProtocol(p);
    setRaw(p === "HL7" ? DEMO_HL7 : DEMO_ASTM);
    setParsed(null);
  };

  const doParse = () => {
    try {
      const results = parseLocally(protocol, raw);
      if (!results.length) {
        notify("No OBX/R records found in this message.", "error");
        return;
      }
      setParsed(results);
      notify(`Parsed ${results.length} result${results.length > 1 ? "s" : ""} from ${protocol} message.`);
    } catch (e) {
      notify(`Parse failed: ${(e as Error).message}`, "error");
    }
  };

  const doImport = () => {
    if (!parsed?.length) return;
    const labNo = parsed[0].labNo || "LAB-UNKNOWN";
    const machine = protocol === "HL7" ? "Architect i1000" : "Sysmex XN-1000";
    onImport({
      id: `m${Date.now()}`,
      protocol,
      machine,
      labNo,
      status: "Imported",
      parsedCount: parsed.length,
      receivedAt: new Date().toLocaleString("en-IN"),
    });
    notify(`${parsed.length} result(s) imported into ${labNo} — awaiting pathologist validation.`);
    setParsed(null);
  };

  return (
    <div className="tool-stack">
      <section className="filter-panel">
        <div className="panel-label-row">
          <div>
            <span className="overline">Machine interface</span>
            <p>
              Paste an analyzer message or load the demo. In production a TCP listener (MLLP on port 6661) feeds this
              automatically — no typing.
            </p>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className={protocol === "HL7" ? "button button-primary" : "button button-outline"} style={{ fontSize: 12, padding: "6px 12px" }} onClick={() => loadDemo("HL7")}>
              HL7 v2.5
            </button>
            <button type="button" className={protocol === "ASTM" ? "button button-primary" : "button button-outline"} style={{ fontSize: 12, padding: "6px 12px" }} onClick={() => loadDemo("ASTM")}>
              ASTM E1394
            </button>
          </div>
        </div>

        <textarea
          className="control"
          spellCheck={false}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setParsed(null);
          }}
          style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11.5, minHeight: 132, lineHeight: 1.55 }}
        />

        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="info" size={14} /> {protocol === "HL7" ? "OBX segments carry each value; OBR carries the lab number." : "R records carry each value; O record carries the lab number."}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="button button-outline" type="button" onClick={doParse}>
              <Icon name="search" size={16} /> Parse message
            </button>
            <button className="button button-primary" type="button" onClick={doImport} disabled={!parsed?.length}>
              <Icon name="download" size={16} /> Import {parsed?.length ?? 0} result{parsed?.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </section>

      {parsed && (
        <section className="results-panel">
          <div className="results-heading">
            <div>
              <h2>Parsed preview</h2>
              <p>
                {parsed.length} results · lab {parsed[0].labNo || "not found"} · nothing is saved until you import
              </p>
            </div>
            <StatusBadge status="Received" />
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Code</th>
                  <th>Value</th>
                  <th>Unit</th>
                  <th>Reference</th>
                  <th>Flag</th>
                </tr>
              </thead>
              <tbody>
                {parsed.map((r, i) => {
                  const flag = flagFor(r);
                  return (
                    <tr key={`${r.testCode}-${i}`}>
                      <td><strong className="cell-main">{r.testName}</strong></td>
                      <td><span className="code-value">{r.testCode}</span></td>
                      <td><strong>{r.value}</strong></td>
                      <td>{r.unit ?? "—"}</td>
                      <td>{r.refLow && r.refHigh ? `${r.refLow} – ${r.refHigh}` : "—"}</td>
                      <td><StatusBadge status={flag} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Message log</h2>
            <p>{messages.length} messages received · raw payload retained for NABL audit</p>
          </div>
        </div>
        {messages.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>Protocol</th><th>Machine</th><th>Lab No</th><th>Results</th><th>Status</th><th>Received</th></tr>
              </thead>
              <tbody>
                {messages.map((m) => (
                  <tr key={m.id}>
                    <td><span className="code-value">{m.protocol}</span></td>
                    <td>{m.machine ?? "—"}</td>
                    <td>{m.labNo ?? "—"}</td>
                    <td>{m.parsedCount}</td>
                    <td><StatusBadge status={m.status} /></td>
                    <td>{m.receivedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No analyzer messages yet" detail="Parse a message above and import it to see it logged here." />
        )}
      </section>
    </div>
  );
}

// ── 2. ASTM bridge (lis-bridge → Result/*.txt) ──
function BridgeStat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px", background: "var(--paper)" }}>
      <div style={{ color: "var(--muted)", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
      <strong style={{ fontSize: 16, color: tone }}>{value}</strong>
    </div>
  );
}

export function BridgeCard({
  bridge,
  notify,
}: {
  bridge?: BridgeStatus;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [current, setCurrent] = useState<BridgeStatus | undefined>(bridge);
  const [scanning, setScanning] = useState(false);
  const [tests, setTests] = useState<TestOption[]>([]);
  const [mapping, setMapping] = useState<BridgeMapping | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [savingParam, setSavingParam] = useState<string | null>(null);
  const [unlinked, setUnlinked] = useState<UnlinkedResults>({ count: 0, labNos: 0, groups: [] });
  const [showUnlinked, setShowUnlinked] = useState(false);

  useEffect(() => {
    if (bridge) setCurrent(bridge);
  }, [bridge]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.listTests(), api.bridgeMapping(), api.unlinkedResults()])
      .then(([options, map, orphans]) => {
        if (cancelled) return;
        setTests(options);
        setMapping(map);
        setUnlinked(orphans);
      })
      .catch(() => undefined); // card still works without the picker
    return () => {
      cancelled = true;
    };
  }, []);

  const summary = current?.lastSummary ?? null;
  const unmapped = summary?.unmapped ?? [];
  const unlinkedTotal = Math.max(unlinked.count, current?.unlinkedResults ?? 0);
  const stamp = current?.lastScanAt ? new Date(current.lastScanAt).toLocaleString("en-IN") : "never";

  const applyMapping = async (param: string) => {
    const testCode = choice[param];
    if (!testCode) {
      notify(`Choose a test for ${param} first.`, "error");
      return;
    }
    setSavingParam(param);
    try {
      const result = await api.mapBridgeParam(param, testCode);
      setMapping((prev) => ({ mapFile: prev?.mapFile ?? "", entries: result.entries }));
      setChoice((prev) => {
        const next = { ...prev };
        delete next[param];
        return next;
      });
      notify(`Mapped “${param}” to ${result.test}. The next scan will import it.`, "success");
      const next = await api.bridgeStatus().catch(() => null);
      if (next) setCurrent(next);
    } catch (e) {
      notify(`Could not save the mapping: ${(e as Error).message}`, "error");
    } finally {
      setSavingParam(null);
    }
  };

  const removeMapping = async (param: string) => {
    try {
      const result = await api.unmapBridgeParam(param);
      setMapping((prev) => ({ mapFile: prev?.mapFile ?? "", entries: result.entries }));
      notify(`Removed the mapping for “${param}”.`, "info");
    } catch (e) {
      notify(`Could not remove the mapping: ${(e as Error).message}`, "error");
    }
  };

  const scanNow = async () => {
    setScanning(true);
    try {
      const result = await api.bridgeScan();
      notify(
        `Bridge scan: ${result.imported} imported · ${result.duplicates} duplicate · ${result.skipped} skipped` +
          (result.unmapped.length ? ` · ${result.unmapped.length} unmapped` : "") +
          (result.unlinked ? ` · ${result.unlinked} unlinked` : "") +
          (result.errors.length ? ` · ${result.errors.length} error` : ""),
        result.errors.length || result.unlinked ? "error" : result.imported > 0 ? "success" : "info",
      );
      const [next, orphans] = await Promise.all([
        api.bridgeStatus().catch(() => null),
        api.unlinkedResults().catch(() => null),
      ]);
      if (orphans) setUnlinked(orphans);
      setCurrent(next ?? (current ? { ...current, lastScanAt: result.scannedAt, lastSummary: result } : current));
    } catch (e) {
      notify(`Bridge scan failed: ${(e as Error).message}`, "error");
    } finally {
      setScanning(false);
    }
  };

  return (
    <section className="filter-panel" data-testid="bridge-card">
      <div className="panel-label-row">
        <div>
          <span className="overline">ASTM bridge</span>
          <p>
            {current?.transport === "rabbitmq"
              ? "lis-bridge writes result files on the lab PC. A publisher next to the bridge puts each line on RabbitMQ, and this API imports from that queue. Samples must carry the barcode the machine sends, and each machine parameter needs a test-master code."
              : "lis-bridge.exe talks to the analyser over serial/TCP and drops result files this backend watches. Samples must carry the barcode the machine sends, and each machine parameter needs a test-master code (or a line in the mapping file)."}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <StatusBadge status={!current?.enabled ? "Dry-run" : current.lastError ? "Failed" : "Active"} />
          <button
            className="button button-primary"
            type="button"
            onClick={scanNow}
            disabled={scanning || !current?.enabled || current?.transport === "rabbitmq"}
            title={current?.transport === "rabbitmq" ? "The lab PC publisher feeds RabbitMQ. This API does not scan the folder." : undefined}
          >
            <Icon name="download" size={16} /> {scanning ? "Scanning…" : "Scan now"}
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8, marginTop: 10 }}>
        <BridgeStat label="Last scan" value={stamp} />
        <BridgeStat label="Imported" value={summary?.imported ?? 0} />
        <BridgeStat label="Duplicates" value={summary?.duplicates ?? 0} />
        <BridgeStat label="Skipped" value={summary?.skipped ?? 0} tone={summary?.skipped ? "var(--warn, #a15c00)" : undefined} />
        <BridgeStat label="Unmapped" value={unmapped.length} tone={unmapped.length ? "var(--warn, #a15c00)" : undefined} />
        <BridgeStat
          label="Unlinked results"
          value={unlinkedTotal}
          tone={unlinkedTotal ? "var(--danger, #b3261e)" : undefined}
        />
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 10, fontSize: 11 }}>
        {current?.transport === "rabbitmq" ? (
          <span className="helper-copy">
            <Icon name="network" size={14} /> Queue <span className="code-value">{current.queue?.name ?? "sandose.bridge.results"}</span>
            {" · "}
            {current.queue?.connected ? "connected" : "disconnected"}
            {" · "}
            {current.queue?.consumed ?? 0} consumed
          </span>
        ) : (
          <>
            <span className="helper-copy"><Icon name="machine" size={14} /> Watching <span className="code-value">{current?.resultDir ?? "—"}</span></span>
            <span className="helper-copy"><Icon name="info" size={14} /> every {Math.round((current?.pollMs ?? 5000) / 1000)}s · {current?.filesTracked ?? 0} file(s) tracked</span>
          </>
        )}
      </div>

      {unlinkedTotal > 0 && (
        <div
          data-testid="bridge-unlinked"
          style={{ marginTop: 10, border: "1px solid var(--danger, #b3261e)", borderRadius: 8, padding: 10, background: "var(--paper)" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 12, color: "var(--danger, #b3261e)" }}>
              <Icon name="info" size={14} /> {unlinkedTotal} imported result{unlinkedTotal === 1 ? "" : "s"} not linked to any sample
            </strong>
            <button
              className="text-button"
              type="button"
              style={{ fontSize: 11 }}
              onClick={() => setShowUnlinked((v) => !v)}
              aria-label="Toggle unlinked results"
            >
              {showUnlinked ? "Hide" : `Show ${unlinked.labNos} lab number${unlinked.labNos === 1 ? "" : "s"}`}
            </button>
          </div>
          <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 6 }}>
            The sample ID typed on the analyser did not match the lab number or barcode in the LIMS, so these values are
            stored but no report can pick them up. Fix the ID on the machine (or register the order) and re-send, or
            check the order’s lab number.
          </div>
          {showUnlinked && (
            <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
              {unlinked.groups.map((g) => (
                <div key={g.labNo} style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
                  <span className="code-value" style={{ fontSize: 11 }}>{g.labNo}</span>{" "}
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>
                    {g.tests.length} value{g.tests.length === 1 ? "" : "s"} · {g.machine ?? "unknown machine"} ·{" "}
                    {new Date(g.lastAt).toLocaleString("en-IN")}
                  </span>
                  <div style={{ fontSize: 11, marginTop: 4, display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {g.tests.map((t, i) => (
                      <span key={`${t.code}-${i}`} className="code-value" style={{ padding: "2px 6px", border: "1px solid var(--line)", borderRadius: 999 }}>
                        {t.code} {t.value}{t.unit ? ` ${t.unit}` : ""}{t.flag !== "Normal" ? ` (${t.flag})` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {unmapped.length > 0 && (
        <div style={{ marginTop: 10, border: "1px solid var(--line)", borderRadius: 8, padding: 10, background: "var(--paper)" }}>
          <strong style={{ fontSize: 12 }}>Machine parameters with no test in the master</strong>
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            {unmapped.map((param, index) => (
              <div key={`${param}-${index}`} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="code-value" style={{ fontSize: 11, minWidth: 120 }}>{param}</span>
                <select
                  className="control"
                  style={{ maxWidth: 260, fontSize: 11 }}
                  value={choice[param] ?? ""}
                  onChange={(e) => setChoice((prev) => ({ ...prev, [param]: e.target.value }))}
                  aria-label={`Map ${param} to a test`}
                >
                  <option value="">Map to test…</option>
                  {tests.map((t) => (
                    <option key={t.id} value={t.code}>{t.code} — {t.name}</option>
                  ))}
                </select>
                <button
                  className="button button-outline"
                  type="button"
                  style={{ fontSize: 11, padding: "5px 10px" }}
                  onClick={() => applyMapping(param)}
                  disabled={savingParam === param || !choice[param]}
                >
                  {savingParam === param ? "Saving…" : "Map"}
                </button>
              </div>
            ))}
          </div>
          <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 8 }}>
            Mapping is stored in <span className="code-value">{mapping?.mapFile ?? current?.mapFile}</span>. Mapped results import on the next scan; the machine parameter itself does not need a test master entry.
          </div>
        </div>
      )}

      {mapping && Object.keys(mapping.entries).length > 0 && (
        <div style={{ marginTop: 10 }}>
          <span className="helper-copy"><Icon name="link" size={14} /> Mapped machine parameters</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {Object.entries(mapping.entries).map(([param, code]) => (
              <span
                key={param}
                className="code-value"
                style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px", border: "1px solid var(--line)", borderRadius: 999 }}
              >
                {param} → {code}
                <button
                  className="text-button"
                  type="button"
                  style={{ fontSize: 11 }}
                  onClick={() => removeMapping(param)}
                  aria-label={`Remove mapping for ${param}`}
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {current?.lastError && (
        <div style={{ marginTop: 10, color: "var(--danger, #b3261e)", fontSize: 11.5 }}>
          <Icon name="info" size={14} /> {current.lastError}
        </div>
      )}
    </section>
  );
}

// ── 3. Integrations Hub ──
const CONNECTIONS = [
  {
    key: "whatsapp",
    name: "WhatsApp Business",
    detail: "Report delivery + appointment reminders",
    env: "WHATSAPP_API_TOKEN, WHATSAPP_PHONE_ID",
    docs: "Meta Cloud API / Interakt / MSG91",
  },
  {
    key: "abdm",
    name: "ABDM / ABHA",
    detail: "ABHA verification and care-context linking",
    env: "ABDM_CLIENT_ID, ABDM_CLIENT_SECRET",
    docs: "sandbox.abdm.gov.in",
  },
  {
    key: "payments",
    name: "Razorpay UPI",
    detail: "Payment links, QR codes, webhooks",
    env: "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET",
    docs: "razorpay.com/docs",
  },
  {
    key: "gst",
    name: "GST e-invoicing",
    detail: "Invoice JSON, GSTR-1 CSV, HSN/SAC summary",
    env: "LAB_GSTIN, GST_RATE",
    docs: "SAC 999312",
  },
  {
    key: "analyzer",
    name: "Analyzer Interface",
    detail: "HL7 v2.5 + ASTM E1394 ingestion",
    env: "LISTENER_PORT (MLLP)",
    docs: "TCP 6661",
  },
  {
    key: "pdf",
    name: "NABL Report PDF",
    detail: "Server-rendered, e-signature block",
    env: "PATHOLOGIST_NAME",
    docs: "pdfkit engine",
  },
] as const;

export function IntegrationsHubTool({
  status,
  paymentLinks,
  onCreateLink,
  notify,
  onNavigate,
}: {
  status: IntegrationStatus;
  paymentLinks: PaymentLinkRecord[];
  onCreateLink: (link: PaymentLinkRecord) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
  onNavigate?: (page: PageId) => void;
}) {
  const [amount, setAmount] = useState("2260");
  const [labNo, setLabNo] = useState("LAB-861258");
  const [abha, setAbha] = useState("91-2345-6789-0123");
  const [abhaResult, setAbhaResult] = useState<{ name: string; gender: string; valid: boolean } | null>(null);

  const configuredOf = (key: string): boolean => {
    if (key === "whatsapp") return status.whatsapp.configured;
    if (key === "abdm") return status.abdm.configured;
    if (key === "payments") return status.payments.live;
    if (key === "gst") return status.gst.gstinConfigured;
    return true;
  };

  const createLink = (e: FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!(amt > 0)) {
      notify("Enter a valid amount.", "error");
      return;
    }
    const reference = `SND-${Date.now().toString(36).toUpperCase()}`;
    onCreateLink({
      reference,
      labNo,
      amount: amt,
      shortUrl: `https://rzp.io/i/${reference}`,
      status: "Created",
      createdAt: new Date().toLocaleString("en-IN"),
    });
    notify(`UPI payment link created for ${formatCurrency(amt)} — share with the patient.`);
  };

  const verifyAbha = (e: FormEvent) => {
    e.preventDefault();
    if (!abha.trim()) {
      notify("Enter an ABHA number.", "error");
      return;
    }
    setAbhaResult({ name: "Simulated Patient", gender: "Female", valid: true });
    notify("ABHA verified (sandbox mode — set ABDM credentials to go live).", "info");
  };

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Connections</span>
            <h2>Integration status</h2>
            <p>Anything showing “Dry-run” works end-to-end but logs instead of calling the provider.</p>
          </div>
          <span className="quiet-label">Centre 13817</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10, padding: 16 }}>
          {CONNECTIONS.map((c) => {
            const on = configuredOf(c.key);
            return (
              <div key={c.key} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>{c.name}</strong>
                  <StatusBadge status={on ? "Active" : "Dry-run"} />
                </div>
                <p style={{ color: "var(--muted)", fontSize: 11.5, margin: "6px 0 8px" }}>{c.detail}</p>
                <span className="code-value" style={{ fontSize: 10 }}>{c.env}</span>
                <div style={{ color: "var(--muted)", fontSize: 10.5, marginTop: 6 }}>{c.docs}</div>
              </div>
            );
          })}
        </div>
      </section>

      <BridgeCard bridge={status.bridge} notify={notify} />

      <div className="tool-grid-2" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12 }}>
        <form className="filter-panel" onSubmit={verifyAbha}>
          <div className="panel-label-row">
            <div>
              <span className="overline">ABDM</span>
              <p>Verify an ABHA number before saving a patient.</p>
            </div>
            <StatusBadge status={status.abdm.configured ? "Active" : "Dry-run"} />
          </div>
          <div className="filter-grid">
            <Field label="ABHA number / address">
              <input className="control" value={abha} onChange={(e) => setAbha(e.target.value)} placeholder="91-XXXX-XXXX-XXXX" />
            </Field>
          </div>
          {abhaResult && (
            <div style={{ marginTop: 8, padding: 10, border: "1px solid var(--line)", borderRadius: 8, background: "var(--paper)" }}>
              <strong style={{ fontSize: 12 }}>{abhaResult.name}</strong>
              <div style={{ color: "var(--muted)", fontSize: 11 }}>{abhaResult.gender} · verified {todayIso}</div>
            </div>
          )}
          <div className="filter-footer">
            <span className="helper-copy"><Icon name="lock" size={14} /> Environment: {status.abdm.environment}</span>
            <button className="button button-primary" type="submit"><Icon name="check" size={16} /> Verify ABHA</button>
          </div>
        </form>

        <form className="filter-panel" onSubmit={createLink}>
          <div className="panel-label-row">
            <div>
              <span className="overline">UPI collection</span>
              <p>Create a payment link or QR the patient can pay from any UPI app.</p>
            </div>
            <StatusBadge status={status.payments.live ? "Active" : "Dry-run"} />
          </div>
          <div className="filter-grid">
            <Field label="Amount (₹)">
              <input className="control" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Lab number">
              <input className="control" value={labNo} onChange={(e) => setLabNo(e.target.value)} />
            </Field>
          </div>
          <div className="filter-footer">
            <span className="helper-copy"><Icon name="info" size={14} /> GST {status.gst.ratePercent}% · SAC {status.gst.sacCode}</span>
            <button className="button button-primary" type="submit"><Icon name="plus" size={16} /> Create payment link</button>
          </div>
        </form>
      </div>

      <section className="filter-panel" data-testid="integrations-fhir-link">
        <div className="panel-label-row">
          <div>
            <span className="overline">Government exchange</span>
            <p>
              WhatsApp, UPI and ABHA are the outward doors. What a hospital HIS or the ABDM gateway actually reads is
              the FHIR payload — one patient graph, in R4 (what ABDM uses today) and R5 (what comes next), already
              built and checked.
            </p>
          </div>
          <StatusBadge status="R4 + R5" />
        </div>
        <div className="filter-footer">
          <span className="helper-copy">
            <Icon name="shield" size={14} /> 13 resources · consent artefacts · NRCeS profiles
          </span>
          <button className="button button-primary" type="button" onClick={() => onNavigate?.("fhirHub")}>
            <Icon name="network" size={16} /> Open FHIR interoperability hub
          </button>
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Payment links</h2>
            <p>{paymentLinks.length} links · {status.payments.paid} paid</p>
          </div>
        </div>
        {paymentLinks.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>Reference</th><th>Lab No</th><th>Amount</th><th>Link</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {paymentLinks.map((l) => (
                  <tr key={l.reference}>
                    <td><span className="code-value">{l.reference}</span></td>
                    <td>{l.labNo ?? "—"}</td>
                    <td><strong>{formatCurrency(l.amount)}</strong></td>
                    <td style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>{l.shortUrl ?? "—"}</td>
                    <td><StatusBadge status={l.status === "Paid" ? "Approved" : "Pending"} /></td>
                    <td>{l.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No payment links yet" detail="Create one above to send a UPI collect request." />
        )}
      </section>
    </div>
  );
}
