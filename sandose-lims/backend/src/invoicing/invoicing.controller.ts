import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { InvoicingService } from './invoicing.service';
import type { FranchiseInvoiceLineInput } from './franchise-invoice';

type InvoiceBody = {
  franchiseCode: string;
  franchiseName?: string;
  centreCode?: string;
  placeOfSupply?: string;
  periodFrom: string;
  periodTo: string;
  lines: FranchiseInvoiceLineInput[];
  commissionEarned?: number;
  tdsPct?: number;
  gstRate?: number;
};

const READ = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER'] as const;

@Controller('invoicing')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InvoicingController {
  constructor(private svc: InvoicingService) {}

  @Post('franchise/preview')
  @Roles(...READ)
  preview(@Body() body: InvoiceBody) {
    return this.svc.preview(body);
  }

  @Post('franchise')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  issue(@Body() body: InvoiceBody) {
    return this.svc.issue(body);
  }

  @Get('franchise')
  @Roles(...READ)
  list(@Query('franchiseCode') franchiseCode?: string, @Query('status') status?: string) {
    return this.svc.list({ franchiseCode, status });
  }

  @Get('franchise/ledger')
  @Roles(...READ)
  ledger() {
    return this.svc.ledger();
  }

  @Get('franchise/next-number')
  @Roles(...READ)
  nextNumber(@Query('centreCode') centreCode?: string) {
    return this.svc.nextInvoiceNumber(centreCode);
  }

  @Get('franchise/:id')
  @Roles(...READ)
  one(@Param('id') id: string) {
    return this.svc.findOne(id);
  }

  @Get('franchise/:id/pdf')
  @Roles(...READ)
  async pdf(@Param('id') id: string, @Res() res: Response) {
    const buffer = await this.svc.pdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${id}.pdf"`);
    res.send(buffer);
  }

  @Patch('franchise/:id/paid')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  markPaid(@Param('id') id: string) {
    return this.svc.markPaid(id);
  }
}
