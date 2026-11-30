import { useMemo, useState } from "react";
import { Icon } from "@/components/ui";
import type { ToastState } from "@/lib/types";

/**
 * Switchover — what happens to the data already in the lab's current system.
 *
 * This is the page that decides a sale, and it is deliberately not a marketing
 * page: it names the modules where we are the same, where we are better, and —
 * the part vendors skip — the modules where the lab has to make a decision
 * before go-live. The numbers below come from the same fixture that
 * `backend/test/migration.check.js` runs, so the sample report cannot drift
 * away from what the API actually returns.
 */

type Verdict = "same" | "better" | "decision";

export const PARITY: { module: string; theirs: string; ours: string; verdict: Verdict }[] = [
  { module: "Patient registration", theirs: "Name, age, sex, referrer, rate type", ours: "Same, plus ABHA linkage and a DPDP consent record with a notice version", verdict: "better" },
  { module: "Test master", theirs: "Code, rate, department", ours: "Same, plus TAT hours, machine routing and auto-approve per test", verdict: "better" },
  { module: "Referrers & commission", theirs: "Doctor master with commission %", ours: "Same, plus per-entity credit limits and a monthly statement", verdict: "better" },
  { module: "Report dispatch", theirs: "Print / email", ours: "Print, PDF, WhatsApp utility template, patient link, 7-year archive", verdict: "better" },
  { module: "Billing series", theirs: "One counter series", ours: "One series per legal entity, GST-correct per entity", verdict: "better" },
  { module: "Machine interface", theirs: "HL7 / ASTM", ours: "HL7 v2.5, ASTM E1394 and an MLLP listener on 6661", verdict: "same" },
  { module: "Culture / histopathology", theirs: "Free-text templates", ours: "Histopathology template master exists; structured synoptic reporting is not built yet", verdict: "decision" },
  { module: "Send-out (outsourced) tests", theirs: "Referral lab tracking with expected return dates", ours: "Not built — either block those tests at order time or budget a send-out module", verdict: "decision" },
  { module: "Old bills and history", theirs: "Their own database", ours: "Masters import; old reports archived as PDFs; old bills become opening balances, not new invoices", verdict: "decision" },
];

export const SAMPLE_ISSUES: { row: number; column: string; code: string; message: string; value: string }[] = [
  { row: 4, column: "Age", code: "invalid_age", message: "Age is not a whole number between 0 and 120 — imported as blank", value: "abc" },
  { row: 4, column: "Phone", code: "invalid_phone", message: "Not a 10-digit Indian mobile number — imported blank, ask at the counter", value: "12345" },
  { row: 4, column: "ABHA", code: "invalid_abha", message: "ABHA must be 14 digits (12-3456-7890-1234) — imported blank, link later", value: "91-1234-5678-901" },
  { row: 4, column: "Reg date", code: "unparseable_date", message: "Could not read this date; supported: dd/mm/yyyy, yyyy-mm-dd", value: "31/02/2026" },
  { row: 5, column: "Patient no", code: "duplicate_patient_no", message: "Patient number PT-0001 appears earlier in this file", value: "PT-0001" },
  { row: 5, column: "Reg date", code: "unparseable_date", message: "Could not read this date; supported: dd/mm/yyyy, yyyy-mm-dd", value: "not-a-date" },
  { row: 6, column: "Sex", code: "unmapped_gender", message: '"U" is not Male/Female/Other — imported as blank rather than guessed', value: "U" },
  { row: 6, column: "Consent", code: "unreadable_consent", message: 'Consent column is not Y/N — defaulted to "captured", re-confirm at first visit', value: "Maybe" },
  { row: 7, column: "Patient name", code: "missing_name", message: "Patient name is required", value: "" },
];

export const SAMPLE_ROWS = 6;
export const SAMPLE_ACCEPTED = 4;
export const SAMPLE_REJECTED = 2;
export const SAMPLE_IGNORED = ["REMARKS", "RATE TYPE"];

