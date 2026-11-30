import { useMemo, useState } from "react";
import { Icon, StatusBadge } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { mockBillingEntities, mockEntityBills } from "@/lib/mockData";
import type { BillingEntityRecord, EntityBill, ToastState } from "@/lib/types";

/**
 * Billing entity master.
 *
 * An entity is a legal identity, not a department: its GSTIN decides the tax
 * treatment and its prefix decides the invoice series. The GSTIN check digit is
 * validated here (same base-36 algorithm as the backend) because a wrong PAN
 * digit is discovered by the GST portal weeks later, in filing season.
 */

const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function gstinCheckDigit(first14: string): string | null {
  if (first14.length !== 14) return null;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = GSTIN_ALPHABET.indexOf(first14[i]);
    if (value < 0) return null;
    sum += value * (i % 2 === 0 ? 1 : 2);
  }
  return GSTIN_ALPHABET[(36 - (sum % 36)) % 36];
}

export function gstinStatus(gstin: string): "valid" | "checksum" | "shape" | "empty" {
  const value = gstin.trim().toUpperCase();
  if (!value) return "empty";
  if (!GSTIN_SHAPE.test(value)) return "shape";
  return gstinCheckDigit(value.slice(0, 14)) === value[14] ? "valid" : "checksum";
}

