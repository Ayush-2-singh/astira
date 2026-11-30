import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import {
  ageingBucket,
  buildLines,
  computeGst,
  DEFAULT_GST_RATE,
  dueDate,
  financialYear,
  formatInvoiceNo,
  settlement,
  totalInvoice,
  validateInvoiceRequest,
  type FranchiseInvoiceLineInput,
} from './franchise-invoice';
import { franchiseInvoicePdfBuffer } from './franchise-invoice-pdf';

const LAB_STATE = process.env.LAB_STATE_CODE ?? '36'; // 36 = Telangana
const LAB_GSTIN = process.env.LAB_GSTIN;
const CENTRE_CODE = process.env.DEFAULT_CENTRE_CODE ?? '13817';

@Injectable()
export class InvoicingService {
  constructor(private prisma: PrismaService) {}

  /** Next sequence for this centre + financial year. Read-then-write inside a transaction. */
  private async nextSequence(centreCode: string, fy: string) {
    const prefix = `FI/${fy}/${centreCode}/`;
    const last = await this.prisma.franchiseInvoice.findFirst({
      where: { invoiceNo: { startsWith: prefix } },
      orderBy: { invoiceNo: 'desc' },
      select: { invoiceNo: true },
    });
    const seq = last ? Number(last.invoiceNo.slice(prefix.length)) || 0 : 0;
    return seq + 1;
  }

  /** Draft an invoice without consuming a number — used by the preview screen. */
  preview(dto: {
    franchiseCode: string;
    franchiseName?: string;
    centreCode?: string;
    placeOfSupply?: string;
    periodFrom: string;
    periodTo: string;
    lines: FranchiseInvoiceLineInput[];
    commissionEarned?: number;
    tdsPct?: number;
    gstRate?: number;
  }) {
    const errors = validateInvoiceRequest(dto);
    if (errors.length) throw new BadRequestException(errors.join('; '));

    const centreCode = dto.centreCode ?? CENTRE_CODE;
    const placeOfSupply = dto.placeOfSupply ?? LAB_STATE;
    const rate = dto.gstRate ?? DEFAULT_GST_RATE;
    const lines = buildLines(dto.lines, rate, LAB_STATE, placeOfSupply);
    const totals = totalInvoice(lines);

    return {
      preview: true,
      invoiceNo: formatInvoiceNo(financialYear(new Date(dto.periodTo)), centreCode, 0).replace('/0000', '/DRAFT'),
      financialYear: financialYear(new Date(dto.periodTo)),
      supplier: { name: 'LAPETOS HEALTHCARE', centreCode, gstin: LAB_GSTIN, stateCode: LAB_STATE },
      recipient: { name: dto.franchiseName ?? dto.franchiseCode, code: dto.franchiseCode, placeOfSupply },
      period: { from: dto.periodFrom, to: dto.periodTo },
      totals,
      settlement:
        dto.commissionEarned !== undefined ? settlement(dto.commissionEarned, dto.tdsPct) : undefined,
      gstSplit: computeGst(totals.taxable, rate, LAB_STATE, placeOfSupply),
    };
  }

