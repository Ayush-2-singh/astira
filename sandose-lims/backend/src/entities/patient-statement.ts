/**
 * Consolidated patient statement — the document insurers ask for.
 *
 * A hospitalisation produces a hospital invoice and a pathology invoice from two
 * different companies. The claim desk wants one PDF that shows both, with each
 * supplier's GSTIN, tax treatment and totals intact — and a combined figure it
 * can put on the claim form.
 *
 * That combination is a *summary*, never an invoice: the document says so on
 * every page, because a single document carrying two GSTINs as if it were one
 * tax invoice is exactly what the dual-entity model exists to prevent.
 */
import PDFDocument = require('pdfkit');
import { round2 } from '../common/gst';

const BRAND = '#7a4a2b';
const MUTED = '#6b7280';
const RULE = '#e5e7eb';

export type StatementBill = {
  billNo: string;
  date: Date;
  lines: Array<{ description: string; amount: number }>;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
  paid: number;
  exempt: boolean;
};

export type StatementGroup = {
  entityCode: string;
  legalName: string;
  gstin: string | null;
  stateCode: string;
  exempt: boolean;
  gstRate: number;
  bills: StatementBill[];
};

export type StatementModel = {
  patientName: string;
  visitNo: string;
  generatedAt: Date;
  groups: StatementGroup[];
};

export type StatementSummary = {
  groups: Array<{
    entityCode: string;
    legalName: string;
    gstin: string | null;
    exempt: boolean;
    bills: number;
    taxable: number;
    tax: number;
    total: number;
    paid: number;
    balance: number;
  }>;
  combined: { taxable: number; tax: number; total: number; paid: number; balance: number };
  invoices: number;
  note: string;
};

