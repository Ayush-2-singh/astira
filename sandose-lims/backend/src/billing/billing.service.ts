import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class BillingService {
  constructor(private prisma: PrismaService) {}

  async findBillByLabNo(labNo: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { labNo },
      include: { bills: { include: { items: true, receipts: true }, orderBy: { createdAt: 'desc' } }, patient: true, centre: true },
    });
    if (!visit?.bills.length) throw new NotFoundException('No bill for this lab number');
    return visit;
  }

  /**
   * A visit may now carry a hospital bill and a pathology bill. Discounts and
   * refunds act on the pathology bill by default (that is the bill this service
   * was built for); the entity is passed explicitly when one is known.
   */
  private primaryBill<T extends { bills: Array<{ entityId: string | null }> }>(visit: T, entityId?: string) {
    const list = visit.bills as Array<{ entityId: string | null } & Record<string, unknown>>;
    const chosen = (entityId && list.find((b) => b.entityId === entityId)) || list[0];
    if (!chosen) throw new NotFoundException('No bill for this lab number');
    return chosen as unknown as NonNullable<T['bills']>[number];
  }

  async requestDiscount(labNo: string, amount: number, reason: string, userId: string) {
    const visit = await this.findBillByLabNo(labNo);
    const bill = this.primaryBill(visit);
    if (amount <= 0 || amount > Number(bill.billAmount)) throw new BadRequestException('Invalid discount amount');
    if (!reason?.trim()) throw new BadRequestException('Reason is required');
    return this.prisma.discountRequest.create({
      data: { billId: bill.id, requestedById: userId, billAmount: bill.billAmount, discountAmount: amount, reason },
    });
  }

  async requestRefund(labNo: string, amount: number, reason: string, method: string, userId: string) {
    const visit = await this.findBillByLabNo(labNo);
    const bill = this.primaryBill(visit);
    if (amount <= 0 || amount > Number(bill.paidAmount)) throw new BadRequestException('Refund exceeds paid amount');
    await this.prisma.auditLog.create({
      data: { userId, action: 'REFUND_REQUESTED', entity: 'Bill', entityId: bill.id, newValue: JSON.stringify({ labNo, amount, reason, method }) },
    });
    return { status: 'submitted', labNo, amount, method };
  }

  async cancelReceipt(receiptNo: string, reason: string, userId: string) {
    if (!reason || reason.trim().length < 4) throw new BadRequestException('Cancellation reason is required');
    const receipt = await this.prisma.receipt.findUnique({ where: { receiptNo } });
    if (!receipt) throw new NotFoundException('Receipt not found');
    if (receipt.status === 'Cancelled') throw new BadRequestException('Already cancelled');
    const updated = await this.prisma.receipt.update({
      where: { id: receipt.id },
      data: { status: 'Cancelled', cancelReason: reason },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'RECEIPT_CANCELLED', entity: 'Receipt', entityId: receipt.id, oldValue: 'Active', newValue: 'Cancelled' },
    });
    return updated;
  }
}
