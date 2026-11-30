import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { MisService } from './mis.service';

const ADMIN = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER'] as const;

@Controller('mis')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MisController {
  constructor(private svc: MisService) {}

  @Get('read-source')
  @Roles(...ADMIN)
  readSource() {
    return this.svc.readSourceInfo();
  }

  @Get('summary')
  @Roles(...ADMIN)
  summary() {
    return this.svc.summary();
  }

  @Get('tat-trend')
  @Roles(...ADMIN)
  tatTrend(@Query('days') days?: string, @Query('centreId') centreId?: string) {
    return this.svc.tatTrend(Number(days) || 14, centreId);
  }

  @Get('department-load')
  @Roles(...ADMIN)
  departmentLoad(@Query('centreId') centreId?: string) {
    return this.svc.departmentLoad(centreId);
  }

  @Get('revenue-by-centre')
  @Roles(...ADMIN)
  revenue(@Query('from') from: string, @Query('to') to: string) {
    return this.svc.revenueByCentre(from, to);
  }

  @Get('referrers')
  @Roles(...ADMIN)
  referrers(@Query('from') from: string, @Query('to') to: string) {
    return this.svc.referrerPerformance(from, to);
  }
}
