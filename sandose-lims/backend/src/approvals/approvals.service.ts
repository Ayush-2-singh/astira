import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class ApprovalsService {
  constructor(private prisma: PrismaService) {}

  async list(status?: string, centreId?: string) {
    return this.prisma.discountRequest.findMany({
      where: {
        status: status ? (status as never) : undefined,
        bill: centreId ? { centreId } : undefined,
      },
      include: { bill: { include: { visit: { include: { patient: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async decide(id: string, status: 'Approved' | 'Declined', note: string, userId: string) {
    if (status === 'Declined' && (!note || note.trim().length < 4)) {
      throw new BadRequestException('Decision note is required to decline');
    }
    const existing = await this.prisma.discountRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Approval not found');
    if (existing.status !== 'Pending') throw new BadRequestException('Already decided');

    const updated = await this.prisma.discountRequest.update({
      where: { id },
      data: { status, decisionNote: note, decidedById: userId, decidedAt: new Date() },
    });

    await this.prisma.auditLog.create({
      data: {
        userId,
        action: `DISCOUNT_${status.toUpperCase()}`,
        entity: 'DiscountRequest',
        entityId: id,
        oldValue: existing.status,
        newValue: status,
      },
    });
    return updated;
  }

  async revertByLabNo(labNo: string, userId: string) {
    const visit = await this.prisma.visit.findUnique({ where: { labNo }, include: { bills: true } });
    if (!visit?.bills.length) throw new NotFoundException('No bill for this lab number');
    const req = await this.prisma.discountRequest.findFirst({
      where: { billId: visit.bills[0]?.id ?? '', status: 'Approved' },
    });
    if (!req) throw new NotFoundException('No approved discount for this lab number');
    const updated = await this.prisma.discountRequest.update({
      where: { id: req.id },
      data: { status: 'Pending', decidedById: null, decidedAt: null },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'DISCOUNT_REVERTED', entity: 'DiscountRequest', entityId: req.id, oldValue: 'Approved', newValue: 'Pending' },
    });
    return updated;
  }
}
