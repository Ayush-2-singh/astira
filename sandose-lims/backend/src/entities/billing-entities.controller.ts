import { Body, Controller, Get, Param, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { BillingEntitiesService } from './billing-entities.service';
import type { BillLineInput } from './billing-entity';

const READ = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER'] as const;
const WRITE = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE'] as const;

@Controller('entities')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BillingEntitiesController {
  constructor(private svc: BillingEntitiesService) {}

  @Get()
  @Roles(...READ)
  list() {
    return this.svc.list();
  }

  @Post()
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  create(
    @Body()
    body: {
      code: string; name: string; legalName: string; type: 'HOSPITAL' | 'PATHOLOGY';
      gstin?: string; stateCode: string; invoicePrefix: string; exempt?: boolean;
      gstRate?: number; address?: string; bankAccount?: string;
    },
  ) {
    return this.svc.create(body);
  }

  @Patch(':code')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  update(@Param('code') code: string, @Body() body: Record<string, unknown>) {
    return this.svc.update(code, body as never);
  }

  @Get(':code/next-numbers')
  @Roles(...READ)
  nextNumbers(@Param('code') code: string) {
    return this.svc.nextNumbers(code);
  }

  // ── Bills ──
  @Post('bills')
  @Roles(...WRITE)
  issue(
    @Body()
    body: {
      entityCode: string; visitId: string; centreId: string; placeOfSupply?: string;
      lines: BillLineInput[]; referrerCode?: string; userId?: string;
    },
  ) {
    return this.svc.issueBill(body);
  }

  @Get('bills/:billId/refundable')
  @Roles(...READ)
  refundable(@Param('billId') billId: string) {
    return this.svc.refundable(billId);
  }

  @Get('bills')
  @Roles(...READ, 'LAB_TECHNICIAN')
  bills(@Query('entityCode') entityCode?: string, @Query('visitId') visitId?: string) {
    return this.svc.bills({ entityCode, visitId });
  }

  @Get('bills/by-visit/:visitId')
  @Roles(...READ, 'LAB_TECHNICIAN')
  visitBills(@Param('visitId') visitId: string) {
    return this.svc.visitBills(visitId);
  }

  // ── Money ──
  @Post('receipts')
  @Roles(...WRITE)
  collect(@Body() body: { billId: string; amount: number; mode: string; collectedByEntityCode: string; userId?: string }) {
    return this.svc.collect(body);
  }

  @Get('settlement')
  @Roles(...READ)
  settlement() {
    return this.svc.settlement();
  }

  @Post('settlement/settle')
  @Roles(...WRITE)
  settle(@Body() body: { collectorEntityCode: string; beneficiaryEntityCode: string; amount: number; mode?: string; reference?: string; userId?: string }) {
    return this.svc.settle(body);
  }

  // ── Phase 9: credit, discounts, refunds, consolidated statement ──

  @Get('credit/:referrerCode')
  @Roles(...READ)
  creditLines(@Param('referrerCode') referrerCode: string) {
    return this.svc.creditLines(referrerCode);
  }

  @Get('credit/:referrerCode/check')
  @Roles(...READ)
  creditCheck(
    @Param('referrerCode') referrerCode: string,
    @Query('entityCode') entityCode: string,
    @Query('amount') amount: string,
  ) {
    return this.svc.checkCredit(referrerCode, entityCode, Number(amount ?? 0));
  }

  @Put('credit/:referrerCode/:entityCode')
  @Roles(...WRITE)
  setCredit(
    @Param('referrerCode') referrerCode: string,
    @Param('entityCode') entityCode: string,
    @Body() body: { creditLimit: number },
  ) {
    return this.svc.setCreditLine(referrerCode, entityCode, Number(body.creditLimit));
  }

  @Post('discounts/evaluate')
  @Roles(...READ)
  evaluateDiscount(
    @Body() body: { entityCode: string; billAmount: number; discountAmount: number; role?: string },
  ) {
    return this.svc.evaluateEntityDiscount(body);
  }

  @Post('refunds')
  @Roles(...WRITE)
  refund(@Body() body: { billId: string; amount: number; reason: string; userId?: string }) {
    return this.svc.refund(body);
  }

  @Get('statement/:visitId')
  @Roles(...READ)
  statement(@Param('visitId') visitId: string) {
    return this.svc.visitStatement(visitId).then(({ model, summary }) => ({ model, summary }));
  }

  @Get('statement/:visitId/pdf')
  @Roles(...READ)
  async statementPdf(@Param('visitId') visitId: string, @Res() res: Response) {
    const { pdf } = await this.svc.visitStatement(visitId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="statement-${visitId}.pdf"`);
    res.send(pdf);
  }

  @Get('revenue')
  @Roles(...READ)
  revenue(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.revenue({ from, to });
  }
}