export function BillingEntitiesTool({
  notify,
}: {
  notify: (msg: string, tone?: ToastState["tone"]) => void;
}) {
  const [entities, setEntities] = useState<BillingEntityRecord[]>(mockBillingEntities as BillingEntityRecord[]);
  const bills = mockEntityBills as EntityBill[];

  const [draft, setDraft] = useState({
    code: "",
    name: "",
    legalName: "",
    type: "PATHOLOGY" as "HOSPITAL" | "PATHOLOGY",
    gstin: "",
    stateCode: "36",
    invoicePrefix: "",
    exempt: false,
    gstRate: 5,
  });

  // Do not shout at an untouched form: validation appears once the user edits.
  const [dirty, setDirty] = useState(false);
  const update = (patch: Partial<typeof draft>) => {
    setDirty(true);
    setDraft((cur) => ({ ...cur, ...patch }));
  };

  const status = gstinStatus(draft.gstin);
  const validation = useMemo(() => {
    const errors: string[] = [];
    if (!/^[A-Z0-9_-]{2,12}$/.test(draft.code.trim().toUpperCase())) errors.push("Code must be 2–12 characters (A–Z, 0–9, - or _)");
    if (!draft.legalName.trim()) errors.push("Legal name is required — it prints on the invoice");
    if (!/^[A-Za-z][A-Za-z0-9]{1,5}$/.test(draft.invoicePrefix.trim())) errors.push("Prefix must be 2–6 characters starting with a letter");
    else if (entities.some((e) => e.invoicePrefix === draft.invoicePrefix.trim().toUpperCase()))
      errors.push(`Prefix ${draft.invoicePrefix.trim().toUpperCase()} is already used`);
    if (draft.gstin.trim() && status !== "valid") {
      errors.push(
        status === "checksum"
          ? "GSTIN fails its checksum — re-check the PAN characters"
          : "GSTIN must be 15 characters: 2 state + 5 letters + 4 digits + letter + entity + Z + check",
      );
    }
    if (draft.gstin.trim() && status === "valid" && draft.gstin.trim().slice(0, 2) !== draft.stateCode) {
      errors.push(`GSTIN state ${draft.gstin.trim().slice(0, 2)} does not match the entity state ${draft.stateCode}`);
    }
    return errors;
  }, [draft, entities, status]);

  const addEntity = () => {
    if (validation.length) {
      notify(validation[0], "error");
      return;
    }
    const entity: BillingEntityRecord = {
      id: `ent-${Date.now()}`,
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim() || draft.legalName.trim(),
      legalName: draft.legalName.trim(),
      type: draft.type,
      gstin: draft.gstin.trim().toUpperCase() || null,
      stateCode: draft.stateCode,
      invoicePrefix: draft.invoicePrefix.trim().toUpperCase(),
      exempt: draft.exempt,
      gstRate: draft.exempt ? 0 : draft.gstRate,
      defaultSacCode: "999312",
      isActive: true,
    };
    setEntities((cur) => [...cur, entity]);
    notify(`${entity.name} added — ${entity.invoicePrefix} series, ${entity.exempt ? "exempt" : `GST ${entity.gstRate}%`}.`, "success");
    setDraft({ code: "", name: "", legalName: "", type: "PATHOLOGY", gstin: "", stateCode: "36", invoicePrefix: "", exempt: false, gstRate: 5 });
    setDirty(false);
  };

  const toggleActive = (code: string) => {
    setEntities((cur) => cur.map((e) => (e.code === code ? { ...e, isActive: !e.isActive } : e)));
    notify(`${code} ${entities.find((e) => e.code === code)?.isActive ? "deactivated" : "reactivated"}.`, "info");
  };

  const nextNumber = (entity: BillingEntityRecord) => {
    const prefix = `${entity.invoicePrefix}/2026-27/`;
    const seqs = bills
      .filter((b) => b.billNo.startsWith(prefix))
      .map((b) => Number(b.billNo.slice(prefix.length)))
      .filter((n) => Number.isFinite(n));
    return `${prefix}${String((seqs.length ? Math.max(...seqs) : 0) + 1).padStart(6, "0")}`;
  };

  return (
    <div className="tool-stack">
      <section className="results-panel">
        <div className="results-heading">
          <div>
            <span className="overline">Master</span>
            <h2>Billing entities</h2>
            <p>
              Each row is a separate legal identity. Bills, receipts and tax treatment all hang off the entity — never off
              the building they share.
            </p>
          </div>
          <span className="quiet-label">{entities.filter((e) => e.isActive).length} active</span>
        </div>

        <div className="entity-cards">
          {entities.map((e) => {
            const entityBills = bills.filter((b) => b.entityCode === e.code);
            const billed = entityBills.reduce((s, b) => s + b.grandTotal, 0);
            return (
              <article className="entity-card" key={e.id} data-testid={`entity-${e.code}`}>
                <header>
                  <span className="entity-tab-code">{e.invoicePrefix}</span>
                  <div>
                    <strong>{e.name}</strong>
                    <small>{e.legalName}</small>
                  </div>
                  <StatusBadge status={e.isActive ? "Active" : "Inactive"} />
                </header>

                <dl className="entity-facts">
                  <div><dt>Type</dt><dd>{e.type}</dd></div>
                  <div><dt>GSTIN</dt><dd className="mono">{e.gstin ?? "Unregistered"}</dd></div>
                  <div><dt>State</dt><dd>{e.stateCode}</dd></div>
                  <div>
                    <dt>Treatment</dt>
                    <dd>{e.exempt ? "Exempt (healthcare)" : `GST ${e.gstRate}% · SAC ${e.defaultSacCode}`}</dd>
                  </div>
                  <div><dt>Next bill</dt><dd className="mono">{nextNumber(e)}</dd></div>
                  <div><dt>Billed</dt><dd>{formatCurrency(billed)} · {entityBills.length} bills</dd></div>
                </dl>

                {e.gstin && (
                  <p className="entity-gstin-note">
                    <Icon name="check" size={13} /> GSTIN check digit verified ({gstinStateCodeLabel(e.gstin)})
                  </p>
                )}

                <footer>
                  <button className="button button-quiet" type="button" onClick={() => toggleActive(e.code)}>
                    {e.isActive ? "Deactivate" : "Reactivate"}
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      </section>

      <section className="results-panel">
        <div className="results-heading">
          <div>
            <h2>Add an entity</h2>
            <p>A third entity (a franchise lab, a second company) gets its own GSTIN and its own series.</p>
          </div>
        </div>

        <div className="filter-grid filter-grid-4" style={{ padding: "12px 16px" }}>
          <label className="field">
            <span>Code</span>
            <input className="control" placeholder="e.g. FRN" value={draft.code} onChange={(e) => update({ code: e.target.value })} />
          </label>
          <label className="field">
            <span>Display name</span>
            <input className="control" placeholder="Lapetos Franchise — Banjara" value={draft.name} onChange={(e) => update({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>Legal name</span>
            <input className="control" placeholder="Lapetos Franchise Pvt Ltd" value={draft.legalName} onChange={(e) => update({ legalName: e.target.value })} />
          </label>
          <label className="field">
            <span>Invoice prefix</span>
            <input className="control" placeholder="FRN" value={draft.invoicePrefix} onChange={(e) => update({ invoicePrefix: e.target.value })} />
          </label>
          <label className="field">
            <span>Type</span>
            <select className="control" value={draft.type} onChange={(e) => update({ type: e.target.value as "HOSPITAL" | "PATHOLOGY" })}>
              <option value="PATHOLOGY">Pathology (taxable)</option>
              <option value="HOSPITAL">Hospital (exempt)</option>
            </select>
          </label>
          <label className="field">
            <span>GSTIN (validated on the check digit)</span>
            <input
              className="control"
              placeholder="27AABCP4567N1ZX"
              value={draft.gstin}
              onChange={(e) => update({ gstin: e.target.value.toUpperCase() })}
              aria-invalid={status === "checksum" || status === "shape"}
            />
          </label>
          <label className="field">
            <span>State code</span>
            <input className="control" value={draft.stateCode} onChange={(e) => update({ stateCode: e.target.value })} />
          </label>
          <label className="field">
            <span>GST rate (%)</span>
            <input className="control" type="number" min={0} max={28} value={draft.gstRate} disabled={draft.exempt} onChange={(e) => update({ gstRate: Number(e.target.value) })} />
          </label>
        </div>

        <div className="filter-footer">
          <span className="helper-copy" data-testid="gstin-status">
            <Icon name={status === "valid" ? "check" : "info"} size={14} />{" "}
            {status === "empty"
              ? "No GSTIN entered — the entity will bill as unregistered supply."
              : status === "valid"
                ? `GSTIN valid — check digit ${draft.gstin.trim().slice(-1)} matches.`
                : status === "checksum"
                  ? "GSTIN checksum failed — the check digit does not match the first 14 characters."
                  : "GSTIN format is wrong — expected 2 state + 5 letters + 4 digits + letter + entity + Z + check."}
          </span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label className="entity-toggle">
              <input type="checkbox" checked={draft.exempt} onChange={(e) => update({ exempt: e.target.checked })} />
              Exempt supply
            </label>
            <button className="button button-primary" type="button" onClick={addEntity} disabled={validation.length > 0}>
              <Icon name="plus" size={16} /> Add entity
            </button>
          </div>
        </div>
        {dirty && validation.length > 0 && (
          <ul className="validation-list" data-testid="entity-errors">
            {validation.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function gstinStateCodeLabel(gstin: string) {
  const names: Record<string, string> = { "36": "Telangana", "27": "Maharashtra", "29": "Karnataka", "09": "Uttar Pradesh" };
  return names[gstin.slice(0, 2)] ?? `state ${gstin.slice(0, 2)}`;
}
