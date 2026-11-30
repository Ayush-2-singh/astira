/**
 * Dual-entity billing — hospital and pathology as separate legal entities.
 *
 * The real-world situation this models (extremely common in India):
 *
 *   A hospital rents space to a pathology lab that is a *different company* —
 *   different GSTIN, sometimes a different state. The front desk collects for
 *   both. A patient coming for a blood test never touches the hospital's books,
 *   and a hospital inpatient's blood test is still the lab's revenue.
 *
 * Consequences that must be enforced in software, not by staff discipline:
 *
 *  1. **One GSTIN per invoice.** Merging a hospital charge and a lab charge onto
 *     one bill is a defective tax invoice — the recipient's ITC gets questioned
 *     and the supplier cannot be reversed. So a bill belongs to exactly one
 *     entity, and a line that belongs to another entity is *rejected*, not
 *     silently re-homed.
 *  2. **Separate number series per entity per financial year.** `HSP/2026-27/000231`
 *     and `PATH/2026-27/001482` must never interleave; audits read one series.
 *  3. **Different tax treatment.** Healthcare services by a clinical
 *     establishment are exempt (Notification 12/2017, Sl. 74), while pathology
 *     billed to a corporate/franchise is taxable at 5% (SAC 999312). An exempt
 *     bill still prints GSTIN and a zero rate with the exemption reason.
 *  4. **Collection on behalf of another entity.** When the hospital cashier takes
 *     the lab's money, that is not hospital revenue: it is a payable from the
 *     hospital to the lab, cleared through a settlement entry. Netting it away
 *     silently is how partners stop trusting each other.
 *
 * Everything in this file is pure so the rules can be checked without a database.
 */
import { computeGst, round2, type GstBreakup } from '../common/gst';

export type EntityType = 'HOSPITAL' | 'PATHOLOGY';

export type BillingEntityConfig = {
  code: string;
  name: string;
  legalName: string;
  type: EntityType;
  /** 15-character GSTIN, or null when unregistered (rare, but legal below threshold). */
  gstin?: string | null;
  /** Two-digit GST state code of the supplier. */
  stateCode: string;
  /** Invoice series prefix, e.g. HSP / PATH. */
  invoicePrefix: string;
  /** Exempt supply: healthcare by a clinical establishment. */
  exempt: boolean;
  /** Applied only when not exempt. */
  gstRate: number;
  defaultSacCode: string;
};

export const GSTIN_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[Z]{1}[0-9A-Z]{1}$/;

/**
 * GSTIN's 15th character is a check digit: base-36 values of the first 14
 * characters, alternating weights 1 and 2, summed, then (36 − sum mod 36) mod 36.
 * A transposed PAN digit fails here instead of failing at the GST portal.
 */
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

export function isValidGstin(gstin: string): boolean {
  const value = gstin.trim().toUpperCase();
  if (!GSTIN_SHAPE.test(value)) return false;
  return gstinCheckDigit(value.slice(0, 14)) === value[14];
}

export function gstinStateCode(gstin: string): string {
  return gstin.trim().slice(0, 2);
}

