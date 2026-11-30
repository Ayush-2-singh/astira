import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class LabService {
  constructor(private prisma: PrismaService) {}

  async updateSampleStatus(labNo: string, status: string, userId: string) {
    const sample = await this.prisma.sample.findFirst({ where: { labNo } });
    if (!sample) throw new NotFoundException('Sample not found for this lab number');
    const updated = await this.prisma.sample.update({ where: { id: sample.id }, data: { status } });
    await this.prisma.auditLog.create({
      data: { userId, action: 'SAMPLE_STATUS_CHANGED', entity: 'Sample', entityId: sample.id, oldValue: sample.status, newValue: status },
    });
    return updated;
  }

  async changeBarcode(labNo: string, newBarcode: string, userId: string) {
    const sample = await this.prisma.sample.findFirst({ where: { labNo } });
    if (!sample) throw new NotFoundException('Sample not found');
    const updated = await this.prisma.sample.update({ where: { id: sample.id }, data: { barcode: newBarcode } });
    await this.prisma.auditLog.create({
      data: { userId, action: 'BARCODE_CHANGED', entity: 'Sample', entityId: sample.id, oldValue: sample.barcode, newValue: newBarcode },
    });
    return updated;
  }

  listRanges(centreId?: string, machine?: string) {
    return this.prisma.referenceRange.findMany({
      where: { centreId: centreId || undefined, machine: machine || undefined },
      include: { centre: true },
      orderBy: { test: 'asc' },
    });
  }

  async transferRanges(ids: string[], toCentreId: string, toMachine: string, userId: string) {
    const result = await this.prisma.referenceRange.updateMany({
      where: { id: { in: ids } },
      data: { centreId: toCentreId, machine: toMachine },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'RANGES_TRANSFERRED', entity: 'ReferenceRange', entityId: ids.join(','), newValue: JSON.stringify({ toCentreId, toMachine, count: result.count }) },
    });
    return result;
  }
}
