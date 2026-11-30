import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { creditPortfolio, creditPosition, evaluateCredit, type CreditAccount } from './credit';
import { defaultPolicy, evaluateDiscount, type DiscountPolicy } from './discount-policy';
import { planRefund, validateRefundAmount } from './refund-routing';
import { patientStatementPdfBuffer, summariseStatement, type StatementGroup } from './patient-statement';
import {
  computeBillTax,
  financialYear,
  formatBillNo,
  formatReceiptNo,
  offendingLines,
  settlementPositions,
  taxTreatment,
  validateEntity,
  type BillLineInput,
} from './billing-entity';

/**
 * Dual-entity billing service.
 *
 * Two legal entities bill from the same front desk: the hospital (GST-exempt
 * healthcare) and the pathology lab (a separate company with its own GSTIN).
 * This service owns the three things that must not be done by convention:
 * numbering, tax treatment, and money collected on behalf of the other entity.
 */
@Injectable()
export class BillingEntitiesService {
  constructor(private prisma: PrismaService) {}

  // ── Entities ──────────────────────────────────────────────────────────────

  async list() {
    const entities = await this.prisma.billingEntity.findMany({ orderBy: { code: 'asc' } });
    return entities.map((e) => ({ ...e, treatment: taxTreatment(e as never) }));
  }

  async findOne(code: string) {
    const entity = await this.prisma.billingEntity.findUnique({ where: { code } });
    if (!entity) throw new NotFoundException(`Billing entity ${code} not found`);
    return entity;
  }

  async create(dto: {
    code: string;
    name: string;
    legalName: string;
    type: 'HOSPITAL' | 'PATHOLOGY';
    gstin?: string;
    stateCode: string;
    invoicePrefix: string;
    exempt?: boolean;
    gstRate?: number;
    address?: string;
    bankAccount?: string;
  }) {
    const existing = await this.prisma.billingEntity.findMany({ select: { invoicePrefix: true } });
    const check = validateEntity({ ...dto, gstRate: dto.gstRate ?? 5, existingPrefixes: existing.map((e) => e.invoicePrefix) });
    if (!check.ok) throw new BadRequestException(check.errors.join('; '));

    const entity = await this.prisma.billingEntity.create({
      data: {
        code: dto.code.trim().toUpperCase(),
        name: dto.name,
        legalName: dto.legalName,
        type: dto.type,
        gstin: dto.gstin?.toUpperCase(),
        stateCode: dto.stateCode,
        invoicePrefix: dto.invoicePrefix.trim().toUpperCase(),
        exempt: dto.exempt ?? dto.type === 'HOSPITAL',
        gstRate: dto.gstRate ?? 5,
        address: dto.address,
        bankAccount: dto.bankAccount,
      },
    });
    await this.prisma.auditLog
      .create({
        data: {
          userId: 'system',
          action: 'BILLING_ENTITY_CREATED',
          entity: 'BillingEntity',
          entityId: entity.id,
          newValue: `${entity.code}:${entity.invoicePrefix}`,
        },
      })
      .catch(() => undefined);
    return { ...entity, treatment: taxTreatment(entity as never), warnings: check.warnings };
  }

  async update(code: string, dto: Partial<{ name: string; legalName: string; gstin: string; stateCode: string; exempt: boolean; gstRate: number; address: string; isActive: boolean }>) {
    await this.findOne(code);
    const updated = await this.prisma.billingEntity.update({ where: { code }, data: dto as never });
    return { ...updated, treatment: taxTreatment(updated as never) };
  }

  /** Next number per document kind, without consuming it. */
  async nextNumbers(code: string) {
    const entity = await this.findOne(code);
    const fy = financialYear(new Date());
    const [billSeq, receiptSeq] = await Promise.all([
      this.prisma.entitySequence.findUnique({
        where: { entityId_financialYear_kind: { entityId: entity.id, financialYear: fy, kind: 'BILL' } },
      }),
      this.prisma.entitySequence.findUnique({
        where: { entityId_financialYear_kind: { entityId: entity.id, financialYear: fy, kind: 'RECEIPT' } },
      }),
    ]);
    return {
      entityCode: entity.code,
      financialYear: fy,
      billNo: formatBillNo(entity.invoicePrefix, fy, (billSeq?.value ?? 0) + 1),
      receiptNo: formatReceiptNo(entity.invoicePrefix, fy, (receiptSeq?.value ?? 0) + 1),
    };
  }

