import { Injectable } from '@nestjs/common';
import { PrismaReadService } from '../common/prisma-read.service';

@Injectable()
export class MisService {
  constructor(private prisma: PrismaReadService) {}

  /** TAT breach trend for the last N days. */
  async tatTrend(days = 14, centreId?: string) {
    const visits = await this.prisma.client.visit.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - days * 24 * 3600 * 1000) },
        centreId: centreId || undefined,
      },
      select: { createdAt: true, tatDue: true, status: true, priority: true },
    });

    const byDay = new Map<string, { total: number; breached: number; stat: number }>();
    for (let d = days - 1; d >= 0; d--) {
      const key = new Date(Date.now() - d * 24 * 3600 * 1000).toISOString().slice(0, 10);
      byDay.set(key, { total: 0, breached: 0, stat: 0 });
    }

    const now = Date.now();
    for (const v of visits) {
      const key = v.createdAt.toISOString().slice(0, 10);
      const bucket = byDay.get(key);
      if (!bucket) continue;
      bucket.total += 1;
      if (v.priority === 'STAT') bucket.stat += 1;
      if (v.status !== 'Dispatched' && v.tatDue && v.tatDue.getTime() < now) bucket.breached += 1;
    }

    return [...byDay.entries()].map(([date, b]) => ({
      date,
      total: b.total,
      breached: b.breached,
      stat: b.stat,
      compliance: b.total ? Math.round(((b.total - b.breached) / b.total) * 100) : 100,
    }));
  }

  /** Department workload — pending vs completed. */
  async departmentLoad(centreId?: string) {
    const tests = await this.prisma.client.testMaster.findMany({ select: { id: true, department: true } });
    const deptOf = new Map(tests.map((t) => [t.id, t.department]));

    const results = await this.prisma.client.result.findMany({
      where: { sample: { centreId: centreId || undefined } },
      select: { testId: true, status: true },
    });

    const map = new Map<string, { pending: number; done: number }>();
    for (const r of results) {
      const dept = deptOf.get(r.testId) ?? 'Other';
      const cur = map.get(dept) ?? { pending: 0, done: 0 };
      if (r.status === 'Entered') cur.pending += 1;
      else cur.done += 1;
      map.set(dept, cur);
    }

    return [...map.entries()].map(([department, v]) => ({ department, ...v, total: v.pending + v.done }));
  }

  /** Revenue per centre for the period. */
  async revenueByCentre(from: string, to: string) {
    const receipts = await this.prisma.client.receipt.findMany({
      where: { status: 'Active', createdAt: { gte: new Date(from), lte: new Date(to) } },
      include: { centre: true },
    });

    const map = new Map<string, { centre: string; collected: number; receipts: number }>();
    for (const r of receipts) {
      const cur = map.get(r.centre.code) ?? { centre: r.centre.name, collected: 0, receipts: 0 };
      cur.collected += Number(r.amount);
      cur.receipts += 1;
      map.set(r.centre.code, cur);
    }
    return [...map.entries()].map(([code, v]) => ({ code, ...v, collected: Math.round(v.collected * 100) / 100 }));
  }

  /** Top referrers by volume — for the doctor / corporate portal. */
  async referrerPerformance(from: string, to: string) {
    const visits = await this.prisma.client.visit.findMany({
      where: { createdAt: { gte: new Date(from), lte: new Date(to) }, doctor: { not: null } },
      include: { bills: true, patient: true },
    });

    const map = new Map<string, { doctor: string; visits: number; patients: Set<string>; revenue: number }>();
    for (const v of visits) {
      const key = v.doctor ?? 'Unknown';
      const cur = map.get(key) ?? { doctor: key, visits: 0, patients: new Set<string>(), revenue: 0 };
      cur.visits += 1;
      cur.patients.add(v.patient.patientNo);
      cur.revenue += v.bills.reduce((s, b) => s + Number(b.billAmount), 0);
      map.set(key, cur);
    }

    return [...map.values()]
      .map((v) => ({
        doctor: v.doctor,
        visits: v.visits,
        patients: v.patients.size,
        revenue: Math.round(v.revenue * 100) / 100,
        avgPerVisit: v.visits ? Math.round((v.revenue / v.visits) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }

  /** Single snapshot for the MIS dashboard header. */
  async summary() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [visitsToday, resultsPending, receiptsToday, lowStock] = await Promise.all([
      this.prisma.client.visit.count({ where: { createdAt: { gte: today } } }).catch(() => 0),
      this.prisma.client.result.count({ where: { status: 'Entered' } }).catch(() => 0),
      this.prisma.client.receipt.aggregate({ where: { status: 'Active', createdAt: { gte: today } }, _sum: { amount: true } }).catch(() => ({ _sum: { amount: 0 } })),
      this.prisma.client.reagentLot.count().catch(() => 0),
    ]);

    return {
      visitsToday,
      resultsPending,
      collectedToday: Number(receiptsToday._sum?.amount ?? 0),
      reagentLots: lowStock,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Which database the numbers above came from. Surfaced in the MIS header so an
   * operator never has to guess whether they are looking at replica lag.
   */
  async readSourceInfo() {
    const ping = await this.prisma.ping();
    return {
      source: this.prisma.source,
      resolved: ping.source,
      replicaConfigured: this.prisma.source === 'replica',
      ok: ping.ok,
      latencyMs: ping.latencyMs,
      note:
        this.prisma.source === 'replica'
          ? 'Reporting queries run on the read replica. Replica lag is typically under a second.'
          : 'No read replica configured — reporting queries share the primary. Set DATABASE_REPLICA_URL to offload them.',
    };
  }
}
