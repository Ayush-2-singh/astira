import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class PortalService {
  constructor(private prisma: PrismaService) {}

  // ── Referrers / corporate accounts ──
  listReferrers(type?: string) {
    return this.prisma.referrer.findMany({
      where: type ? { type } : {},
      orderBy: { name: 'asc' },
    });
  }

  createReferrer(dto: {
    code: string; name: string; type?: string; speciality?: string;
    phone?: string; email?: string; commissionPct?: number; creditLimit?: number;
  }) {
    if (dto.commissionPct !== undefined && (dto.commissionPct < 0 || dto.commissionPct > 100)) {
      throw new BadRequestException('Commission must be between 0 and 100');
    }
    return this.prisma.referrer.create({
      data: {
        code: dto.code,
        name: dto.name,
        type: dto.type ?? 'Doctor',
        speciality: dto.speciality,
        phone: dto.phone,
        email: dto.email,
        commissionPct: dto.commissionPct ?? 0,
        creditLimit: dto.creditLimit ?? 0,
      },
    });
  }

  /**
   * Commission statement. Commission is paid on COLLECTED revenue, never on billed —
   * otherwise unpaid invoices would generate payouts.
   */
  async statement(code: string, from: string, to: string) {
    const referrer = await this.prisma.referrer.findUnique({ where: { code } });
    if (!referrer) throw new NotFoundException('Referrer not found');

    const visits = await this.prisma.visit.findMany({
      where: { doctor: referrer.name, createdAt: { gte: new Date(from), lte: new Date(to) } },
      include: { bills: { include: { receipts: true } }, patient: true },
    });

    const billed = visits.reduce((s, v) => s + v.bills.reduce((bs, b) => bs + Number(b.billAmount), 0), 0);
    const collected = visits.reduce(
      (s, v) =>
        s +
        v.bills.reduce(
          (bs, b) => bs + b.receipts.filter((r) => r.status === 'Active').reduce((rs, r) => rs + Number(r.amount), 0),
          0,
        ),
      0,
    );
    const outstanding = Math.max(0, billed - collected);
    const commission = Math.round(collected * (referrer.commissionPct / 100) * 100) / 100;

    return {
      referrerCode: referrer.code,
      referrerName: referrer.name,
      period: { from, to },
      visits: visits.length,
      patients: new Set(visits.map((v) => v.patient.patientNo)).size,
      billed: Math.round(billed * 100) / 100,
      collected: Math.round(collected * 100) / 100,
      outstanding: Math.round(outstanding * 100) / 100,
      commissionPct: referrer.commissionPct,
      commission,
      creditLimit: referrer.creditLimit,
      creditUsed: Math.round(outstanding * 100) / 100,
      creditBlocked: referrer.creditLimit > 0 && outstanding >= referrer.creditLimit,
    };
  }

  // ── Home collection ──
  async book(dto: {
    patient: string; phone: string; area: string; pincode: string;
    testIds: string[]; slot: string; date: string; paymentMode?: string; notes?: string; centreId?: string;
  }) {
    if (!dto.patient?.trim() || !dto.phone?.trim()) throw new BadRequestException('Patient name and phone are required');
    if (!dto.testIds?.length) throw new BadRequestException('Select at least one test');

    const tests = await this.prisma.testMaster.findMany({ where: { id: { in: dto.testIds } } });
    const count = await this.prisma.homeCollection.count();
    const amount = tests.reduce((s, t) => s + Number(t.price ?? 0), 0);

    return this.prisma.homeCollection.create({
      data: {
        bookingNo: `HC-${2200 + count + 1}`,
        patient: dto.patient.trim(),
        phone: dto.phone.trim(),
        area: dto.area,
        pincode: dto.pincode,
        tests: tests.map((t) => t.name).join(', '),
        slot: dto.slot,
        scheduledFor: new Date(dto.date),
        amount,
        paymentMode: dto.paymentMode ?? 'Prepaid',
        notes: dto.notes,
        centreId: dto.centreId,
        status: 'Requested',
      },
    });
  }

  async listJobs(status?: string) {
    return this.prisma.homeCollection.findMany({
      where: status ? { status } : {},
      orderBy: [{ scheduledFor: 'asc' }, { slot: 'asc' }],
    });
  }

  async assign(id: string, phlebotomist: string, userId?: string) {
    const job = await this.prisma.homeCollection.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Booking not found');
    if (job.status === 'Cancelled' || job.status === 'Collected') {
      throw new BadRequestException(`Cannot assign a ${job.status} booking`);
    }
    const updated = await this.prisma.homeCollection.update({
      where: { id },
      data: { phlebotomist, status: job.status === 'Requested' ? 'Assigned' : job.status },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'HOME_COLLECTION_ASSIGNED', entity: 'HomeCollection', entityId: id, newValue: phlebotomist },
    }).catch(() => undefined);
    return updated;
  }

  /** Status flow is linear: Requested → Assigned → En Route → Collected. */
  async advance(id: string, status: string, userId?: string) {
    const job = await this.prisma.homeCollection.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Booking not found');

    const flow = ['Requested', 'Assigned', 'En Route', 'Collected'];
    const from = flow.indexOf(job.status);
    const to = flow.indexOf(status);
    if (to !== from + 1 && status !== 'Cancelled') {
      throw new BadRequestException(`Invalid transition ${job.status} → ${status}`);
    }
    if (status === 'Assigned' && !job.phlebotomist) {
      throw new BadRequestException('Assign a phlebotomist before moving to Assigned');
    }

    const updated = await this.prisma.homeCollection.update({ where: { id }, data: { status } });
    await this.prisma.auditLog.create({
      data: { userId, action: 'HOME_COLLECTION_STATUS', entity: 'HomeCollection', entityId: id, oldValue: job.status, newValue: status },
    }).catch(() => undefined);
    return updated;
  }

  /** Route planning: pending jobs grouped by area. */
  async routePlan(date?: string) {
    const jobs = await this.prisma.homeCollection.findMany({
      where: {
        status: { in: ['Requested', 'Assigned', 'En Route'] },
        scheduledFor: date ? { gte: new Date(date), lt: new Date(new Date(date).getTime() + 86400000) } : undefined,
      },
      orderBy: { slot: 'asc' },
    });

    const map = new Map<string, typeof jobs>();
    for (const j of jobs) map.set(j.area, [...(map.get(j.area) ?? []), j]);

    return [...map.entries()]
      .map(([area, list]) => ({ area, pincode: list[0]?.pincode, stops: list.length, jobs: list }))
      .sort((a, b) => b.stops - a.stops);
  }
}