  /**
   * Allocate the next number for an entity/FY/kind. `upsert` with an atomic
   * `increment` is what makes this safe under two cashiers hitting save at the
   * same moment — a read-then-write would duplicate numbers.
   */
  private async allocate(tx: { entitySequence: { upsert: Function } }, entityId: string, fy: string, kind: 'BILL' | 'RECEIPT') {
    const row = await tx.entitySequence.upsert({
      where: { entityId_financialYear_kind: { entityId, financialYear: fy, kind } },
      create: { entityId, financialYear: fy, kind, value: 1 },
      update: { value: { increment: 1 } },
    });
    return Number(row.value);
  }

  // ── Bills ─────────────────────────────────────────────────────────────────

  /**
   * Issue a bill for exactly one entity. Lines belonging to the other entity are
   * rejected with a message that says what to do, because silently re-homing a
   * line is what produces a two-GSTIN invoice.
   */
  async issueBill(dto: {
    entityCode: string;
    visitId: string;
    centreId: string;
    placeOfSupply?: string;
    lines: BillLineInput[];
    /** Raise the bill against a corporate account; credit is checked per entity. */
    referrerCode?: string;
    userId?: string;
  }) {
    if (!dto.lines?.length) throw new BadRequestException('at least one line is required');

    const entity = await this.findOne(dto.entityCode);
    if (!entity.isActive) throw new BadRequestException(`Entity ${entity.code} is inactive`);

    const foreign = offendingLines(dto.lines, entity.code);
    if (foreign.length) {
      const owners = [...new Set(foreign.map((l) => l.entityCode))].join(', ');
      throw new BadRequestException(
        `${foreign.length} line(s) belong to ${owners}, not ${entity.code}. ` +
          `Each GSTIN needs its own bill — raise a separate bill for those lines ` +
          `(see POST /entities/bills for ${owners}).`,
      );
    }

    const negative = dto.lines.filter((l) => !(l.amount >= 0));
    if (negative.length) throw new BadRequestException('line amounts cannot be negative');

    const taxable = Math.round(dto.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    const placeOfSupply = dto.placeOfSupply ?? entity.stateCode;
    const tax = computeBillTax(entity as never, taxable, placeOfSupply);
    const fy = financialYear(new Date());

    // Credit is an entity-level fact: a hospital limit must not block pathology.
    if (dto.referrerCode) {
      const credit = await this.checkCredit(dto.referrerCode, entity.code, tax.grandTotal);
      if (!credit.allowed) {
        throw new BadRequestException(
          `${entity.code} cannot extend credit to ${dto.referrerCode}: ${credit.reason}. ` +
            `Collect payment now, or settle the ${entity.code} balance first — ` +
            `the ${entity.code} limit does not affect other entities.`,
        );
      }
    }

    const bill = await this.prisma.$transaction(async (tx) => {
      const seq = await this.allocate(tx as never, entity.id, fy, 'BILL');
      return tx.bill.create({
        data: {
          visitId: dto.visitId,
          centreId: dto.centreId,
          entityId: entity.id,
          billNo: formatBillNo(entity.invoicePrefix, fy, seq),
          placeOfSupply,
          exempt: tax.exempt,
          cgst: tax.cgst,
          sgst: tax.sgst,
          igst: tax.igst,
          gstin: tax.gstin,
          referrerCode: dto.referrerCode,
          billAmount: tax.grandTotal,
          paidAmount: 0,
          balance: tax.grandTotal,
          items: { create: dto.lines.map((l) => ({ testName: l.description, amount: l.amount })) },
        },
        include: { items: true },
      });
    });

    await this.prisma.auditLog
      .create({
        data: {
          userId: dto.userId ?? 'system',
          action: 'BILL_ISSUED',
          entity: 'Bill',
          entityId: bill.id,
          newValue: JSON.stringify({ billNo: bill.billNo, entity: entity.code, total: tax.grandTotal, exempt: tax.exempt }),
        },
      })
      .catch(() => undefined);

    return { ...bill, tax };
  }

  async bills(filter: { entityCode?: string; visitId?: string; limit?: number } = {}) {
    const entity = filter.entityCode ? await this.findOne(filter.entityCode) : null;
    return this.prisma.bill.findMany({
      where: { entityId: entity?.id, visitId: filter.visitId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(filter.limit ?? 100, 500),
      include: { items: true, entity: true, receipts: true },
    });
  }

  /** A visit's bills grouped by entity — the "one patient, two invoices" view. */
  async visitBills(visitId: string) {
    const bills = await this.prisma.bill.findMany({
      where: { visitId },
      include: { items: true, entity: true, receipts: true },
      orderBy: { createdAt: 'asc' },
    });
    const byEntity = new Map<string, { entityCode: string; entityName: string; bills: typeof bills; total: number }>();
    for (const b of bills) {
      const code = b.entity?.code ?? 'UNASSIGNED';
      const cur = byEntity.get(code) ?? {
        entityCode: code,
        entityName: b.entity?.legalName ?? b.entity?.name ?? 'Unassigned',
        bills: [] as typeof bills,
        total: 0,
      };
      cur.bills.push(b);
      cur.total = Math.round((cur.total + Number(b.billAmount)) * 100) / 100;
      byEntity.set(code, cur);
    }
    return {
      visitId,
      groups: [...byEntity.values()],
      combined: Math.round(bills.reduce((s, b) => s + Number(b.billAmount), 0) * 100) / 100,
      note: 'Combined total is informational only — each group is a separate tax invoice.',
    };
  }

  // ── Receipts & inter-entity money ─────────────────────────────────────────

  /**
   * Record a payment. `collectedByEntityCode` is who physically took the money;
   * the bill's entity is who it belongs to. When they differ the difference is a
   * payable between the two entities, reported by `settlement()`.
   */
  async collect(dto: { billId: string; amount: number; mode: string; collectedByEntityCode: string; userId?: string }) {
    if (!(dto.amount > 0)) throw new BadRequestException('amount must be greater than zero');
    const bill = await this.prisma.bill.findUnique({ where: { id: dto.billId }, include: { entity: true } });
    if (!bill) throw new NotFoundException('Bill not found');
    if (!bill.entity) throw new BadRequestException('Bill has no billing entity');

    const balance = Number(bill.balance);
    if (dto.amount > balance + 0.001) {
      throw new BadRequestException(`Amount exceeds the outstanding balance of ${balance.toFixed(2)}`);
    }

    const collector = await this.findOne(dto.collectedByEntityCode);
    const fy = financialYear(new Date());

    const receipt = await this.prisma.$transaction(async (tx) => {
      const seq = await this.allocate(tx as never, bill.entity!.id, fy, 'RECEIPT');
      const created = await tx.receipt.create({
        data: {
          receiptNo: formatReceiptNo(bill.entity!.invoicePrefix, fy, seq),
          billId: bill.id,
          centreId: bill.centreId,
          entityId: bill.entity!.id,
          collectedByEntityCode: collector.code,
          mode: dto.mode,
          amount: dto.amount,
        },
      });
      const paid = Number(bill.paidAmount) + dto.amount;
      await tx.bill.update({
        where: { id: bill.id },
        data: { paidAmount: paid, balance: Math.round((Number(bill.billAmount) - paid) * 100) / 100 },
      });
      return created;
    });

    return {
      ...receipt,
      beneficiaryEntityCode: bill.entity.code,
      onBehalf: collector.code !== bill.entity.code,
    };
  }

  /** Inter-entity positions: what each collector still owes each beneficiary. */
  async settlement() {
    const receipts = await this.prisma.receipt.findMany({
      where: { status: 'Active' },
      select: { amount: true, collectedByEntityCode: true, entity: { select: { code: true } } },
    });
    const settlements = await this.prisma.entitySettlement.findMany();

    const rows = [
      ...receipts
        .filter((r) => r.collectedByEntityCode && r.entity?.code)
        .map((r) => ({
          collectorEntityCode: r.collectedByEntityCode as string,
          beneficiaryEntityCode: r.entity!.code,
          collected: Number(r.amount),
          remitted: 0,
        })),
      ...settlements.map((s) => ({
        collectorEntityCode: s.collectorEntityCode,
        beneficiaryEntityCode: s.beneficiaryEntityCode,
        collected: 0,
        remitted: Number(s.amount),
      })),
    ];

    return {
      positions: settlementPositions(rows),
      settlements: settlements.slice(0, 100),
    };
  }

  async settle(dto: { collectorEntityCode: string; beneficiaryEntityCode: string; amount: number; mode?: string; reference?: string; userId?: string }) {
    if (!(dto.amount > 0)) throw new BadRequestException('amount must be greater than zero');
    if (dto.collectorEntityCode === dto.beneficiaryEntityCode) {
      throw new BadRequestException('A settlement needs two different entities');
    }
    const { positions } = await this.settlement();
    const open = positions.find(
      (p) => p.collectorEntityCode === dto.collectorEntityCode && p.beneficiaryEntityCode === dto.beneficiaryEntityCode,
    );
    if (!open) throw new BadRequestException('No open position between these entities');
    if (dto.amount > open.outstanding + 0.001) {
      throw new BadRequestException(`Settlement exceeds the outstanding ${open.outstanding.toFixed(2)}`);
    }

    const created = await this.prisma.entitySettlement.create({
      data: {
        collectorEntityCode: dto.collectorEntityCode,
        beneficiaryEntityCode: dto.beneficiaryEntityCode,
        amount: dto.amount,
        mode: dto.mode ?? 'NEFT',
        reference: dto.reference,
        createdBy: dto.userId,
      },
    });
    await this.prisma.auditLog
      .create({
        data: {
          userId: dto.userId ?? 'system',
          action: 'ENTITY_SETTLEMENT',
          entity: 'EntitySettlement',
          entityId: created.id,
          newValue: JSON.stringify(dto),
        },
      })
      .catch(() => undefined);
    return { settlement: created, remaining: Math.round((open.outstanding - dto.amount) * 100) / 100 };
  }

  /** Revenue split — the reason the two ledgers exist. */
  async revenue(period: { from?: string; to?: string } = {}) {
    const from = period.from ? new Date(period.from) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const to = period.to ? new Date(period.to) : new Date();
    const bills = await this.prisma.bill.findMany({
      where: { createdAt: { gte: from, lte: to } },
      include: { entity: true, receipts: true },
    });

    const rows = new Map<string, { entityCode: string; entityName: string; exempt: boolean; bills: number; billed: number; collected: number; tax: number }>();
    for (const b of bills) {
      const code = b.entity?.code ?? 'UNASSIGNED';
      const cur = rows.get(code) ?? {
        entityCode: code,
        entityName: b.entity?.legalName ?? 'Unassigned',
        exempt: Boolean(b.exempt),
        bills: 0,
        billed: 0,
        collected: 0,
        tax: 0,
      };
      cur.bills += 1;
      cur.billed = Math.round((cur.billed + Number(b.billAmount)) * 100) / 100;
      cur.tax = Math.round((cur.tax + Number(b.cgst) + Number(b.sgst) + Number(b.igst)) * 100) / 100;
      cur.collected = Math.round(
        (cur.collected + b.receipts.filter((r) => r.status === 'Active').reduce((s, r) => s + Number(r.amount), 0)) * 100,
      ) / 100;
      rows.set(code, cur);
    }
    return { from, to, entities: [...rows.values()] };
  }

  // ── Phase 9: credit, discounts, refunds, consolidated statement ───────────

  /** Credit lines for one account, per entity. Absent row = cash only. */
  async creditLines(referrerCode: string) {
    const entities = await this.prisma.billingEntity.findMany({ where: { isActive: true } });
    const credits = await this.prisma.referrerCredit.findMany({ where: { referrerCode } });

    const accounts: CreditAccount[] = [];
    for (const entity of entities) {
      const line = credits.find((c) => c.entityId === entity.id);
      // Outstanding is counted per entity — that is the whole point.
      const bills = await this.prisma.bill.findMany({
        where: { entityId: entity.id, referrerCode },
        select: { billAmount: true, balance: true },
      });
      accounts.push({
        accountCode: referrerCode,
        entityCode: entity.code,
        creditLimit: line ? Number(line.creditLimit) : 0,
        outstanding: Math.round(bills.reduce((s, b) => s + Number(b.balance), 0) * 100) / 100,
      });
    }
    return { referrerCode, lines: accounts.map((a) => creditPosition(a)), portfolio: creditPortfolio(accounts) };
  }

  async setCreditLine(referrerCode: string, entityCode: string, creditLimit: number) {
    if (!(creditLimit >= 0)) throw new BadRequestException('creditLimit cannot be negative');
    const entity = await this.findOne(entityCode);
    const row = await this.prisma.referrerCredit.upsert({
      where: { referrerCode_entityId: { referrerCode, entityId: entity.id } },
      create: { referrerCode, entityId: entity.id, creditLimit },
      update: { creditLimit },
    });
    return { ...row, entityCode: entity.code, creditLimit: Number(row.creditLimit) };
  }

  /** Would this credit bill fit the *entity's* limit? */
  async checkCredit(referrerCode: string, entityCode: string, billAmount: number) {
    const entity = await this.findOne(entityCode);
    const line = await this.prisma.referrerCredit.findUnique({
      where: { referrerCode_entityId: { referrerCode, entityId: entity.id } },
    });
    const bills = await this.prisma.bill.findMany({
      where: { entityId: entity.id, referrerCode },
      select: { balance: true },
    });
    const outstanding = Math.round(bills.reduce((s, b) => s + Number(b.balance), 0) * 100) / 100;
    return evaluateCredit(
      { accountCode: referrerCode, entityCode: entity.code, creditLimit: line ? Number(line.creditLimit) : 0, outstanding },
      billAmount,
    );
  }

  discountPolicy(entityCode: string, entity: { exempt: boolean; discountAutoPct: number; discountMaxPct: number }): DiscountPolicy {
    return {
      entityCode,
      autoApprovePct: entity.discountAutoPct,
      approvalPct: entity.discountMaxPct,
    };
  }

  /** Evaluate a discount against the entity's own policy before it is requested. */
  async evaluateEntityDiscount(dto: { entityCode: string; billAmount: number; discountAmount: number; role?: string }) {
    const entity = await this.findOne(dto.entityCode);
    const policy = this.discountPolicy(entity.code, entity as never);
    return { ...evaluateDiscount({ policy, billAmount: dto.billAmount, discountAmount: dto.discountAmount, role: dto.role }), policy };
  }

  /**
   * Refund a bill. Refuses to invent money: it plans against the receipts that
   * actually funded the bill, and reduces the collector's payable when the money
   * was taken by the other entity.
   */
  async refund(dto: { billId: string; amount: number; reason: string; userId?: string }) {
    if (!dto.reason?.trim()) throw new BadRequestException('A refund needs a reason');
    const bill = await this.prisma.bill.findUnique({
      where: { id: dto.billId },
      include: { entity: true, receipts: true },
    });
    if (!bill?.entity) throw new NotFoundException('Bill not found or has no entity');

    const receipts = bill.receipts.filter((r) => r.status === 'Active').map((r) => ({
      receiptNo: r.receiptNo,
      amount: Number(r.amount),
      collectedByEntityCode: r.collectedByEntityCode ?? bill.entity!.code,
    }));
    const priorRefunds = await this.prisma.entityRefund.findMany({ where: { billId: bill.id } });
    const refundedSoFar = Math.round(priorRefunds.reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;

    const plan = planRefund({
      ownerEntityCode: bill.entity.code,
      receipts,
      amount: dto.amount,
      refundedSoFar,
    });
    if (!plan.ok) throw new BadRequestException(plan.reason);

    const created = await this.prisma.entityRefund.create({
      data: {
        billId: bill.id,
        entityCode: bill.entity.code,
        collectedByEntityCode: plan.routes[0]?.collectorEntityCode ?? bill.entity.code,
        amount: dto.amount,
        reason: dto.reason,
        interEntity: plan.routes.some((r) => r.interEntity),
        createdBy: dto.userId,
      },
    });

    // A refund of money held by the other entity increases what that collector
    // has already remitted, which is exactly a settlement adjustment.
    for (const delta of plan.settlementDeltas) {
      await this.prisma.entitySettlement.create({
        data: {
          collectorEntityCode: delta.collectorEntityCode,
          beneficiaryEntityCode: delta.beneficiaryEntityCode,
          amount: delta.remittedDelta,
          mode: 'REFUND',
          reference: `refund:${created.id}`,
          createdBy: dto.userId,
        },
      });
    }

    await this.prisma.auditLog
      .create({
        data: {
          userId: dto.userId ?? 'system',
          action: 'BILL_REFUNDED',
          entity: 'Bill',
          entityId: bill.id,
          newValue: JSON.stringify({ billNo: bill.billNo, amount: dto.amount, reason: dto.reason, plan }),
        },
      })
      .catch(() => undefined);

    return { refund: created, plan };
  }

  /** Refundable balance for a bill, so the UI can cap the input honestly. */
  async refundable(billId: string) {
    const bill = await this.prisma.bill.findUnique({
      where: { id: billId },
      include: { entity: true, receipts: true },
    });
    if (!bill) throw new NotFoundException('Bill not found');
    const paid = bill.receipts.filter((r) => r.status === 'Active').reduce((s, r) => s + Number(r.amount), 0);
    const refunds = await this.prisma.entityRefund.findMany({ where: { billId } });
    const refunded = refunds.reduce((s, r) => s + Number(r.amount), 0);
    return {
      billId,
      paid: Math.round(paid * 100) / 100,
      refunded: Math.round(refunded * 100) / 100,
      refundable: validateRefundAmount(0, paid, refunded).refundable,
    };
  }

  /** Consolidated statement for insurance — one PDF, two suppliers, no merged invoice. */
  async visitStatement(visitId: string) {
    const bills = await this.prisma.bill.findMany({
      where: { visitId },
      include: { items: true, entity: true, receipts: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!bills.length) throw new NotFoundException('No bills for this visit');
    const visit = await this.prisma.visit.findUnique({ where: { id: visitId }, include: { patient: true } });

    const groupsMap = new Map<string, StatementGroup>();
    for (const b of bills) {
      if (!b.entity) continue;
      const group =
        groupsMap.get(b.entity.code) ??
        ({
          entityCode: b.entity.code,
          legalName: b.entity.legalName,
          gstin: b.entity.gstin,
          stateCode: b.entity.stateCode,
          exempt: b.exempt,
          gstRate: b.entity.gstRate,
          bills: [],
        } as StatementGroup);
      group.bills.push({
        billNo: b.billNo ?? b.id,
        date: b.createdAt,
        lines: b.items.map((i) => ({ description: i.testName, amount: Number(i.amount) })),
        taxable: Math.round((Number(b.billAmount) - Number(b.cgst) - Number(b.sgst) - Number(b.igst)) * 100) / 100,
        cgst: Number(b.cgst),
        sgst: Number(b.sgst),
        igst: Number(b.igst),
        roundOff: 0,
        total: Number(b.billAmount),
        paid: b.receipts.filter((r) => r.status === 'Active').reduce((s, r) => s + Number(r.amount), 0),
        exempt: b.exempt,
      });
      groupsMap.set(b.entity.code, group);
    }

    const model = {
      patientName: visit?.patient.name ?? 'Patient',
      visitNo: visit?.visitNo ?? visitId,
      generatedAt: new Date(),
      groups: [...groupsMap.values()],
    };
    return { model, summary: summariseStatement(model), pdf: await patientStatementPdfBuffer(model) };
  }
}