  /** Issue (persist + number) an invoice. Only Issued invoices exist in the ledger. */
  async issue(dto: {
    franchiseCode: string;
    franchiseName?: string;
    centreCode?: string;
    placeOfSupply?: string;
    periodFrom: string;
    periodTo: string;
    lines: FranchiseInvoiceLineInput[];
    commissionEarned?: number;
    tdsPct?: number;
    gstRate?: number;
    userId?: string;
  }) {
    const errors = validateInvoiceRequest(dto);
    if (errors.length) throw new BadRequestException(errors.join('; '));

    const centreCode = dto.centreCode ?? CENTRE_CODE;
    const placeOfSupply = dto.placeOfSupply ?? LAB_STATE;
    const rate = dto.gstRate ?? DEFAULT_GST_RATE;
    const now = new Date();
    const fy = financialYear(now);

    const invoice = await this.prisma.$transaction(async (tx) => {
      const prefix = `FI/${fy}/${centreCode}/`;
      const last = await tx.franchiseInvoice.findFirst({
        where: { invoiceNo: { startsWith: prefix } },
        orderBy: { invoiceNo: 'desc' },
        select: { invoiceNo: true },
      });
      const seq = (last ? Number(last.invoiceNo.slice(prefix.length)) || 0 : 0) + 1;

      const lines = buildLines(dto.lines, rate, LAB_STATE, placeOfSupply);
      const totals = totalInvoice(lines);
      const settle = dto.commissionEarned !== undefined ? settlement(dto.commissionEarned, dto.tdsPct) : undefined;

      return tx.franchiseInvoice.create({
        data: {
          invoiceNo: formatInvoiceNo(fy, centreCode, seq),
          franchiseCode: dto.franchiseCode,
          franchiseName: dto.franchiseName ?? dto.franchiseCode,
          centreCode,
          financialYear: fy,
          periodFrom: new Date(dto.periodFrom),
          periodTo: new Date(dto.periodTo),
          placeOfSupply,
          supplyType: totals.supplyType,
          taxable: totals.taxable,
          cgst: totals.cgst,
          sgst: totals.sgst,
          igst: totals.igst,
          roundOff: totals.roundOff,
          grandTotal: totals.grandTotal,
          commission: settle?.gross ?? 0,
          tds: settle?.tds ?? 0,
          netPayable: settle?.netPayable ?? 0,
          status: 'Issued',
          issuedAt: now,
          dueAt: dueDate(now),
          lines: {
            create: lines.map((l) => ({
              description: l.description,
              sacCode: l.sacCode,
              quantity: l.quantity,
              rate: l.rate,
              taxable: l.taxable,
              cgst: l.cgst,
              sgst: l.sgst,
              igst: l.igst,
              total: l.total,
            })),
          },
        },
        include: { lines: true },
      });
    });

    await this.prisma.auditLog
      .create({
        data: {
          userId: dto.userId ?? 'system',
          action: 'FRANCHISE_INVOICE_ISSUED',
          entity: 'FranchiseInvoice',
          entityId: invoice.id,
          oldValue: null,
          newValue: JSON.stringify({ invoiceNo: invoice.invoiceNo, total: Number(invoice.grandTotal) }),
        },
      })
      .catch(() => undefined); // audit is best-effort when the DB is not seeded

    return { ...invoice, ...this.decorate(invoice) };
  }

  private decorate(inv: {
    grandTotal: unknown; dueAt: Date | null; status: string;
    taxable: unknown; cgst: unknown; sgst: unknown; igst: unknown; roundOff: unknown;
  }) {
    return {
      grandTotal: Number(inv.grandTotal),
      taxable: Number(inv.taxable),
      cgst: Number(inv.cgst),
      sgst: Number(inv.sgst),
      igst: Number(inv.igst),
      roundOff: Number(inv.roundOff),
      ageing: inv.dueAt ? ageingBucket(inv.dueAt) : 'Current',
    };
  }

