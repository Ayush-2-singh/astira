/**
 * GST invoice PDF for a franchise billing run.
 *
 * Same constraints as the patient report PDF: pdfkit straight to a stream, no
 * headless browser, no temp files — it has to render on a small container.
 * A GST invoice has mandatory fields (GSTIN pair, place of supply, SAC, tax
 * split, amount in words), so they are stated explicitly rather than assumed.
 */
import PDFDocument = require('pdfkit');
import type { InvoiceTotals } from './franchise-invoice';

const BRAND = '#7a4a2b';
const MUTED = '#6b7280';
const RULE = '#e5e7eb';

export type FranchiseInvoicePdfModel = {
  invoiceNo: string;
  invoiceDate: Date;
  dueAt: Date;
  status: string;
  financialYear: string;
  supplier: { name: string; centreCode: string; gstin?: string; stateCode: string; address?: string };
  recipient: {
    name: string;
    code: string;
    gstin?: string;
    stateCode: string;
    placeOfSupply: string;
    address?: string;
  };
  period: { from: Date; to: Date };
  totals: InvoiceTotals;
  settlement?: { gross: number; tds: number; tdsPct: number; tdsSection: string; netPayable: number };
};

/**
 * pdfkit's built-in Helvetica has no rupee glyph — printing one yields "¹" on
 * the customer's copy. Indian invoices are equally valid with the "Rs" prefix,
 * and it survives every PDF viewer, so that is what we print.
 */
