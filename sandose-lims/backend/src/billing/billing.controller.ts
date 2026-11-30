import { Controller, Get, Post, Param, Body, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { BillingService } from './billing.service';

@Controller('bills')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BillingController {
  constructor(private svc: BillingService) {}

  @Get(':labNo')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  getBill(@Param('labNo') labNo: string) {
    return this.svc.findBillByLabNo(labNo);
  }

  @Post(':labNo/discount')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  discount(@Param('labNo') labNo: string, @Body() body: { amount: number; reason: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.requestDiscount(labNo, body.amount, body.reason, req.user.sub);
  }

  @Post(':labNo/refund')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  refund(@Param('labNo') labNo: string, @Body() body: { amount: number; reason: string; method: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.requestRefund(labNo, body.amount, body.reason, body.method, req.user.sub);
  }

  @Post('receipts/:receiptNo/cancel')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  cancelReceipt(@Param('receiptNo') receiptNo: string, @Body() body: { reason: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.cancelReceipt(receiptNo, body.reason, req.user.sub);
  }
}