const money = (n: number) =>
  `Rs ${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${n < 0 ? ' Cr' : ''}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Totals per entity plus one clearly-labelled combined figure. */
export function summariseStatement(model: StatementModel): StatementSummary {
  const groups = model.groups.map((g) => {
    const taxable = round2(g.bills.reduce((s, b) => s + b.taxable, 0));
    const tax = round2(g.bills.reduce((s, b) => s + b.cgst + b.sgst + b.igst, 0));
    const total = round2(g.bills.reduce((s, b) => s + b.total, 0));
    const paid = round2(g.bills.reduce((s, b) => s + b.paid, 0));
    return {
      entityCode: g.entityCode,
      legalName: g.legalName,
      gstin: g.gstin,
      exempt: g.exempt,
      bills: g.bills.length,
      taxable,
      tax,
      total,
      paid,
      balance: round2(total - paid),
    };
  });

  return {
    groups,
    combined: {
      taxable: round2(groups.reduce((s, g) => s + g.taxable, 0)),
      tax: round2(groups.reduce((s, g) => s + g.tax, 0)),
      total: round2(groups.reduce((s, g) => s + g.total, 0)),
      paid: round2(groups.reduce((s, g) => s + g.paid, 0)),
      balance: round2(groups.reduce((s, g) => s + g.balance, 0)),
    },
    invoices: groups.reduce((s, g) => s + g.bills, 0),
    note: 'Combined figure is a summary for the claim form. Each entity above issued its own tax invoice.',
  };
}

export function buildPatientStatementPdf(model: StatementModel): PDFKit.PDFDocument {
  const summary = summariseStatement(model);
  const doc = new PDFDocument({ size: 'A4', margin: 44 });
  const width = doc.page.width - 88;
  const right = 44 + width;

  // Header
  doc.rect(0, 0, doc.page.width, 84).fill(BRAND);
  doc.fillColor('#ffffff').fontSize(16).font('Helvetica-Bold').text('CONSOLIDATED PATIENT STATEMENT', 44, 24);
  doc.fontSize(8).font('Helvetica').fillColor('#f3e6da');
  doc.text('Issued for insurance / reimbursement purposes — summary only, not a tax invoice', 44, 46);
  doc.fontSize(8).fillColor('#f3e6da').text(`Generated ${day(model.generatedAt)}`, 44, 60);

  // Patient block
  let y = 100;
  doc.fillColor('#111827').fontSize(9).font('Helvetica-Bold').text('Patient', 44, y);
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  doc.text(model.patientName, 150, y);
  doc.fillColor('#111827').font('Helvetica-Bold').text('Visit', 330, y);
  doc.font('Helvetica').fillColor(MUTED).text(model.visitNo, 400, y);
  y += 22;
  doc.moveTo(44, y).lineTo(right, y).strokeColor(RULE).stroke();
  y += 12;

  // One block per entity — never merged.
  for (const group of model.groups) {
    if (y > doc.page.height - 200) {
      doc.addPage();
      y = 60;
    }
    const g = summary.groups.find((s) => s.entityCode === group.entityCode)!;

    doc.rect(44, y, width, 20).fill('#f6efe8');
    doc.fillColor(BRAND).font('Helvetica-Bold').fontSize(9)
      .text(`${group.legalName} (${group.entityCode})`, 50, y + 6, { lineBreak: false });
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
      .text(`GSTIN ${group.gstin ?? 'UNREGISTERED'} · ${group.exempt ? 'Exempt supply' : `GST ${group.gstRate}%`}`, 50, y + 6, {
        width: width - 12,
        align: 'right',
        lineBreak: false,
      });
    y += 26;

    for (const bill of group.bills) {
      if (y > doc.page.height - 120) {
        doc.addPage();
        y = 60;
      }
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827')
        .text(`${bill.billNo} · ${day(bill.date)}`, 50, y, { lineBreak: false });
      doc.font('Helvetica').fontSize(8.5).fillColor('#111827')
        .text(money(bill.total), 44, y, { width: width - 6, align: 'right', lineBreak: false });
      y += 13;

      doc.fontSize(7.5).font('Helvetica').fillColor(MUTED);
      for (const line of bill.lines) {
        doc.text(line.description, 58, y, { width: width - 130, lineBreak: false });
        doc.text(money(line.amount), 44, y, { width: width - 20, align: 'right', lineBreak: false });
        y += 11;
      }

      const taxLine = bill.exempt
        ? 'Exempt — Notification 12/2017, Sl. 74'
        : bill.igst > 0
          ? `IGST ${money(bill.igst)}`
          : `CGST ${money(bill.cgst)} + SGST ${money(bill.sgst)}`;
      doc.fillColor(MUTED).text(
        `Taxable ${money(bill.taxable)} · ${taxLine} · Paid ${money(bill.paid)} · Balance ${money(bill.total - bill.paid)}`,
        58,
        y,
        { width: width - 70, lineBreak: false },
      );
      y += 16;
    }

    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827')
      .text(`${group.entityCode} subtotal`, 58, y, { lineBreak: false });
    doc.text(money(g.total), 44, y, { width: width - 20, align: 'right', lineBreak: false });
    y += 20;
  }

  // Combined summary
  if (y > doc.page.height - 150) {
    doc.addPage();
    y = 60;
  }
  doc.rect(44, y, width, 88).fill('#fdfbf8').strokeColor(RULE).stroke();
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9).text('Combined summary', 56, y + 10);
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
    .text(summary.note, 56, y + 24, { width: width - 24 });

  const rows: Array<[string, string]> = [
    ['Taxable value', money(summary.combined.taxable)],
    ['GST', money(summary.combined.tax)],
    ['Statement total', money(summary.combined.total)],
    ['Paid', money(summary.combined.paid)],
    ['Balance', money(summary.combined.balance)],
  ];
  rows.forEach(([k, v], i) => {
    const col = i < 3 ? 0 : 1;
    const row = i % 3;
    const x = 56 + col * 250;
    const yy = y + 44 + row * 12;
    doc.fillColor(MUTED).text(k, x, yy, { width: 110, lineBreak: false });
    doc.fillColor('#111827').text(v, x + 112, yy, { width: 110, align: 'right', lineBreak: false });
  });
  y += 100;

  doc.fontSize(7).fillColor(MUTED).font('Helvetica').text(
    `${summary.invoices} invoice(s) across ${summary.groups.length} supplier(s). Each supplier's invoice is a separate legal document ` +
      `carrying its own GSTIN; this statement does not combine them into one tax invoice. Reimbursement should be claimed against ` +
      `the attached invoices.`,
    44,
    y,
    { width },
  );

  doc.moveTo(44, doc.page.height - 52).lineTo(right, doc.page.height - 52).strokeColor(RULE).stroke();
  doc.fontSize(6.5).fillColor(MUTED).text(
    `SanDose LIMS · consolidated statement for ${model.patientName} · visit ${model.visitNo}`,
    44,
    doc.page.height - 44,
    { width, align: 'center' },
  );

  return doc;
}

export function patientStatementPdfBuffer(model: StatementModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = buildPatientStatementPdf(model);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
