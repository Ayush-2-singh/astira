/**
 * GST arithmetic shared by every billing path in the system.
 *
 * Two invoicing flows use it: B2B franchise invoices (taxable services) and the
 * dual hospital/pathology bill entities (one exempt, one taxable). Keeping one
 * implementation means a rounding fix cannot land in one place and not the other.
 */

export type GstBreakup = {
  taxable: number;
  rate: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  total: number;
  supplyType: 'intra-state' | 'inter-state';
};

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Split GST by place of supply. Same state → CGST + SGST, each half; different
 * state → IGST for the whole amount. Half-paise is pushed onto SGST so
 * cgst + sgst === tax exactly.
 */
export function computeGst(
  taxable: number,
  rate: number,
  supplierState: string,
  placeOfSupply: string,
): GstBreakup {
  const base = round2(taxable);
  const tax = round2((base * rate) / 100);
  const intra = supplierState === placeOfSupply;
  const cgst = intra ? Math.floor((tax / 2) * 100) / 100 : 0;
  const sgst = intra ? round2(tax - cgst) : 0;
  const igst = intra ? 0 : tax;
  return {
    taxable: base,
    rate,
    cgst,
    sgst,
    igst,
    tax,
    total: round2(base + tax),
    supplyType: intra ? 'intra-state' : 'inter-state',
  };
}