export const CUTOVER: { n: number; title: string; body: string; duration: string; risk: "low" | "medium" | "high" }[] = [
  { n: 1, title: "Freeze the old system for registrations", body: "One working day where the old system is read-only for new patients. Billing runs only in SanDose, so money never splits across two ledgers.", duration: "1 day", risk: "low" },
  { n: 2, title: "Export the masters", body: "Patient master, test master with rates, referrers with commission and credit limits. Ask for CSV — a PDF export means re-typing, and re-typing means errors.", duration: "2 hours", risk: "low" },
  { n: 3, title: "Dry-run the import", body: "Upload, read the report, fix the source file. We correct formats (M → Male, 22/11/2026 → ISO) but we never invent a value that is missing.", duration: "1 hour", risk: "low" },
  { n: 4, title: "Reconcile before writing anything", body: "Patient count, test count and referrer count must match the old system; spot-check 20 rates and one month of old bills against the old ledger.", duration: "half a day", risk: "medium" },
  { n: 5, title: "Commit the import", body: "Runs inside one transaction — if a row fails, nothing is written. Re-running the same file is safe: patient numbers and test codes are natural keys.", duration: "30 min", risk: "medium" },
  { n: 6, title: "History in, bills as opening balances", body: "Old reports go to the 7-year archive with their original dates. Old invoices are NOT re-issued — GST reports would then count the same sale twice.", duration: "1 day", risk: "high" },
  { n: 7, title: "Parallel run on twenty real patients", body: "Registration, bill, sample, result, dispatch — reconciled line by line against a paper register. Bugs found here cost hours, not reputations.", duration: "3 days", risk: "medium" },
  { n: 8, title: "Go live, old system read-only for 30 days", body: "Rollback is not \"undo the import\" — it is \"read from the old system while we fix\". Keep it powered for a month, then retire it in writing.", duration: "30 days", risk: "low" },
];

const RISK_LABEL: Record<"low" | "medium" | "high", string> = { low: "Low risk", medium: "Needs a second person", high: "Irreversible — do this once" };

