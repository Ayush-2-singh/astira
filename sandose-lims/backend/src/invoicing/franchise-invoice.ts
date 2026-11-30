import { computeGst, round2, type GstBreakup } from '../common/gst';

// Re-exported so existing callers (and the check scripts) keep one import path.
export { computeGst, round2 };
export type { GstBreakup };

/**
 * B2B franchise invoicing — pure calculation layer.
 *
 * Everything that decides a rupee lives here as a plain function so it can be
 * unit-checked without a database (see backend/test/invoicing.check.js). The
 * service in invoicing.service.ts only persists and numbers.
 *
 * Rules encoded:
 *  - GST on lab services: SAC 999312, 5% default (clinical establishments are
 *    exempt under Notification 12/2017; the rate is env-configurable because
 *    franchise billing is often taxable while patient billing is not).
 *  - Intra-state supply (supplier state === place of supply) → CGST + SGST, each
 *    half the tax. Inter-state → IGST for the full amount. Never both.
 *  - Invoice totals are rounded to the nearest rupee and the delta is exposed
 *    as `roundOff`, so a printed invoice always adds up to the rupee.
 *  - Franchise commission is subject to TDS under section 194H (5%).
 */

export const SAC_CODE = '999312';
export const DEFAULT_GST_RATE = Number(process.env.GST_RATE ?? 5);
export const TDS_SECTION = '194H';
export const DEFAULT_TDS_PCT = 5;

export type FranchiseInvoiceLineInput = {
  description: string;
  /** Number of tests / reports covered by this line. */
  quantity: number;
  /** Pre-tax value of a single unit. */
  rate: number;
};

export type ComputedLine = {
  description: string;
  sacCode: string;
  quantity: number;
  rate: number;
  taxable: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
};

/** Indian financial year label for a date, e.g. 2026-11-22 → "2026-27". */
export function financialYear(date: Date): string {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1; // Jan = 1
  const start = m >= 4 ? y : y - 1;
  const end = (start + 1) % 100;
  return `${start}-${String(end).padStart(2, '0')}`;
}

/** Human invoice number: FI/<fy>/<centre code>/<zero-padded sequence>. */
export function formatInvoiceNo(fy: string, centreCode: string, sequence: number) {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('sequence must be a positive integer');
  return `FI/${fy}/${centreCode}/${String(sequence).padStart(4, '0')}`;
}

export function buildLines(
  inputs: FranchiseInvoiceLineInput[],
  rate: number,
  supplierState: string,
  placeOfSupply: string,
): ComputedLine[] {
  return inputs.map((i) => {
    const taxable = round2(i.quantity * i.rate);
    const g = computeGst(taxable, rate, supplierState, placeOfSupply);
    return {
      description: i.description,
      sacCode: SAC_CODE,
      quantity: i.quantity,
      rate: round2(i.rate),
      taxable: g.taxable,
      gstRate: rate,
      cgst: g.cgst,
      sgst: g.sgst,
      igst: g.igst,
      total: g.total,
    };
  });
}

export type InvoiceTotals = {
  lines: ComputedLine[];
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  subTotal: number;
  roundOff: number;
  grandTotal: number;
  supplyType: 'intra-state' | 'inter-state';
};

/**
 * Totals for a set of lines. Taxes are summed from the lines (never recomputed
 * on the aggregate — that is how invoice/line mismatches creep in), then the
 * grand total is rounded up or down to the whole rupee with `roundOff` showing
 * the adjustment.
 */
export function totalInvoice(lines: ComputedLine[]): InvoiceTotals {
  const taxable = round2(lines.reduce((s, l) => s + l.taxable, 0));
  const cgst = round2(lines.reduce((s, l) => s + l.cgst, 0));
  const sgst = round2(lines.reduce((s, l) => s + l.sgst, 0));
  const igst = round2(lines.reduce((s, l) => s + l.igst, 0));
  const tax = round2(cgst + sgst + igst);
  const subTotal = round2(taxable + tax);
  const grandTotal = Math.round(subTotal);
  const roundOff = round2(grandTotal - subTotal);
  return {
    lines,
    taxable,
    cgst,
    sgst,
    igst,
    tax,
    subTotal,
    roundOff,
    grandTotal,
    supplyType: igst > 0 ? 'inter-state' : 'intra-state',
  };
}

/** Commission payable to a franchise, net of 194H TDS. */
export function settlement(commissionEarned: number, tdsPct = DEFAULT_TDS_PCT) {
  const gross = round2(commissionEarned);
  const tds = round2((gross * tdsPct) / 100);
  return {
    gross,
    tdsPct,
    tdsSection: TDS_SECTION,
    tds,
    netPayable: round2(gross - tds),
  };
}

/** Payment due date — franchise terms default to 15 days. */
export function dueDate(invoiceDate: Date, creditDays = 15) {
  const d = new Date(invoiceDate.getTime());
  d.setUTCDate(d.getUTCDate() + creditDays);
  return d;
}

/** Overdue ageing bucket used by the franchise ledger screen. */
export function ageingBucket(dueAt: Date, asOf = new Date()): 'Current' | '1-30' | '31-60' | '60+' {
  const days = Math.floor((asOf.getTime() - dueAt.getTime()) / 86_400_000);
  if (days <= 0) return 'Current';
  if (days <= 30) return '1-30';
  if (days <= 60) return '31-60';
  return '60+';
}

/** Validates the inputs the API accepts, so a bad request fails before numbering. */
export function validateInvoiceRequest(req: {
  lines?: FranchiseInvoiceLineInput[];
  periodFrom?: string;
  periodTo?: string;
  placeOfSupply?: string;
}) {
  const errors: string[] = [];
  if (!req.lines?.length) errors.push('at least one invoice line is required');
  for (const [i, l] of (req.lines ?? []).entries()) {
    if (!l.description?.trim()) errors.push(`line ${i + 1}: description is required`);
    if (!(l.quantity > 0)) errors.push(`line ${i + 1}: quantity must be greater than zero`);
    if (!(l.rate >= 0)) errors.push(`line ${i + 1}: rate cannot be negative`);
  }
  if (!req.periodFrom || !req.periodTo) errors.push('billing period is required');
  if (req.periodFrom && req.periodTo && new Date(req.periodFrom) > new Date(req.periodTo)) {
    errors.push('period start must be on or before period end');
  }
  if (req.placeOfSupply && !/^\d{2}$/.test(req.placeOfSupply)) {
    errors.push('place of supply must be a two-digit GST state code');
  }
  return errors;
}
