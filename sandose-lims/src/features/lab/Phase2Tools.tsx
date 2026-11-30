import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon, StatusBadge, EmptyState } from "@/components/ui";
import { formatCurrency, todayIso } from "@/lib/format";
import { centres, testCatalog } from "@/lib/mockData";
import { api, mapApiResult, USE_MOCK } from "@/lib/api";
import type { PatientRecord, LabOrder, SampleRecord, ResultRecord, TestOption, ToastState } from "@/lib/types";

// ── 1. Patient Registration ──
export function PatientRegistrationTool({
  patients,
  onRegister,
  notify,
  centreId,
}: {
  patients: PatientRecord[];
  onRegister: (p: PatientRecord) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
  /** Live-mode centre the API writes to (session centre). */
  centreId?: string;
}) {
  const [form, setForm] = useState({ name: "", age: "", gender: "Female" as PatientRecord["gender"], phone: "", abhaId: "", address: "", centre: "Banjara Hills" });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.phone.trim() || !form.age) {
      notify("Name, age and phone are required.", "error");
      return;
    }
    if (!/^\d{10}$/.test(form.phone.replace(/\s/g, ""))) {
      notify("Enter a valid 10-digit phone number.", "error");
      return;
    }
    if (!USE_MOCK) {
      if (!centreId) {
        notify("No centre on this session — sign in again.", "error");
        return;
      }
      setBusy(true);
      try {
        const { patientNo } = await api.registerPatient({
          name: form.name.trim(),
          age: Number(form.age),
          gender: form.gender,
          phone: form.phone.replace(/\s/g, ""),
          abhaId: form.abhaId || undefined,
          address: form.address || undefined,
          centreId,
        });
        onRegister({
          id: patientNo,
          patientNo,
          name: form.name.trim(),
          age: form.age,
          gender: form.gender,
          phone: form.phone,
          abhaId: form.abhaId || undefined,
          address: form.address || undefined,
          centre: form.centre,
          registeredAt: todayIso,
          visits: 1,
        });
        notify(`${form.name} registered as ${patientNo}.`);
        setForm({ name: "", age: "", gender: "Female", phone: "", abhaId: "", address: "", centre: "Banjara Hills" });
      } catch (err) {
        notify(`Registration failed: ${(err as Error).message}`, "error");
      } finally {
        setBusy(false);
      }
      return;
    }

    const patientNo = `PAT-${String(10000 + patients.length + Math.floor(Math.random() * 900)).slice(-5)}`;
    onRegister({
      id: `p${Date.now()}`,
      patientNo,
      name: form.name.trim(),
      age: form.age,
      gender: form.gender,
      phone: form.phone,
      abhaId: form.abhaId || undefined,
      address: form.address || undefined,
      centre: form.centre,
      registeredAt: todayIso,
      visits: 1,
    });
    notify(`${form.name} registered as ${patientNo}. ABHA ${form.abhaId ? "linked" : "not linked"}.`);
    setForm({ name: "", age: "", gender: "Female", phone: "", abhaId: "", address: "", centre: "Banjara Hills" });
  };

  const visible = patients.filter((p) => `${p.name} ${p.patientNo} ${p.phone}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={submit}>
        <div className="panel-label-row">
          <div>
            <span className="overline">New patient</span>
            <p>Register with ABHA for ABDM linkage. Phone is used for WhatsApp report delivery.</p>
          </div>
          <span className="quiet-label">DPDP consent captured at desk</span>
        </div>
        <div className="filter-grid">
          <Field label="Full name *"><input className="control" placeholder="e.g. Pooja Reddy" value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Age *"><input className="control" type="number" min={0} max={120} placeholder="32" value={form.age} onChange={(e) => set("age", e.target.value)} /></Field>
          <Field label="Gender"><select className="control" value={form.gender} onChange={(e) => set("gender", e.target.value as PatientRecord["gender"])}><option>Female</option><option>Male</option><option>Other</option></select></Field>
          <Field label="Phone (WhatsApp) *"><input className="control" placeholder="98490 12345" value={form.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="ABHA ID (optional)"><input className="control" placeholder="91-XXXX-XXXX-XXXX" value={form.abhaId} onChange={(e) => set("abhaId", e.target.value)} /></Field>
          <Field label="Centre"><select className="control" value={form.centre} onChange={(e) => set("centre", e.target.value)}>{centres.slice(1).map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Address"><input className="control" placeholder="City / area" value={form.address} onChange={(e) => set("address", e.target.value)} /></Field>
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="lock" size={14} /> Data stored in India (Mumbai region). ABHA links to ABDM health record.</span>
          <button className="button button-primary" type="submit" disabled={busy}><Icon name="plus" size={16} /> {busy ? "Registering…" : "Register patient"}</button>
        </div>
      </form>

      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Registered patients</h2><p>{visible.length} patients</p></div>
          <input className="control" style={{ maxWidth: 260 }} placeholder="Search name / PAT / phone" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {visible.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Patient</th><th>Age / Gender</th><th>Phone</th><th>ABHA</th><th>Centre</th><th>Visits</th></tr></thead>
            <tbody>{visible.map((p) => (
              <tr key={p.id}>
                <td><strong className="cell-main">{p.name}</strong><span className="table-secondary">{p.patientNo}</span></td>
                <td>{p.age} / {p.gender}</td><td>{p.phone}</td>
                <td>{p.abhaId ? <StatusBadge status="Linked" /> : <span className="table-secondary">Not linked</span>}</td>
                <td>{p.centre}</td><td>{p.visits}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No patients found" detail="Register a new patient above or try a different search." />}
      </section>
    </div>
  );
}

// ── 2. Lab Order Management ──
export function LabOrderTool({
  orders,
  patients,
  onCreate,
  onStatus,
  notify,
  centreId,
}: {
  orders: LabOrder[];
  patients: PatientRecord[];
  onCreate: (o: LabOrder) => void;
  onStatus: (id: string, s: LabOrder["status"]) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
  /** Live-mode centre the API writes to (session centre). */
  centreId?: string;
}) {
  const [patientNo, setPatientNo] = useState(patients[0]?.patientNo ?? "");
  const [selectedTests, setSelectedTests] = useState<string[]>(USE_MOCK ? ["Complete blood count"] : []);
  const [priority, setPriority] = useState<LabOrder["priority"]>("Routine");
  const [filter, setFilter] = useState("All");
  const [tests, setTests] = useState<TestOption[]>([]);
  const [busy, setBusy] = useState(false);

  // Patients arrive after mount in live mode — keep the select on a real patient.
  useEffect(() => {
    if (!patients.length) return;
    setPatientNo((cur) => (cur && patients.some((p) => p.patientNo === cur) ? cur : patients[0].patientNo));
  }, [patients]);

  // Live mode orders against the real test master, not the demo catalogue.
  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    api.listTests()
      .then((options) => {
        if (!cancelled) setTests(options);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleTest = (name: string) => setSelectedTests((cur) => (cur.includes(name) ? cur.filter((t) => t !== name) : [...cur, name]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const patient = patients.find((p) => p.patientNo === patientNo);
    if (!patient) { notify("Select a patient first.", "error"); return; }
    if (!selectedTests.length) { notify("Select at least one test.", "error"); return; }

    if (!USE_MOCK) {
      if (!centreId) { notify("No centre on this session — sign in again.", "error"); return; }
      const chosen = tests.filter((t) => selectedTests.includes(t.code));
      if (!chosen.length) { notify("Pick at least one test from the master.", "error"); return; }
      setBusy(true);
      try {
        const order = await api.createOrder({
          patientNo: patient.patientNo,
          centreId,
          testIds: chosen.map((t) => t.id),
          priority,
        });
        onCreate({
          id: order.labNo,
          labNo: order.labNo,
          visitNo: order.visitNo,
          patientNo: patient.patientNo,
          patient: patient.name,
          centre: patient.centre,
          tests: chosen.map((t) => `${t.code} — ${t.name}`),
          department: "Biochemistry",
          priority,
          status: "Ordered",
          orderedAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
          tatDue: priority === "STAT" ? "Today, 12:00 PM" : priority === "Urgent" ? "Today, 02:00 PM" : "Today, 05:00 PM",
        });
        notify(`Order ${order.labNo} created for ${patient.name} (${chosen.length} tests).`);
        setSelectedTests([]);
      } catch (err) {
        notify(`Order failed: ${(err as Error).message}`, "error");
      } finally {
        setBusy(false);
      }
      return;
    }

    const n = orders.length + 1;
    const labNo = `LAB-${861300 + n}`;
    const visitNo = `VIS-${24200 + n}`;
    onCreate({
      id: `o${Date.now()}`,
      labNo, visitNo,
      patientNo: patient.patientNo,
      patient: patient.name,
      centre: patient.centre,
      tests: [...selectedTests],
      department: testCatalog.find((t) => t.name === selectedTests[0])?.dept ?? "Biochemistry",
      priority,
      status: "Ordered",
      orderedAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      tatDue: priority === "STAT" ? "Today, 12:00 PM" : priority === "Urgent" ? "Today, 02:00 PM" : "Today, 05:00 PM",
    });
    notify(`Order ${labNo} created for ${patient.name} (${selectedTests.length} tests).`);
  };

  const visible = orders.filter((o) => filter === "All" || o.status === filter);
  const total = orders.reduce((s, o) => s + o.tests.length, 0);

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={submit}>
        <div className="panel-label-row">
          <div><span className="overline">New lab order</span><p>Select patient + tests. Lab number and barcode are generated automatically.</p></div>
          <span className="quiet-label">{total} tests ordered today</span>
        </div>
        <div className="filter-grid">
          <Field label="Patient"><select className="control" value={patientNo} onChange={(e) => setPatientNo(e.target.value)}>{patients.map((p) => <option key={p.id} value={p.patientNo}>{p.name} ({p.patientNo})</option>)}</select></Field>
          <Field label="Priority"><select className="control" value={priority} onChange={(e) => setPriority(e.target.value as LabOrder["priority"])}><option>Routine</option><option>Urgent</option><option>STAT</option></select></Field>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {USE_MOCK
            ? testCatalog.map((t) => (
                <button key={t.code} type="button" onClick={() => toggleTest(t.name)} className={selectedTests.includes(t.name) ? "button button-primary" : "button button-outline"} style={{ fontSize: 12, padding: "6px 12px" }}>
                  {t.name} · {formatCurrency(t.price)}
                </button>
              ))
            : tests.map((t) => (
                <button key={t.id} type="button" onClick={() => toggleTest(t.code)} className={selectedTests.includes(t.code) ? "button button-primary" : "button button-outline"} style={{ fontSize: 12, padding: "6px 12px" }}>
                  {t.code} · {t.name}
                </button>
              ))}
          {!USE_MOCK && tests.length === 0 && <span className="helper-copy">Loading the test master…</span>}
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="clock" size={14} /> TAT starts at order time. STAT = 2 hrs, Urgent = 4 hrs, Routine = 8 hrs.</span>
          <button className="button button-primary" type="submit" disabled={busy}><Icon name="plus" size={16} /> {busy ? "Creating…" : "Create order"}</button>
        </div>
      </form>

      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Lab orders</h2><p>{visible.length} orders</p></div>
          <select className="control" style={{ maxWidth: 180 }} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option>All</option><option>Ordered</option><option>Collected</option><option>In Process</option><option>Verified</option><option>Dispatched</option>
          </select>
        </div>
        {visible.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Patient / Lab No</th><th>Tests</th><th>Dept</th><th>Priority</th><th>TAT Due</th><th>Status</th><th>Advance</th></tr></thead>
            <tbody>{visible.map((o) => (
              <tr key={o.id}>
                <td><strong className="cell-main">{o.patient}</strong><span className="table-secondary">{o.labNo} / {o.visitNo}</span></td>
                <td><span className="cell-main">{o.tests.join(", ")}</span><span className="table-secondary">{o.orderedAt}</span></td>
                <td>{o.department}</td>
                <td><StatusBadge status={o.priority} /></td>
                <td>{o.tatDue}</td>
                <td><StatusBadge status={o.status} /></td>
                <td>
                  {o.status !== "Dispatched" && (
                    <button className="table-action" type="button" onClick={() => {
                      const next: LabOrder["status"] = o.status === "Ordered" ? "Collected" : o.status === "Collected" ? "In Process" : o.status === "In Process" ? "Verified" : "Dispatched";
                      onStatus(o.id, next);
                      notify(`${o.labNo} moved to ${next}.`);
                    }}>
                      Advance <Icon name="chevronRight" size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No orders" detail="Create your first lab order above." />}
      </section>
    </div>
  );
}

// ── 3. Sample Collection ──
export function SampleCollectionTool({
  samples,
  onCollect,
  notify,
}: {
  samples: SampleRecord[];
  onCollect: (s: SampleRecord) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [labNo, setLabNo] = useState("");
  const [test, setTest] = useState(testCatalog[0].name);
  const [barcodeMode, setBarcodeMode] = useState<"before" | "after">("before");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!labNo.trim()) { notify("Enter a lab number.", "error"); return; }
    const barcode = `BC-${labNo.replace("LAB-", "")}-${String(samples.length + 1).padStart(2, "0")}`;
    const t = testCatalog.find((x) => x.name === test);
    onCollect({
      id: `s${Date.now()}`,
      barcode,
      labNo: labNo.trim().toUpperCase(),
      patient: "—",
      test,
      department: t?.dept ?? "Biochemistry",
      status: barcodeMode === "before" ? "Collected" : "Ordered",
      collectedAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      collector: "L. Anitha",
    });
    notify(`Sample ${barcode} ${barcodeMode === "before" ? "collected" : "labelled (collect later)"}.`);
    setLabNo("");
  };

  const collected = samples.filter((s) => s.status === "Collected" || s.status === "Received" || s.status === "In Process" || s.status === "Verified");

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={submit}>
        <div className="panel-label-row">
          <div><span className="overline">Collect sample</span><p>Barcode can be printed before or after collection — flexible for emergencies.</p></div>
          <span className="quiet-label">{collected.length} collected today</span>
        </div>
        <div className="filter-grid">
          <Field label="Lab number"><input className="control" placeholder="e.g. LAB-861274" value={labNo} onChange={(e) => setLabNo(e.target.value)} /></Field>
          <Field label="Test"><select className="control" value={test} onChange={(e) => setTest(e.target.value)}>{testCatalog.map((t) => <option key={t.code}>{t.name}</option>)}</select></Field>
          <Field label="Barcode timing"><select className="control" value={barcodeMode} onChange={(e) => setBarcodeMode(e.target.value as "before" | "after")}><option value="before">Print before collection</option><option value="after">Print after collection</option></select></Field>
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="scan" size={14} /> Print label → collect → scan to confirm. No mix-ups.</span>
          <button className="button button-primary" type="submit"><Icon name="scan" size={16} /> Generate barcode & collect</button>
        </div>
      </form>

      <section className="results-panel">
        <div className="results-heading"><div><h2>Sample collected list</h2><p>{samples.length} samples</p></div></div>
        {samples.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Barcode</th><th>Lab No / Test</th><th>Department</th><th>Collector</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>{samples.map((s) => (
              <tr key={s.id}>
                <td><span className="code-value">{s.barcode}</span></td>
                <td><strong className="cell-main">{s.test}</strong><span className="table-secondary">{s.labNo}</span></td>
                <td>{s.department}</td><td>{s.collector ?? "—"}</td><td>{s.collectedAt ?? "—"}</td>
                <td><StatusBadge status={s.status} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No samples yet" detail="Collect your first sample above." />}
      </section>
    </div>
  );
}

// ── 4. Result Entry ──
export function ResultEntryTool({
  results,
  onEnter,
  notify,
}: {
  results: ResultRecord[];
  onEnter: (r: ResultRecord) => void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [labNo, setLabNo] = useState("");
  const [test, setTest] = useState(testCatalog[0].name);
  const [testId, setTestId] = useState("");
  const [value, setValue] = useState("");
  const [machine, setMachine] = useState("Beckman AU680");
  const [tests, setTests] = useState<TestOption[]>([]);
  const [busy, setBusy] = useState(false);

  // Live mode enters results against the real test master (bridge imports do too).
  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    api
      .listTests()
      .then((options) => {
        if (cancelled) return;
        setTests(options);
        setTestId((cur) => cur || options[0]?.id || "");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!labNo.trim() || !value.trim()) { notify("Lab number and value are required.", "error"); return; }
    const num = Number(value);
    if (!Number.isFinite(num)) { notify("Value must be numeric.", "error"); return; }

    if (!USE_MOCK) {
      if (!testId) { notify("Pick a test from the master first.", "error"); return; }
      setBusy(true);
      try {
        const created = await api.enterResult({ labNo: labNo.trim().toUpperCase(), testId, value: String(num), machine });
        onEnter(mapApiResult(created));
        notify(
          `${created.testName} = ${num} ${created.unit ?? ""} (${created.flag}). ${created.flag !== "Normal" ? "Flagged for pathologist review." : ""}`,
          created.flag === "Normal" ? "success" : "info",
        );
        setValue("");
      } catch (err) {
        notify(`Could not save the result: ${(err as Error).message}`, "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    // Demo reference ranges
    const ranges: Record<string, { low: number; high: number; unit: string }> = {
      "Complete blood count": { low: 4, high: 11, unit: "10³/µL" },
      "Glucose, fasting": { low: 70, high: 99, unit: "mg/dL" },
      "Creatinine": { low: 0.6, high: 1.2, unit: "mg/dL" },
      "TSH": { low: 0.35, high: 4.94, unit: "uIU/mL" },
      "Liver function panel": { low: 0, high: 40, unit: "U/L" },
      "HbA1c": { low: 4.0, high: 5.6, unit: "%" },
    };
    const r = ranges[test] ?? { low: 0, high: 100, unit: "" };
    const flag: ResultRecord["flag"] = num < r.low ? "Low" : num > r.high ? "High" : "Normal";
    const t = testCatalog.find((x) => x.name === test);
    onEnter({
      id: `r${Date.now()}`,
      labNo: labNo.trim().toUpperCase(),
      patient: "—",
      test,
      department: t?.dept ?? "Biochemistry",
      machine,
      value: String(num),
      unit: r.unit,
      refLow: String(r.low),
      refHigh: String(r.high),
      flag,
      status: "Entered",
      enteredBy: "L. Anitha",
      enteredAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
    });
    notify(`${test} = ${num} ${r.unit} (${flag}). ${flag !== "Normal" ? "Flagged for pathologist review." : ""}`, flag === "Normal" ? "success" : "info");
    setValue("");
  };

  const abnormal = results.filter((r) => r.flag !== "Normal").length;

  return (
    <div className="tool-stack">
      <form className="filter-panel" onSubmit={submit}>
        <div className="panel-label-row">
          <div><span className="overline">Manual result entry</span><p>Analyzer results flow in automatically via HL7 in Phase 3. Manual entry here for now.</p></div>
          <span className="quiet-label">{abnormal} abnormal flagged</span>
        </div>
        <div className="filter-grid">
          <Field label="Lab number"><input className="control" placeholder="e.g. LAB-861230" value={labNo} onChange={(e) => setLabNo(e.target.value)} /></Field>
          <Field label="Test">
            {USE_MOCK ? (
              <select className="control" value={test} onChange={(e) => setTest(e.target.value)}>{testCatalog.map((t) => <option key={t.code}>{t.name}</option>)}</select>
            ) : (
              <select className="control" value={testId} onChange={(e) => setTestId(e.target.value)}>
                {tests.length === 0 && <option value="">Loading the test master…</option>}
                {tests.map((t) => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Value"><input className="control" placeholder="e.g. 6.8" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field label="Analyzer"><select className="control" value={machine} onChange={(e) => setMachine(e.target.value)}><option>Beckman AU680</option><option>Cobas 6000</option><option>Sysmex XN-1000</option><option>Architect i1000</option><option>ASTIRA CX400</option></select></Field>
        </div>
        <div className="filter-footer">
          <span className="helper-copy"><Icon name="info" size={14} /> Out-of-range values are auto-flagged High / Low for review.</span>
          <button className="button button-primary" type="submit" disabled={busy}><Icon name="flask" size={16} /> {busy ? "Saving…" : "Save result"}</button>
        </div>
      </form>

      <section className="results-panel">
        <div className="results-heading"><div><h2>Entered results</h2><p>{results.length} results</p></div></div>
        {results.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Lab No / Test</th><th>Value</th><th>Reference</th><th>Flag</th><th>Machine</th><th>Status</th></tr></thead>
            <tbody>{results.map((r) => (
              <tr key={r.id}>
                <td><strong className="cell-main">{r.test}</strong><span className="table-secondary">{r.labNo} · {r.patient !== "—" ? `${r.patient} · ` : ""}{r.enteredAt}</span></td>
                <td><strong>{r.value} {r.unit}</strong></td>
                <td>{r.refLow} – {r.refHigh} {r.unit}</td>
                <td><StatusBadge status={r.flag} /></td>
                <td>{r.machine}</td>
                <td><StatusBadge status={r.status} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No results entered" detail="Enter your first result above." />}
      </section>
    </div>
  );
}

// ── 5. Validation & QC ──
export function ValidationTool({
  results,
  onValidate,
  notify,
}: {
  results: ResultRecord[];
  onValidate: (id: string) => Promise<void> | void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const pending = results.filter((r) => r.status === "Entered");
  const done = results.filter((r) => r.status !== "Entered");

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Pending validation</h2><p>{pending.length} results awaiting pathologist review</p></div>
          <span className="quiet-label">E-signature required (NABL)</span>
        </div>
        {pending.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Test</th><th>Value</th><th>Flag</th><th>Entered by</th><th>Action</th></tr></thead>
            <tbody>{pending.map((r) => (
              <tr key={r.id}>
                <td><strong className="cell-main">{r.test}</strong><span className="table-secondary">{r.labNo} · {r.department}</span></td>
                <td><strong>{r.value} {r.unit}</strong><span className="table-secondary">Ref {r.refLow}–{r.refHigh}</span></td>
                <td><StatusBadge status={r.flag} /></td>
                <td>{r.enteredBy} · {r.enteredAt}</td>
                <td><button
                  className="button button-primary"
                  type="button"
                  style={{ fontSize: 12, padding: "6px 12px" }}
                  onClick={async () => {
                    try {
                      await onValidate(r.id);
                      notify(`${r.test} validated with e-signature.`);
                    } catch (e) {
                      notify(`Could not validate: ${(e as Error).message}`, "error");
                    }
                  }}
                ><Icon name="check" size={14} /> Validate & sign</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="All validated" detail="New results will appear here for review." />}
      </section>
      {done.length > 0 && (
        <section className="results-panel">
          <div className="results-heading"><div><h2>Validated</h2><p>{done.length} results</p></div></div>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Test</th><th>Value</th><th>Status</th></tr></thead>
            <tbody>{done.map((r) => <tr key={r.id}><td><strong className="cell-main">{r.test}</strong><span className="table-secondary">{r.labNo}</span></td><td>{r.value} {r.unit}</td><td><StatusBadge status={r.status} /></td></tr>)}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}

// ── 6. Dispatch ──
export function DispatchTool({
  results,
  onDispatch,
  notify,
}: {
  results: ResultRecord[];
  onDispatch: (id: string, channel: string) => Promise<void> | void;
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const ready = results.filter((r) => r.status === "Validated");
  const sent = results.filter((r) => r.status === "Dispatched");

  const send = async (id: string, channel: string) => {
    try {
      await onDispatch(id, channel);
      notify(`Report sent via ${channel}. Delivery tracked in audit log.`);
    } catch (e) {
      notify(`Could not dispatch: ${(e as Error).message}`, "error");
    }
  };

  const openPdf = async (labNo: string) => {
    try {
      const link = await api.reportPdfLink(labNo);
      window.open(link, "_blank", "noopener,noreferrer");
    } catch (e) {
      notify(`Could not open report PDF: ${(e as Error).message}`, "error");
    }
  };

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div><h2>Ready to dispatch</h2><p>{ready.length} validated reports</p></div>
          <span className="quiet-label">WhatsApp · SMS · Email · Print</span>
        </div>
        {ready.length ? (
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Report</th><th>Value</th><th>Send via</th></tr></thead>
            <tbody>{ready.map((r) => (
              <tr key={r.id}>
                <td><strong className="cell-main">{r.test}</strong><span className="table-secondary">{r.labNo} · {r.patient}</span></td>
                <td>{r.value} {r.unit}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {["WhatsApp", "SMS", "Email", "Print"].map((ch) => (
                      <button key={ch} className="button button-outline" type="button" style={{ fontSize: 11, padding: "5px 10px" }} onClick={() => send(r.id, ch)}>{ch}</button>
                    ))}
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() => openPdf(r.labNo)}
                      style={{ fontSize: 11, padding: "5px 10px" }}
                    >
                      PDF
                    </button>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="Nothing ready" detail="Validate results first, then dispatch from here." />}
      </section>
      {sent.length > 0 && (
        <section className="results-panel">
          <div className="results-heading"><div><h2>Dispatched</h2><p>{sent.length} reports sent</p></div></div>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Report</th><th>Status</th></tr></thead>
            <tbody>{sent.map((r) => <tr key={r.id}><td><strong className="cell-main">{r.test}</strong><span className="table-secondary">{r.labNo}</span></td><td><StatusBadge status="Dispatched" /></td></tr>)}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}
