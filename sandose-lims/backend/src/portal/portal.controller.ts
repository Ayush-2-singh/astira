import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { PortalService } from './portal.service';

type AuthReq = { user: { sub: string } };
const ADMIN = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER'] as const;

@Controller('portal')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PortalController {
  constructor(private svc: PortalService) {}

  // ── Referrers ──
  @Get('referrers')
  @Roles(...ADMIN, 'RECEPTIONIST', 'BILLING_EXECUTIVE')
  referrers(@Query('type') type?: string) {
    return this.svc.listReferrers(type);
  }

  @Post('referrers')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createReferrer(@Body() body: { code: string; name: string; type?: string; speciality?: string; phone?: string; email?: string; commissionPct?: number; creditLimit?: number }) {
    return this.svc.createReferrer(body);
  }

  @Get('referrers/:code/statement')
  @Roles(...ADMIN, 'BILLING_EXECUTIVE')
  statement(@Param('code') code: string, @Query('from') from: string, @Query('to') to: string) {
    return this.svc.statement(code, from, to);
  }

  // ── Home collection ──
  @Post('home-collection')
  @Roles(...ADMIN, 'RECEPTIONIST')
  book(@Body() body: { patient: string; phone: string; area: string; pincode: string; testIds: string[]; slot: string; date: string; paymentMode?: string; notes?: string; centreId?: string }) {
    return this.svc.book(body);
  }

  @Get('home-collection')
  @Roles(...ADMIN, 'RECEPTIONIST', 'LAB_TECHNICIAN', 'PHLEBOTOMIST')
  jobs(@Query('status') status?: string) {
    return this.svc.listJobs(status);
  }

  @Patch('home-collection/:id/assign')
  @Roles(...ADMIN, 'RECEPTIONIST')
  assign(@Param('id') id: string, @Body() body: { phlebotomist: string }, @Req() req: AuthReq) {
    return this.svc.assign(id, body.phlebotomist, req.user.sub);
  }

  @Patch('home-collection/:id/status')
  @Roles(...ADMIN, 'LAB_TECHNICIAN', 'PHLEBOTOMIST')
  advance(@Param('id') id: string, @Body() body: { status: string }, @Req() req: AuthReq) {
    return this.svc.advance(id, body.status, req.user.sub);
  }

  @Get('home-collection/route-plan')
  @Roles(...ADMIN, 'LAB_TECHNICIAN', 'PHLEBOTOMIST')
  routePlan(@Query('date') date?: string) {
    return this.svc.routePlan(date);
  }
}
