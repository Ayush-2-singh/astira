import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

const TAT_HOURS = { STAT: 2, Urgent: 4, Routine: 8 } as const;

@Injectable()
export class WorkflowService {
  constructor(private prisma: PrismaService) {}

  // ── Orders ──
  async createOrder(dto: {
    patientNo: string; centreId: string; testIds: string[];
    priority: 'Routine' | 'Urgent' | 'STAT'; doctor?: string; userId: string;
  }) {
    if (!dto.testIds?.length) throw new BadRequestException('Select at least one test');
    const patient = await this.prisma.patient.findUnique({ where: { patientNo: dto.patientNo } });
    if (!patient) throw new NotFoundException('Patient not found');

    const tests = await this.prisma.testMaster.findMany({ where: { id: { in: dto.testIds } } });
    const count = await this.prisma.visit.count();
    const labNo = `LAB-${861300 + count + 1}`;
    const visitNo = `VIS-${24200 + count + 1}`;
    const tatDue = new Date(Date.now() + TAT_HOURS[dto.priority] * 3600 * 1000);

    const visit = await this.prisma.visit.create({
      data: {
        visitNo, labNo, patientId: patient.id, centreId: dto.centreId,
        priority: dto.priority, doctor: dto.doctor, tatDue,
        samples: {
          create: tests.map((t, i) => ({
            barcode: `BC-${labNo.replace('LAB-', '')}-${String(i + 1).padStart(2, '0')}`,
            labNo, testId: t.id, status: 'Ordered',
          })),
        },
        bills: {
          create: {
            centreId: dto.centreId,
            billAmount: tests.reduce((s, t) => s + Number(t.price ?? 0), 0),
            paidAmount: 0,
            balance: tests.reduce((s, t) => s + Number(t.price ?? 0), 0),
            items: { create: tests.map((t) => ({ testId: t.id, testName: t.name, amount: t.price ?? 0 })) },
          },
        },
      },
      include: { samples: true, bills: true },
    });

    await this.prisma.auditLog.create({
      data: { userId: dto.userId, action: 'ORDER_CREATED', entity: 'Visit', entityId: visit.id, newValue: labNo },
    });
    return visit;
  }

