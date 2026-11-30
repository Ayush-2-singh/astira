import { Controller, Get, Post, Patch, Param, Body, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { MastersService } from './masters.service';

@Controller('masters')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MastersController {
  constructor(private svc: MastersService) {}

  @Get('payment-modes')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  paymentModes() { return this.svc.listPaymentModes(); }

  @Post('payment-modes')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createPaymentMode(@Body() body: { code: string; name: string; detail?: string }) { return this.svc.createPaymentMode(body); }

  @Get('consents')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  consents() { return this.svc.listConsents(); }

  @Post('consents')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createConsent(@Body() body: { code: string; name: string; detail?: string }) { return this.svc.createConsent(body); }

  @Get('histo-templates')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  histo() { return this.svc.listHisto(); }

  @Post('histo-templates')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createHisto(@Body() body: { code: string; name: string; detail?: string }) { return this.svc.createHisto(body); }

  @Get('memberships')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  memberships() { return this.svc.listMemberships(); }

  @Post('memberships')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createMembership(@Body() body: { code: string; name: string; detail?: string }) { return this.svc.createMembership(body); }

  @Get('tests')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  tests() { return this.svc.listTests(); }

  @Patch('tests/:id/auto-approve')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  toggleAuto(@Param('id') id: string) { return this.svc.toggleAutoApprove(id); }
}