/** Indian financial year label, e.g. 2026-11-22 → "2026-27" (April–March). */
export function financialYear(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** `PATH/2026-27/001482` — prefix, FY, 6-digit sequence. */
export function formatBillNo(prefix: string, fy: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('sequence must be a positive integer');
  return `${prefix}/${fy}/${String(sequence).padStart(6, '0')}`;
}

/** `PATH/RCPT/2026-27/000915` — receipts carry their own series. */
export function formatReceiptNo(prefix: string, fy: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('sequence must be a positive integer');
  return `${prefix}/RCPT/${fy}/${String(sequence).padStart(6, '0')}`;
}

export function parseSequence(no: string): number {
  const tail = no.slice(no.lastIndexOf('/') + 1);
  const value = Number(tail);
  return Number.isFinite(value) ? value : 0;
}

export type TaxTreatment = {
  exempt: boolean;
  rate: number;
  label: string;
  /** Printed on the bill — "Exempt (Notification 12/2017, Sl. 74)" and similar. */
  reason: string;
  gstin: string | null;
  stateCode: string;
};

export function taxTreatment(entity: BillingEntityConfig): TaxTreatment {
  if (entity.exempt) {
    return {
      exempt: true,
      rate: 0,
      label: 'Exempt',
      reason: 'Healthcare services by a clinical establishment — Notification 12/2017, Sl. 74',
      gstin: entity.gstin ?? null,
      stateCode: entity.stateCode,
    };
  }
  return {
    exempt: false,
    rate: entity.gstRate,
    label: `GST ${entity.gstRate}%`,
    reason: `Taxable supply — SAC ${entity.defaultSacCode}`,
    gstin: entity.gstin ?? null,
    stateCode: entity.stateCode,
  };
}

export type BillTax = GstBreakup & {
  exempt: boolean;
  reason: string;
  gstin: string | null;
  grandTotal: number;
  roundOff: number;
};

/**
 * Tax for a whole bill. Exempt entities produce a zero-tax, zero-GST bill that
 * still carries the GSTIN and the exemption wording; taxable entities split
 * CGST/SGST or IGST by the *patient's* place of supply (state of the recipient
 * for a registered person, otherwise the address on record).
 */
export function computeBillTax(
  entity: BillingEntityConfig,
  taxable: number,
  placeOfSupply: string,
): BillTax {
  const treatment = taxTreatment(entity);
  if (treatment.exempt) {
    const base = round2(taxable);
    const grandTotal = Math.round(base);
    return {
      taxable: base,
      rate: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      tax: 0,
      total: base,
      supplyType: entity.stateCode === placeOfSupply ? 'intra-state' : 'inter-state',
      exempt: true,
      reason: treatment.reason,
      gstin: treatment.gstin,
      grandTotal,
      roundOff: round2(grandTotal - base),
    };
  }

  const gst = computeGst(taxable, treatment.rate, entity.stateCode, placeOfSupply);
  const grandTotal = Math.round(gst.total);
  return {
    ...gst,
    exempt: false,
    reason: treatment.reason,
    gstin: treatment.gstin,
    grandTotal,
    roundOff: round2(grandTotal - gst.total),
  };
}

export type BillLineInput = {
  description: string;
  amount: number;
  /** Which entity owns this service — HSP for a consultation, PATH for a test. */
  entityCode: string;
};

/**
 * The guard that stops a two-GSTIN invoice from ever being created. Returns the
 * offending lines so the caller can tell the user exactly which ones to move to
 * a separate bill.
 */
export function offendingLines(lines: BillLineInput[], entityCode: string): BillLineInput[] {
  return lines.filter((l) => l.entityCode !== entityCode);
}

export function entityTrain(entities: BillingEntityConfig[]) {
  return entities.map((e) => ({
    ...e,
    ...taxTreatment(e),
    gstinValid: e.gstin ? isValidGstin(e.gstin) : null,
  }));
}

export type EntityValidation = { ok: boolean; errors: string[]; warnings: string[] };

export function validateEntity(input: Partial<BillingEntityConfig> & { existingPrefixes?: string[] }): EntityValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.code?.trim()) errors.push('Entity code is required');
  else if (!/^[A-Z0-9_-]{2,12}$/.test(input.code.trim().toUpperCase())) {
    errors.push('Entity code must be 2–12 characters: A–Z, 0–9, dash or underscore');
  }

  if (!input.legalName?.trim()) errors.push('Legal name is required — it is printed on the tax invoice');

  if (input.type !== 'HOSPITAL' && input.type !== 'PATHOLOGY') {
    errors.push('Entity type must be HOSPITAL or PATHOLOGY');
  }

  const prefix = input.invoicePrefix?.trim().toUpperCase();
  if (!prefix) errors.push('Invoice prefix is required');
  else if (!/^[A-Z][A-Z0-9]{1,5}$/.test(prefix)) errors.push('Invoice prefix must be 2–6 characters, starting with a letter');
  else if (input.existingPrefixes?.includes(prefix)) errors.push(`Invoice prefix ${prefix} is already used by another entity`);

  const stateCode = input.stateCode?.trim();
  if (!stateCode || !/^[0-9]{2}$/.test(stateCode)) errors.push('State code must be two digits (e.g. 36 for Telangana)');

  if (input.gstin) {
    if (!isValidGstin(input.gstin)) {
      errors.push('GSTIN fails its own checksum — re-check the 15 characters before saving');
    } else if (stateCode && gstinStateCode(input.gstin) !== stateCode) {
      errors.push(`GSTIN state code ${gstinStateCode(input.gstin)} does not match the entity state ${stateCode}`);
    }
  } else {
    warnings.push('No GSTIN: bills from this entity will print as unregistered supply');
  }

  if (input.exempt && (input.gstRate ?? 0) > 0) {
    warnings.push('Entity is marked exempt; the configured GST rate will be ignored on bills');
  }
  if (!input.exempt && !(input.gstRate! >= 0)) {
    errors.push('A taxable entity needs a GST rate (0 is allowed)');
  }

  return { ok: errors.length === 0, errors, warnings };
}

export type SettlementRow = {
  /** Entity that took the money (usually the hospital front desk). */
  collectorEntityCode: string;
  /** Entity the money legally belongs to. */
  beneficiaryEntityCode: string;
  collected: number;
  remitted: number;
};

export type SettlementPosition = {
  collectorEntityCode: string;
  beneficiaryEntityCode: string;
  collected: number;
  remitted: number;
  outstanding: number;
  direction: string;
};

/** Inter-entity position: what the collector still owes the beneficiary. */
export function settlementPositions(rows: SettlementRow[]): SettlementPosition[] {
  const key = (r: SettlementRow) => `${r.collectorEntityCode}>${r.beneficiaryEntityCode}`;
  const map = new Map<string, SettlementPosition>();

  for (const row of rows) {
    if (row.collectorEntityCode === row.beneficiaryEntityCode) continue; // own collection, not inter-entity
    const k = key(row);
    const entry =
      map.get(k) ??
      {
        collectorEntityCode: row.collectorEntityCode,
        beneficiaryEntityCode: row.beneficiaryEntityCode,
        collected: 0,
        remitted: 0,
        outstanding: 0,
        direction: `${row.collectorEntityCode} owes ${row.beneficiaryEntityCode}`,
      };
    entry.collected = round2(entry.collected + row.collected);
    entry.remitted = round2(entry.remitted + row.remitted);
    entry.outstanding = round2(entry.collected - entry.remitted);
    map.set(k, entry);
  }

  return [...map.values()].sort((a, b) => b.outstanding - a.outstanding);
}

/** Split a multi-entity visit into the bills that would actually be raised. */
export function planBills(lines: BillLineInput[], entities: BillingEntityConfig[]) {
  const byEntity = new Map<string, number>();
  for (const line of lines) {
    byEntity.set(line.entityCode, round2((byEntity.get(line.entityCode) ?? 0) + line.amount));
  }
  return entities
    .filter((e) => byEntity.has(e.code))
    .map((e) => ({
      entityCode: e.code,
      entityName: e.name,
      lines: lines.filter((l) => l.entityCode === e.code),
      taxable: byEntity.get(e.code) ?? 0,
      exempt: e.exempt,
    }));
}