const money = (n: number) =>
  `Rs ${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${n < 0 ? ' Cr' : ''}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Indian numbering: 1,23,456 — used for the amount-in-words line. */
export function amountInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const two = (n: number): string => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`);

  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);

  const chunk = (n: number): string => {
    if (n === 0) return '';
    if (n < 100) return two(n);
    if (n < 1000) return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + two(n % 100) : ''}`;
    if (n < 100000) return `${two(Math.floor(n / 1000))} Thousand${n % 1000 ? ' ' + chunk(n % 1000) : ''}`;
    if (n < 10000000) return `${two(Math.floor(n / 100000))} Lakh${n % 100000 ? ' ' + chunk(n % 100000) : ''}`;
    return `${two(Math.floor(n / 10000000))} Crore${n % 10000000 ? ' ' + chunk(n % 10000000) : ''}`;
  };

  const words = chunk(rupees) || 'Zero';
  const tail = paise ? ` and ${two(paise)} Paise` : '';
  return `${amount < 0 ? 'Minus ' : ''}${words} Rupees${tail} Only`;
}

export function buildFranchiseInvoicePdf(inv: FranchiseInvoicePdfModel): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', margin: 44 });
  const width = doc.page.width - 88;
  const right = 44 + width;

  // Header band
  doc.rect(0, 0, doc.page.width, 86).fill(BRAND);
  doc.fillColor('#ffffff').fontSize(17).font('Helvetica-Bold').text(inv.supplier.name.toUpperCase(), 44, 22);
  doc.fontSize(8).font('Helvetica').fillColor('#f3e6da');
  doc.text(
    `Centre ${inv.supplier.centreCode}${inv.supplier.address ? ` · ${inv.supplier.address}` : ''}`,
    44,
    45,
  );
  doc.text(
    `GSTIN ${inv.supplier.gstin ?? 'NOT CONFIGURED'} · State code ${inv.supplier.stateCode} · SAC 999312`,
    44,
    57,
  );
  doc.fontSize(12).font('Helvetica-Bold').fillColor('#ffffff').text('TAX INVOICE', 44, 40, {
    align: 'right',
    width,
  });
  doc.fontSize(8).font('Helvetica').fillColor('#f3e6da').text(`FY ${inv.financialYear}`, 44, 57, {
    align: 'right',
    width,
  });

  // Meta block
  let y = 104;
  doc.fillColor('#111827').fontSize(9).font('Helvetica-Bold').text('Invoice', 44, y);
  doc.font('Helvetica').fontSize(8.5);
  const metaLeft: Array<[string, string]> = [
    ['Invoice no', inv.invoiceNo],
    ['Invoice date', day(inv.invoiceDate)],
    ['Due date', day(inv.dueAt)],
    ['Status', inv.status],
  ];
  metaLeft.forEach(([k, v], i) => {
    doc.fillColor(MUTED).text(k, 44, y + 16 + i * 13);
    doc.fillColor('#111827').text(v, 130, y + 16 + i * 13);
  });

  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9).text('Billed to', 320, y);
  doc.font('Helvetica').fontSize(8.5);
  const recipientLines = [
    inv.recipient.name,
    `Franchise ${inv.recipient.code}`,
    inv.recipient.address ?? '',
    `GSTIN ${inv.recipient.gstin ?? 'UNREGISTERED'}`,
    `Place of supply ${inv.recipient.placeOfSupply} · ${inv.totals.supplyType}`,
  ].filter(Boolean);
  recipientLines.forEach((line, i) => {
    doc.fillColor(i === 0 ? '#111827' : MUTED).text(line, 320, y + 16 + i * 12, { width: right - 320 });
  });

  y += 90;
  doc.moveTo(44, y).lineTo(right, y).strokeColor(RULE).stroke();
  doc.fillColor('#111827').fontSize(8.5).font('Helvetica-Bold');
  doc.text(`Billing period ${day(inv.period.from)} to ${day(inv.period.to)}`, 44, y + 8);
  y += 28;

  // Line table
  const cols = [
    { x: 44, w: 190, label: 'Description', align: 'left' as const },
    { x: 234, w: 50, label: 'SAC', align: 'left' as const },
    { x: 284, w: 34, label: 'Qty', align: 'right' as const },
    { x: 318, w: 60, label: 'Rate', align: 'right' as const },
    { x: 378, w: 62, label: 'Taxable', align: 'right' as const },
    { x: 440, w: 55, label: 'GST', align: 'right' as const },
    { x: 495, w: 56, label: 'Amount', align: 'right' as const },
  ];

  doc.rect(44, y, width, 18).fill('#f6efe8');
  doc.fillColor(BRAND).fontSize(8).font('Helvetica-Bold');
  for (const c of cols) doc.text(c.label, c.x, y + 5, { width: c.w, align: c.align });
  y += 18;

  doc.font('Helvetica').fontSize(8).fillColor('#111827');
  for (const [idx, line] of inv.totals.lines.entries()) {
    if (y > doc.page.height - 180) {
      doc.addPage();
      y = 60;
    }
    if (idx % 2 === 1) doc.rect(44, y, width, 16).fill('#fbfaf8').fillColor('#111827');
    const gst = line.cgst + line.sgst + line.igst;
    doc.text(line.description, cols[0].x, y + 4, { width: cols[0].w, lineBreak: false });
    doc.fillColor(MUTED).text(line.sacCode, cols[1].x, y + 4, { width: cols[1].w });
    doc.fillColor('#111827');
    doc.text(String(line.quantity), cols[2].x, y + 4, { width: cols[2].w, align: 'right' });
    doc.text(money(line.rate), cols[3].x, y + 4, { width: cols[3].w, align: 'right' });
    doc.text(money(line.taxable), cols[4].x, y + 4, { width: cols[4].w, align: 'right' });
    doc.text(money(gst), cols[5].x, y + 4, { width: cols[5].w, align: 'right' });
    doc.text(money(line.total), cols[6].x, y + 4, { width: cols[6].w, align: 'right' });
    y += 16;
  }

  doc.moveTo(44, y + 2).lineTo(right, y + 2).strokeColor(RULE).stroke();
  y += 10;

  // Totals
  const t = inv.totals;
  const totalRows: Array<[string, string]> = [
    ['Taxable value', money(t.taxable)],
    ...(t.cgst ? ([['CGST', money(t.cgst)], ['SGST', money(t.sgst)]] as Array<[string, string]>) : []),
    ...(t.igst ? ([['IGST', money(t.igst)]] as Array<[string, string]>) : []),
    ['Round off', money(t.roundOff)],
  ];
  totalRows.forEach(([k, v], i) => {
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(k, 320, y + i * 13, { width: 110, align: 'right', lineBreak: false });
    doc.fillColor('#111827').text(v, 430, y + i * 13, { width: 115, align: 'right', lineBreak: false });
  });

  const grandY = y + totalRows.length * 13 + 4;
  doc.rect(330, grandY, 221, 22).fill(BRAND);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text('Invoice total', 338, grandY + 7);
  // Right-align inside the band with room to spare: a wrapped total is an
  // invoice that cannot be read at a glance.
  doc.text(money(t.grandTotal), 430, grandY + 7, { width: 115, align: 'right', lineBreak: false });

  doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(MUTED);
  doc.text(amountInWords(t.grandTotal), 44, grandY + 4, { width: 280 });

  // Commission settlement, when the invoice settles a franchise commission run
  let sy = grandY + 34;
  if (inv.settlement) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text('Commission settlement', 44, sy);
    sy += 14;
    doc.font('Helvetica').fontSize(8).fillColor(MUTED);
    const rows: Array<[string, string]> = [
      ['Commission earned', money(inv.settlement.gross)],
      [`TDS u/s ${inv.settlement.tdsSection} @ ${inv.settlement.tdsPct}%`, `- ${money(inv.settlement.tds)}`],
      ['Net payable to franchise', money(inv.settlement.netPayable)],
    ];
    rows.forEach(([k, v], i) => {
      doc.fillColor(i === 2 ? '#111827' : MUTED).text(k, 44, sy + i * 13, { width: 240 });
      doc.text(v, 290, sy + i * 13, { width: 90, align: 'right' });
    });
    sy += rows.length * 13 + 6;
  }

  doc.fontSize(7).fillColor(MUTED).font('Helvetica');
  doc.text(
    'Payment by NEFT/UPI to the account on record. Interest at 18% p.a. applies to invoices unpaid 30 days past due. ' +
      'This is a computer-generated invoice; no signature is required.',
    44,
    sy,
    { width },
  );

  doc.moveTo(44, doc.page.height - 62).lineTo(right, doc.page.height - 62).strokeColor(RULE).stroke();
  doc.fontSize(6.5).fillColor(MUTED).text(
    `${inv.supplier.name} · Centre ${inv.supplier.centreCode} · GSTIN ${inv.supplier.gstin ?? 'NOT CONFIGURED'} · ` +
      `SAC 999312 · Invoice ${inv.invoiceNo}`,
    44,
    doc.page.height - 54,
    { width, align: 'center' },
  );

  return doc;
}

/** Render to a Buffer — used when archiving the invoice copy. */
export function franchiseInvoicePdfBuffer(inv: FranchiseInvoicePdfModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = buildFranchiseInvoicePdf(inv);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