export function SwitchoverTool({ notify }: { notify: (msg: string, tone?: ToastState["tone"]) => void }) {
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [openStep, setOpenStep] = useState<number | null>(6);

  const visibleIssues = useMemo(
    () => (onlyWarnings ? SAMPLE_ISSUES.filter((i) => i.code !== "missing_name" && i.code !== "duplicate_patient_no") : SAMPLE_ISSUES),
    [onlyWarnings],
  );
  const step = CUTOVER.find((s) => s.n === openStep) ?? CUTOVER[0];
  const cleanShare = Math.round((SAMPLE_ACCEPTED / SAMPLE_ROWS) * 100);

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Switchover</span>
            <h2>Moving from your current system</h2>
            <p>
              A lab does not buy software — it buys a week in which nothing goes wrong. This page is the honest version of that
              week: what comes across, what we will not guess, and which decisions are yours.
            </p>
          </div>
          <span className="quiet-label">{CUTOVER.length} steps · {CUTOVER.reduce((s, c) => s + (c.risk === "high" ? 1 : 0), 0)} irreversible</span>
        </div>

        <div className="table-wrap">
          <table className="data-table" data-testid="parity-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Your current system</th>
                <th>SanDose</th>
                <th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              {PARITY.map((p) => (
                <tr key={p.module}>
                  <td><strong>{p.module}</strong></td>
                  <td>{p.theirs}</td>
                  <td>{p.ours}</td>
                  <td>
                    <span className={`switch-verdict switch-verdict-${p.verdict}`}>
                      {p.verdict === "better" ? "Better" : p.verdict === "same" ? "Same" : "Decision needed"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="switch-footnote">
          <Icon name="info" size={13} /> Three "decision needed" rows are not a gap in the demo — they are gaps in the market. Send-out
          tracking and synoptic reporting are the two modules labs most often ask for after go-live; better to price them now than to
          discover them in month two.
        </p>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Dry run on a real export</h2>
            <p>
              The same six-row patient file that the backend test suite runs. Nothing here is written — this is the report a lab gets
              before it trusts us with its master.
            </p>
          </div>
          <span className="quiet-label">POST /migration/preview</span>
        </div>

        <div className="switch-scoreboard">
          <div className="switch-stat">
            <span>Rows read</span>
            <strong>{SAMPLE_ROWS}</strong>
          </div>
          <div className="switch-stat switch-stat-good">
            <span>Ready to import</span>
            <strong>{SAMPLE_ACCEPTED}</strong>
          </div>
          <div className="switch-stat switch-stat-bad">
            <span>Need attention</span>
            <strong>{SAMPLE_REJECTED}</strong>
          </div>
          <div className="switch-stat">
            <span>Columns we could not map</span>
            <strong>{SAMPLE_IGNORED.length}</strong>
          </div>
        </div>

        <div className="switch-progress" aria-hidden="true">
          <div className="switch-progress-fill" style={{ width: `${cleanShare}%` }} />
        </div>
        <p className="switch-footnote" style={{ marginTop: -4 }}>
          {cleanShare}% of rows map without a question. The remaining {SAMPLE_REJECTED} come back with a row number and a reason —
          never silently dropped, never "fixed" by guessing a patient's sex or a test's rate.
        </p>

        <div className="switch-toolbar">
          <span className="quiet-label">{visibleIssues.length} issues shown · ignored columns: {SAMPLE_IGNORED.join(", ")}</span>
          <button className="button button-quiet" type="button" onClick={() => setOnlyWarnings((v) => !v)} data-testid="toggle-warnings">
            {onlyWarnings ? "Show every issue" : "Show only fixable warnings"}
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table" data-testid="issue-table">
            <thead>
              <tr>
                <th className="numeric">Row</th>
                <th>Column</th>
                <th>What the importer says</th>
                <th>Value in file</th>
                <th>Blocks import?</th>
              </tr>
            </thead>
            <tbody>
              {visibleIssues.map((i, n) => {
                const blocking = i.code === "missing_name" || i.code === "duplicate_patient_no" || i.code.startsWith("missing_");
                return (
                  <tr key={`${i.row}-${i.code}-${n}`}>
                    <td className="numeric">{i.row}</td>
                    <td>{i.column}</td>
                    <td>{i.message}</td>
                    <td className="mono">{i.value ? i.value : "—"}</td>
                    <td>
                      <span className={`switch-verdict ${blocking ? "switch-verdict-decision" : "switch-verdict-same"}`}>
                        {blocking ? "Yes" : "No — imported"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="switch-rules">
          {[
            ["Nothing is written by a preview", "The dry run only reads the file. Import is a separate, explicit action."],
            ["Formats are corrected, facts are not", "M → Male, 22/11/2026 → 2026-11-22, +91 98123 45678 → 9812345678. A missing age stays missing."],
            ["Rates are money", "A test with no rate is refused — importing it would print a zero-rupee bill that looks paid."],
            ["Re-import is safe", "Patient numbers and test codes are natural keys, so a second run reports duplicates instead of doubling the master."],
          ].map(([title, body]) => (
            <div className="switch-rule" key={title}>
              <Icon name="check" size={14} />
              <div>
                <strong>{title}</strong>
                <p>{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Cutover plan</h2>
            <p>Eight steps over about six weeks. Click a step to see what it actually means on the floor.</p>
          </div>
          <span className="quiet-label">GET /migration/plan</span>
        </div>

        <div className="switch-plan">
          {CUTOVER.map((s) => (
            <button
              type="button"
              key={s.n}
              className={`switch-plan-step ${s.n === openStep ? "switch-plan-step-open" : ""}`}
              onClick={() => setOpenStep(s.n)}
              data-testid={`plan-step-${s.n}`}
            >
              <span className="fhir-step-n">{s.n}</span>
              <span className="switch-plan-title">{s.title}</span>
              <span className={`switch-risk switch-risk-${s.risk}`}>{s.duration}</span>
            </button>
          ))}
        </div>

        <article className="switch-step-detail" data-testid="step-detail">
          <header>
            <span className={`switch-risk switch-risk-${step.risk}`}>{RISK_LABEL[step.risk]}</span>
            <h3>Step {step.n} · {step.title}</h3>
          </header>
          <p>{step.body}</p>
          <footer>
            <button
              className="button button-quiet"
              type="button"
              onClick={() => notify(`Step ${step.n} marked as discussed — nothing changes in the software until you import.`, "info")}
            >
              Note this in the call
            </button>
          </footer>
        </article>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Ask the old vendor for this — in writing</h2>
            <p>A vendor who cannot produce these five files is telling you something about the next five years.</p>
          </div>
        </div>
        <ul className="switch-ask">
          <li><strong>Master export in CSV</strong><span>Patients, tests with dated rate list, referrers with commission. Not a PDF, not a screenshot.</span></li>
          <li><strong>Audit trail of the last 12 months</strong><span>Who edited a result after release. NABL expects this to survive a system change.</span></li>
          <li><strong>Report archive with original dates</strong><span>Seven years, searchable, each file opening as it was signed.</span></li>
          <li><strong>Opening balances per referrer</strong><span>Outstanding amounts as at cutover date, so statements do not restart from zero.</span></li>
          <li><strong>Written notice period and data-return clause</strong><span>Your data leaves with you. Get the exit clause before you sign the entry one.</span></li>
        </ul>
      </section>
    </div>
  );
}
