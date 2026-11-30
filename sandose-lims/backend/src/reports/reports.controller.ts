import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private svc: ReportsService) {}

  @Get('collection')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  collection(@Query('from') from: string, @Query('to') to: string, @Query('centreId') centreId?: string, @Query('groupBy') groupBy?: 'centre' | 'dept' | 'client' | 'item' | 'user') {
    return this.svc.collection(from, to, centreId, groupBy ?? 'centre');
  }

  @Get('discounts')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  discounts(@Query('from') from: string, @Query('to') to: string, @Query('withType') withType?: string) {
    return this.svc.discounts(from, to, withType === 'true');
  }

  @Get('outstanding')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  outstanding(@Query('centreId') centreId?: string) {
    return this.svc.outstanding(centreId);
  }
}
