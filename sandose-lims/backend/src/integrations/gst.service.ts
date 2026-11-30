import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

/**
 * GST invoicing for India.
 * Lab diagnostics are taxed at 0% when clinical-establishment services;
 * we default to 5% (rate configurable) and keep HSN/SAC 999312.
 */
const GST_RATE = Number(process.env.GST_RATE ?? 5);
const SAC = '999312';

@Injectable()
export class GstService {
  constructor(private prisma: PrismaService) {}

  compute(taxableAmount: number, rate = GST_RATE) {
    const taxable = Math.round(taxableAmount * 100) / 100;
    const tax = Math.round(taxable * rate) / 100;
    const cgst = Math.round((tax / 2) * 100) / 100;
    const sgst = Math.round((tax / 2) * 100) / 100;
    return { taxable, rate, cgst, sgst, igst: 0, total: Math.round((taxable + tax) * 100) / 100 };
  }

  /** GST-compliant invoice JSON (e-invoice / GSTR-1 friendly). */
  async invoiceJson(labNo: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { labNo },
      include: { bills: { include: { items: true, receipts: true } }, patient: true, centre: true },
    });
    const bill = visit?.bills[0];
    if (!bill) throw new Error('Bill not found for lab number');

    const taxable = Number(bill.billAmount);
    const gst = this.compute(taxable);

    return {
      invoiceNo: `INV/${visit.centre.code}/${labNo.replace('LAB-', '')}`,
      invoiceDate: visit.createdAt.toISOString().slice(0, 10),
      supplier: {
        name: visit.centre.name,
        gstin: bill.gstin ?? process.env.LAB_GSTIN ?? 'GSTIN-NOT-SET',
        stateCode: (process.env.LAB_STATE_CODE ?? '36'),
        placeOfSupply: process.env.LAB_STATE_CODE ?? '36',
      },
      recipient: {
        name: visit.patient.name,
        abha: visit.patient.abhaId ?? undefined,
        stateCode: process.env.LAB_STATE_CODE ?? '36',
      },
      lines: bill.items.map((i) => ({
        description: i.testName,
        sacCode: SAC,
        quantity: 1,
        rate: Number(i.amount),
        taxableValue: Number(i.amount),
        gstRate: gst.rate,
        cgst: this.compute(Number(i.amount)).cgst,
        sgst: this.compute(Number(i.amount)).sgst,
      })),
      totals: gst,
      payment: {
        paid: Number(bill.paidAmount),
        balance: Number(bill.balance),
        receipts: bill.receipts.map((r) => ({ no: r.receiptNo, mode: r.mode, amount: Number(r.amount) })),
      },
    };
  }

  /** GSTR-1 style B2C summary CSV for the period. */
  async gstr1Csv(from: string, to: string) {
    const bills = await this.prisma.bill.findMany({
      where: { createdAt: { gte: new Date(from), lte: new Date(to) } },
      include: { visit: { include: { patient: true } }, centre: true },
    });

    const rows = bills.map((b) => {
      const gst = this.compute(Number(b.billAmount));
      return [
        `INV/${b.centre.code}/${b.visit.labNo.replace('LAB-', '')}`,
        b.createdAt.toISOString().slice(0, 10),
        b.visit.patient.name,
        SAC,
        gst.taxable.toFixed(2),
        gst.rate,
        gst.cgst.toFixed(2),
        gst.sgst.toFixed(2),
        gst.igst.toFixed(2),
        gst.total.toFixed(2),
      ].join(',');
    });

    const header = 'Invoice No,Date,Recipient,SAC,Taxable Value,GST Rate %,CGST,SGST,IGST,Invoice Total';
    const totals = bills.reduce(
      (acc, b) => {
        const g = this.compute(Number(b.billAmount));
        return {
          taxable: acc.taxable + g.taxable,
          cgst: acc.cgst + g.cgst,
          sgst: acc.sgst + g.sgst,
          total: acc.total + g.total,
        };
      },
      { taxable: 0, cgst: 0, sgst: 0, total: 0 },
    );

    return {
      csv: [header, ...rows].join('\n'),
      summary: {
        invoices: bills.length,
        taxable: Math.round(totals.taxable * 100) / 100,
        cgst: Math.round(totals.cgst * 100) / 100,
        sgst: Math.round(totals.sgst * 100) / 100,
        total: Math.round(totals.total * 100) / 100,
      },
    };
  }

  meta() {
    return {
      ratePercent: GST_RATE,
      sacCode: SAC,
      gstinConfigured: Boolean(process.env.LAB_GSTIN),
      stateCode: process.env.LAB_STATE_CODE ?? '36',
      formats: ['invoice JSON', 'e-invoice (IRN) ready', 'GSTR-1 CSV', 'HSN/SAC summary'],
    };
  }
}
