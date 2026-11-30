import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  async collection(from: string, to: string, centreId?: string, groupBy: 'centre' | 'dept' | 'client' | 'item' | 'user' = 'centre') {
    const receipts = await this.prisma.receipt.findMany({
      where: {
        status: 'Active',
        createdAt: { gte: new Date(from), lte: new Date(to) },
        centreId: centreId || undefined,
      },
      include: { centre: true, bill: { include: { visit: { include: { patient: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const total = receipts.reduce((s, r) => s + Number(r.amount), 0);
    const byMode: Record<string, number> = {};
    receipts.forEach((r) => {
      byMode[r.mode] = (byMode[r.mode] ?? 0) + Number(r.amount);
    });
    return { total, count: receipts.length, byMode, groupBy, receipts: receipts.slice(0, 500) };
  }

  async discounts(from: string, to: string, withType = false) {
    const rows = await this.prisma.discountRequest.findMany({
      where: { createdAt: { gte: new Date(from), lte: new Date(to) } },
      include: { bill: { include: { visit: { include: { patient: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const total = rows.reduce((s, r) => s + Number(r.discountAmount), 0);
    return { total, count: rows.length, withType, rows };
  }

  async outstanding(centreId?: string) {
    const bills = await this.prisma.bill.findMany({
      where: { balance: { gt: 0 }, centreId: centreId || undefined },
      include: { visit: { include: { patient: true } }, centre: true },
      orderBy: { createdAt: 'asc' },
    });
    const total = bills.reduce((s, b) => s + Number(b.balance), 0);
    return { total, count: bills.length, bills };
  }
}