  async listOrders(status?: string, centreId?: string) {
    return this.prisma.visit.findMany({
      where: status ? { status, centreId: centreId || undefined } : { centreId: centreId || undefined },
      include: { patient: true, samples: { include: { test: true } }, bills: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async advanceOrder(visitNo: string, status: string, userId: string) {
    const visit = await this.prisma.visit.findUnique({ where: { visitNo } });
    if (!visit) throw new NotFoundException('Order not found');
    const updated = await this.prisma.visit.update({ where: { visitNo }, data: { status } });
    await this.prisma.auditLog.create({
      data: { userId, action: 'ORDER_STATUS_CHANGED', entity: 'Visit', entityId: visit.id, oldValue: visit.status, newValue: status },
    });
    return updated;
  }

  // ── Samples ──
  async collect(barcode: string, collector: string, userId: string) {
    const sample = await this.prisma.sample.findFirst({ where: { barcode } });
    if (!sample) throw new NotFoundException('Barcode not found');
    if (sample.status !== 'Ordered') throw new BadRequestException(`Already ${sample.status}`);
    const updated = await this.prisma.sample.update({
      where: { id: sample.id },
      data: { status: 'Collected', collectedAt: new Date(), collectedBy: collector },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'SAMPLE_COLLECTED', entity: 'Sample', entityId: sample.id, newValue: barcode },
    });
    return updated;
  }

  // ── Results ──
  async enterResult(dto: {
    labNo: string; testId: string; value: string; machine?: string; userId: string;
  }) {
    const test = await this.prisma.testMaster.findUnique({ where: { id: dto.testId } });
    if (!test) throw new NotFoundException('Test not found');

    const range = await this.prisma.referenceRange.findFirst({
      where: { testId: dto.testId },
      orderBy: { updatedAt: 'desc' },
    });

    const num = Number(dto.value);
    let flag: 'Normal' | 'High' | 'Low' | 'Critical' = 'Normal';
    if (range && Number.isFinite(num)) {
      const low = Number(range.low), high = Number(range.high);
      if (num < low) flag = 'Low';
      else if (num > high) flag = 'High';
      if (num > high * 2 || num < low / 2) flag = 'Critical';
    }

    const sample = await this.prisma.sample.findFirst({ where: { labNo: dto.labNo, testId: dto.testId } });

    const result = await this.prisma.result.create({
      data: {
        labNo: dto.labNo, testId: dto.testId, sampleId: sample?.id,
        value: dto.value, unit: range?.unit, flag,
        refLow: range?.low, refHigh: range?.high,
        machine: dto.machine, enteredById: dto.userId, status: 'Entered',
      },
      include: {
        test: { select: { name: true, code: true, department: true } },
        visit: { select: { patient: { select: { name: true, patientNo: true } }, visitNo: true } },
        sample: { select: { barcode: true } },
      },
    });

    await this.prisma.auditLog.create({
      data: { userId: dto.userId, action: 'RESULT_ENTERED', entity: 'Result', entityId: result.id, newValue: `${test.name}=${dto.value}${flag !== 'Normal' ? ` (${flag})` : ''}` },
    });
    return result;
  }

  async validate(resultId: string, userId: string) {
    const r = await this.prisma.result.findUnique({ where: { id: resultId } });
    if (!r) throw new NotFoundException('Result not found');
    if (r.status !== 'Entered') throw new BadRequestException('Already validated');
    const updated = await this.prisma.result.update({
      where: { id: resultId },
      data: { status: 'Validated', validatedById: userId, validatedAt: new Date() },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'RESULT_VALIDATED', entity: 'Result', entityId: resultId, oldValue: 'Entered', newValue: 'Validated' },
    });
    return updated;
  }

  async dispatch(resultId: string, channel: string, userId: string) {
    const r = await this.prisma.result.findUnique({ where: { id: resultId } });
    if (!r) throw new NotFoundException('Result not found');
    if (r.status !== 'Validated') throw new BadRequestException('Validate before dispatch');
    const updated = await this.prisma.result.update({
      where: { id: resultId },
      data: { status: 'Dispatched', dispatchedAt: new Date(), dispatchChannel: channel },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: 'REPORT_DISPATCHED', entity: 'Result', entityId: resultId, newValue: channel },
    });
    return updated;
  }

  async listResults(status?: string) {
    const rows = await this.prisma.result.findMany({
      where: status ? { status } : {},
      include: {
        test: { select: { name: true, code: true, department: true } },
        visit: { select: { patient: { select: { name: true, patientNo: true } }, visitNo: true } },
        sample: { select: { barcode: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });

    return rows.map((r) => ({
      ...r,
      patient: r.visit?.patient?.name ?? null,
      patientNo: r.visit?.patient?.patientNo ?? null,
      visitNo: r.visit?.visitNo ?? null,
      barcode: r.sample?.barcode ?? null,
      linked: Boolean(r.sampleId),
      testName: r.test.name,
      testCode: r.test.code,
      department: r.test.department,
    }));
  }

  /**
   * Results the bridge imported but could not attach to a sample — the machine's
   * sample ID did not match any lab number or barcode. Grouped per lab number so
   * the lab can fix the ID convention instead of hunting rows one by one.
   */
  async unlinkedResults() {
    const rows = await this.prisma.result.findMany({
      where: { sampleId: null },
      include: { test: { select: { name: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const groups = new Map<
      string,
      {
        labNo: string;
        machine: string | null;
        firstAt: string;
        lastAt: string;
        tests: Array<{ code: string; name: string; value: string; unit: string | null; flag: string; status: string }>;
      }
    >();

    for (const r of rows) {
      const key = r.labNo;
      const at = r.createdAt.toISOString();
      const group = groups.get(key) ?? {
        labNo: key,
        machine: r.machine,
        firstAt: at,
        lastAt: at,
        tests: [],
      };
      if (at < group.firstAt) group.firstAt = at;
      if (at > group.lastAt) group.lastAt = at;
      group.tests.push({
        code: r.test.code,
        name: r.test.name,
        value: r.value,
        unit: r.unit,
        flag: r.flag,
        status: r.status,
      });
      groups.set(key, group);
    }

    return {
      count: rows.length,
      labNos: groups.size,
      groups: [...groups.values()],
    };
  }

  // ── TAT / MIS ──
  async tatSummary(centreId?: string) {
    const visits = await this.prisma.visit.findMany({
      where: { centreId: centreId || undefined },
      select: { priority: true, tatDue: true, status: true, createdAt: true },
    });
    const now = Date.now();
    const breached = visits.filter((v) => v.status !== 'Dispatched' && v.tatDue && v.tatDue.getTime() < now).length;
    return {
      total: visits.length,
      breached,
      onTime: visits.length - breached,
      compliance: visits.length ? Math.round(((visits.length - breached) / visits.length) * 100) : 100,
    };
  }
}
