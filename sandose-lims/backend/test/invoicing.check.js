/**
 * Franchise invoicing checks — GST split, numbering, rounding, TDS, PDF.
 *
 * A wrong paisa here goes on a GST return, so every branch is asserted on both
 * sides: intra-state must have zero IGST, inter-state must have zero CGST/SGST,
 * and the printed total must equal the sum of the lines to the rupee.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const path = BACKEND_ROOT + '/dist/invoicing';
const {
  financialYear,
  formatInvoiceNo,
  computeGst,
  buildLines,
  totalInvoice,
  settlement,
  dueDate,
  ageingBucket,
  validateInvoiceRequest,
  round2,
} = require(`${path}/franchise-invoice.js`);
const { amountInWords, franchiseInvoicePdfBuffer } = require(`${path}/franchise-invoice-pdf.js`);

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── Financial year (Indian April–March) ──
check('FY of 2026-04-01 is 2026-27', financialYear(new Date('2026-04-01')) === '2026-27', financialYear(new Date('2026-04-01')));
check('FY of 2026-03-31 is 2025-26', financialYear(new Date('2026-03-31')) === '2025-26', financialYear(new Date('2026-03-31')));
check('FY of 2027-01-15 is 2026-27', financialYear(new Date('2027-01-15')) === '2026-27', financialYear(new Date('2027-01-15')));

// ── Invoice numbering ──
check('invoice number is zero padded', formatInvoiceNo('2026-27', '13817', 7) === 'FI/2026-27/13817/0007', formatInvoiceNo('2026-27', '13817', 7));
check('sequence 1234 keeps all digits', formatInvoiceNo('2026-27', '13817', 1234) === 'FI/2026-27/13817/1234');
let threw = false;
try { formatInvoiceNo('2026-27', '13817', 0); } catch { threw = true; }
check('sequence 0 is rejected', threw);

// ── GST: intra-state ──
{
  const g = computeGst(1000, 5, '36', '36');
  check('intra-state → CGST 25 / SGST 25', g.cgst === 25 && g.sgst === 25, `${g.cgst}/${g.sgst}`);
  check('intra-state → IGST is zero', g.igst === 0, String(g.igst));
  check('intra-state total = 1050', g.total === 1050, String(g.total));
  check('intra-state labelled', g.supplyType === 'intra-state');
}
// ── GST: inter-state ──
{
  const g = computeGst(1000, 5, '36', '27');
  check('inter-state → IGST 50', g.igst === 50, String(g.igst));
  check('inter-state → CGST and SGST are zero', g.cgst === 0 && g.sgst === 0, `${g.cgst}/${g.sgst}`);
  check('inter-state labelled', g.supplyType === 'inter-state');
}
// ── Odd paise split must still add up ──
{
  const g = computeGst(333.33, 5, '36', '36');
  check('cgst + sgst === tax on odd paise', Math.abs(g.cgst + g.sgst - g.tax) < 1e-9, `${g.cgst}+${g.sgst} vs ${g.tax}`);
  const g2 = computeGst(199.99, 12, '36', '36');
  check('cgst + sgst === tax at 12% too', Math.abs(g2.cgst + g2.sgst - g2.tax) < 1e-9, `${g2.cgst}+${g2.sgst} vs ${g2.tax}`);
}

// ── Lines + totals ──
const lines = buildLines(
  [
    { description: 'Haematology — CBC panel', quantity: 12, rate: 250 },
    { description: 'Biochemistry — Lipid profile', quantity: 8, rate: 480 },
    { description: 'Franchise service fee', quantity: 1, rate: 1500 },
  ],
  5,
  '36',
  '36',
);
check('line taxes computed per line', lines[0].cgst === 75 && lines[0].sgst === 75, `${lines[0].cgst}/${lines[0].sgst}`);
check('line total = taxable + gst', lines[1].total === Math.round((3840 + 192) * 100) / 100, String(lines[1].total));

const totals = totalInvoice(lines);
const sumLines = round2(lines.reduce((s, l) => s + l.total, 0));
check('totals reconcile with line sum', Math.abs(totals.subTotal - sumLines) < 0.011, `${totals.subTotal} vs ${sumLines}`);
check('grand total is a whole rupee', Number.isInteger(totals.grandTotal), String(totals.grandTotal));
check('grand total = subTotal + roundOff', Math.abs(totals.grandTotal - (totals.subTotal + totals.roundOff)) < 1e-9, `${totals.subTotal}+${totals.roundOff}`);
check('taxable + tax = subTotal', Math.abs(totals.taxable + totals.tax - totals.subTotal) < 1e-9, `${totals.taxable}+${totals.tax}`);
check('supplyType derived from taxes', totals.supplyType === 'intra-state', totals.supplyType);

// Inter-state invoice must never carry CGST
const interTotals = totalInvoice(buildLines([{ description: 'Panel', quantity: 2, rate: 900 }], 5, '36', '27'));
check('inter-state invoice has IGST only', interTotals.cgst === 0 && interTotals.sgst === 0 && interTotals.igst === 90, `${interTotals.cgst}/${interTotals.sgst}/${interTotals.igst}`);

// ── TDS 194H ──
{
  const s = settlement(12550);
  check('TDS @5% on commission', s.tds === 627.5, String(s.tds));
  check('net payable = gross - TDS', s.netPayable === 11922.5, String(s.netPayable));
  check('TDS section recorded', s.tdsSection === '194H');
  const zero = settlement(0);
  check('zero commission → zero TDS', zero.tds === 0 && zero.netPayable === 0);
}

// ── Due dates + ageing ──
{
  const d = dueDate(new Date('2026-11-22T00:00:00Z'), 15);
  check('due date is +15 days', d.toISOString().slice(0, 10) === '2026-12-07', d.toISOString().slice(0, 10));
  check('not yet due → Current', ageingBucket(new Date('2026-12-07'), new Date('2026-11-22')) === 'Current');
  check('10 days late → 1-30', ageingBucket(new Date('2026-11-12'), new Date('2026-11-22')) === '1-30');
  check('45 days late → 31-60', ageingBucket(new Date('2026-10-08'), new Date('2026-11-22')) === '31-60');
  check('90 days late → 60+', ageingBucket(new Date('2026-08-24'), new Date('2026-11-22')) === '60+');
}

// ── Validation ──
{
  const errs = validateInvoiceRequest({ lines: [], periodFrom: '2026-11-01', periodTo: '2026-10-01', placeOfSupply: '3' });
  check('empty lines rejected', errs.some((e) => e.includes('at least one invoice line')));
  check('reversed period rejected', errs.some((e) => e.includes('period start')));
  check('bad state code rejected', errs.some((e) => e.includes('two-digit')));
  check('valid request passes', validateInvoiceRequest({
    lines: [{ description: 'Panel', quantity: 1, rate: 100 }],
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
    placeOfSupply: '36',
  }).length === 0);
}

// ── Amount in words (printed on the invoice) ──
check('words: 1050', amountInWords(1050) === 'One Thousand Fifty Rupees Only', amountInWords(1050));
check('words: lakh grouping', amountInWords(125500) === 'One Lakh Twenty Five Thousand Five Hundred Rupees Only', amountInWords(125500));
check('words: paise', amountInWords(10.5) === 'Ten Rupees and Fifty Paise Only', amountInWords(10.5));
check('words: zero', amountInWords(0) === 'Zero Rupees Only', amountInWords(0));

// ── PDF renders ──
(async () => {
  const pdf = await franchiseInvoicePdfBuffer({
    invoiceNo: 'FI/2026-27/13817/0007',
    invoiceDate: new Date('2026-11-22T00:00:00Z'),
    dueAt: new Date('2026-12-07T00:00:00Z'),
    status: 'Issued',
    financialYear: '2026-27',
    supplier: { name: 'LAPETOS HEALTHCARE', centreCode: '13817', gstin: '36AABCL1234M1Z5', stateCode: '36' },
    recipient: { name: 'Lapetos Franchise — Banjara Hills', code: 'FR-2201', gstin: '36AACCF5678N1Z2', stateCode: '36', placeOfSupply: '36' },
    period: { from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-11-30T00:00:00Z') },
    totals,
    settlement: settlement(12550),
  });
  check('invoice PDF has a %PDF header', pdf.subarray(0, 5).toString() === '%PDF-', pdf.subarray(0, 8).toString());
  check('invoice PDF is not empty', pdf.byteLength > 3000, `${pdf.byteLength} bytes`);
  check('invoice PDF ends with EOF', pdf.subarray(-8).toString().includes('%%EOF'));

  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
})();