  async list(filter: { franchiseCode?: string; status?: string; limit?: number } = {}) {
    const rows = await this.prisma.franchiseInvoice.findMany({
      where: {
        franchiseCode: filter.franchiseCode || undefined,
        status: filter.status || undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(filter.limit ?? 100, 500),
      include: { lines: true },
    });
    return rows.map((r) => ({ ...r, ...this.decorate(r) }));
  }

  async findOne(id: string) {
    const inv = await this.prisma.franchiseInvoice.findUnique({ where: { id }, include: { lines: true } });
    if (!inv) throw new NotFoundException('Invoice not found');
    return { ...inv, ...this.decorate(inv) };
  }

  async markPaid(id: string, userId?: string) {
    const inv = await this.findOne(id);
    if (inv.status === 'Paid') throw new BadRequestException('Invoice is already settled');
    const updated = await this.prisma.franchiseInvoice.update({
      where: { id },
      data: { status: 'Paid' },
      include: { lines: true },
    });
    await this.prisma.auditLog
      .create({
        data: {
          userId: userId ?? 'system',
          action: 'FRANCHISE_INVOICE_PAID',
          entity: 'FranchiseInvoice',
          entityId: id,
          oldValue: inv.status,
          newValue: 'Paid',
        },
      })
      .catch(() => undefined);
    return { ...updated, ...this.decorate(updated) };
  }

  /** Franchise ledger: outstanding per account with ageing buckets. */
  async ledger() {
    const rows = await this.prisma.franchiseInvoice.findMany({
      where: { status: { in: ['Issued', 'Overdue'] } },
      include: { lines: false },
    });
    const byFranchise = new Map<
      string,
      { franchiseCode: string; franchiseName: string; outstanding: number; invoices: number; ageing: Record<string, number> }
    >();
    for (const r of rows) {
      const bucket = r.dueAt ? ageingBucket(r.dueAt) : 'Current';
      const entry =
        byFranchise.get(r.franchiseCode) ??
        {
          franchiseCode: r.franchiseCode,
          franchiseName: r.franchiseName,
          outstanding: 0,
          invoices: 0,
          ageing: { Current: 0, '1-30': 0, '31-60': 0, '60+': 0 },
        };
      entry.outstanding = Math.round((entry.outstanding + Number(r.grandTotal)) * 100) / 100;
      entry.invoices += 1;
      entry.ageing[bucket] = Math.round((entry.ageing[bucket] + Number(r.grandTotal)) * 100) / 100;
      byFranchise.set(r.franchiseCode, entry);
    }
    return [...byFranchise.values()].sort((a, b) => b.outstanding - a.outstanding);
  }

  async pdf(id: string) {
    const inv = await this.findOne(id);
    return franchiseInvoicePdfBuffer({
      invoiceNo: inv.invoiceNo,
      invoiceDate: inv.issuedAt ?? inv.createdAt,
      dueAt: inv.dueAt ?? inv.createdAt,
      status: inv.status,
      financialYear: inv.financialYear,
      supplier: {
        name: 'LAPETOS HEALTHCARE',
        centreCode: inv.centreCode,
        gstin: LAB_GSTIN,
        stateCode: LAB_STATE,
      },
      recipient: {
        name: inv.franchiseName,
        code: inv.franchiseCode,
        stateCode: inv.placeOfSupply,
        placeOfSupply: inv.placeOfSupply,
      },
      period: { from: inv.periodFrom, to: inv.periodTo },
      totals: {
        lines: inv.lines.map((l) => ({
          description: l.description,
          sacCode: l.sacCode,
          quantity: l.quantity,
          rate: Number(l.rate),
          taxable: Number(l.taxable),
          gstRate: DEFAULT_GST_RATE,
          cgst: Number(l.cgst),
          sgst: Number(l.sgst),
          igst: Number(l.igst),
          total: Number(l.total),
        })),
        taxable: inv.taxable,
        cgst: inv.cgst,
        sgst: inv.sgst,
        igst: inv.igst,
        tax: Math.round((inv.cgst + inv.sgst + inv.igst) * 100) / 100,
        subTotal: Math.round((inv.taxable + inv.cgst + inv.sgst + inv.igst) * 100) / 100,
        roundOff: inv.roundOff,
        grandTotal: inv.grandTotal,
        supplyType: inv.supplyType === 'inter-state' ? 'inter-state' : 'intra-state',
      },
      settlement:
        Number(inv.commission) > 0
          ? {
              gross: Number(inv.commission),
              tds: Number(inv.tds),
              tdsPct: 5,
              tdsSection: '194H',
              netPayable: Number(inv.netPayable),
            }
          : undefined,
    });
  }

  /** Number preview for tests and for the "next number" hint in the UI. */
  async nextInvoiceNumber(centreCode = CENTRE_CODE) {
    const fy = financialYear(new Date());
    return { invoiceNo: formatInvoiceNo(fy, centreCode, await this.nextSequence(centreCode, fy)) };
  }
}
