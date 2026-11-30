import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { evaluateSeries } from './westgard';

@Injectable()
export class QcService {
  constructor(private prisma: PrismaService) {}

  listControls(activeOnly = true) {
    return this.prisma.qcControl.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: { testName: 'asc' },
    });
  }

  createControl(dto: {
    code: string; testName: string; lotNumber: string; level: string;
    machine?: string; targetMean: number; targetSd: number; unit?: string;
  }) {
    if (!(dto.targetSd > 0)) throw new BadRequestException('Target SD must be greater than zero');
    return this.prisma.qcControl.create({ data: dto });
  }

  /** Levey-Jennings series + Westgard evaluation for one control. */
  async chart(controlId: string, limit = 30) {
    const control = await this.prisma.qcControl.findUnique({ where: { id: controlId } });
    if (!control) throw new NotFoundException('QC control not found');

    const rows = await this.prisma.qcResult.findMany({
      where: { controlId },
      orderBy: { measuredAt: 'desc' },
      take: limit,
    });
    const ordered = [...rows].reverse();

    const evaluation = evaluateSeries(
      ordered.map((r) => ({ value: r.value, measuredAt: r.measuredAt })),
      control.targetMean,
      control.targetSd,
    );

    return {
      control: {
        id: control.id,
        code: control.code,
        testName: control.testName,
        lotNumber: control.lotNumber,
        level: control.level,
        machine: control.machine,
        unit: control.unit,
        mean: control.targetMean,
        sd: control.targetSd,
      },
      series: ordered.map((r, i) => ({
        measuredAt: r.measuredAt,
        value: r.value,
        z: evaluation.points[i]?.z ?? 0,
      })),
      evaluation,
    };
  }

  /** Record a QC measurement — computes z-score and warns on violation. */
  async measure(controlId: string, value: number, operator?: string) {
    const control = await this.prisma.qcControl.findUnique({ where: { id: controlId } });
    if (!control) throw new NotFoundException('QC control not found');

    const z = (value - control.targetMean) / control.targetSd;
    const saved = await this.prisma.qcResult.create({
      data: { controlId, value, zScore: Math.round(z * 1000) / 1000, operator: operator ?? null },
    });

    // Re-evaluate the window so the caller gets the current verdict immediately
    const rows = await this.prisma.qcResult.findMany({
      where: { controlId },
      orderBy: { measuredAt: 'desc' },
      take: 30,
    });
    const evaluation = evaluateSeries(
      [...rows].reverse().map((r) => ({ value: r.value })),
      control.targetMean,
      control.targetSd,
    );

    await this.prisma.auditLog
      .create({
        data: {
          action: 'QC_MEASURED',
          entity: 'QcControl',
          entityId: controlId,
          newValue: `${control.testName} ${value} (z=${z.toFixed(2)}, ${evaluation.verdict})`,
        },
      })
      .catch(() => undefined);

    return { result: saved, verdict: evaluation.verdict, violations: evaluation.violations };
  }

  // ── Reagents ──
  listReagents() {
    return this.prisma.reagentLot.findMany({ orderBy: { expiresAt: 'asc' } });
  }

  createReagent(dto: {
    code: string; name: string; lotNumber: string; supplier?: string;
    category?: string; quantity: number; reorderAt?: number; unit?: string; expiresAt?: string;
  }) {
    return this.prisma.reagentLot.create({
      data: {
        code: dto.code,
        name: dto.name,
        lotNumber: dto.lotNumber,
        supplier: dto.supplier,
        category: dto.category ?? 'Reagent',
        quantity: dto.quantity,
        reorderAt: dto.reorderAt ?? 10,
        unit: dto.unit ?? 'vial',
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
    });
  }

  /** Stock alerts: below reorder level, expiring within 30 days, or already expired. */
  async inventoryAlerts() {
    const lots = await this.prisma.reagentLot.findMany();
    const now = Date.now();
    const in30 = now + 30 * 24 * 3600 * 1000;

    return {
      total: lots.length,
      lowStock: lots
        .filter((l) => l.quantity <= l.reorderAt)
        .map((l) => ({ code: l.code, name: l.name, quantity: l.quantity, reorderAt: l.reorderAt, unit: l.unit })),
      expiringSoon: lots
        .filter((l) => l.expiresAt && l.expiresAt.getTime() <= in30 && l.expiresAt.getTime() >= now)
        .map((l) => ({ code: l.code, name: l.name, expiresAt: l.expiresAt })),
      expired: lots
        .filter((l) => l.expiresAt && l.expiresAt.getTime() < now)
        .map((l) => ({ code: l.code, name: l.name, expiresAt: l.expiresAt })),
    };
  }
}
