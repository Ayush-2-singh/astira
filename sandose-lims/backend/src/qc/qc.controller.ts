import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { QcService } from './qc.service';

@Controller('qc')
@UseGuards(JwtAuthGuard, RolesGuard)
export class QcController {
  constructor(private svc: QcService) {}

  @Get('controls')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PATHOLOGIST', 'VIEWER')
  controls(@Query('activeOnly') activeOnly?: string) {
    return this.svc.listControls(activeOnly !== 'false');
  }

  @Post('controls')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'PATHOLOGIST')
  createControl(@Body() body: { code: string; testName: string; lotNumber: string; level: string; machine?: string; targetMean: number; targetSd: number; unit?: string }) {
    return this.svc.createControl(body);
  }

  @Get('controls/:id/chart')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PATHOLOGIST', 'VIEWER')
  chart(@Param('id') id: string, @Query('limit') limit?: string) {
    return this.svc.chart(id, Number(limit) || 30);
  }

  @Post('controls/:id/measure')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  measure(@Param('id') id: string, @Body() body: { value: number; operator?: string }) {
    return this.svc.measure(id, body.value, body.operator);
  }

  @Get('reagents')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  reagents() {
    return this.svc.listReagents();
  }

  @Post('reagents')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  createReagent(@Body() body: { code: string; name: string; lotNumber: string; supplier?: string; category?: string; quantity: number; reorderAt?: number; unit?: string; expiresAt?: string }) {
    return this.svc.createReagent(body);
  }

  @Get('inventory/alerts')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  alerts() {
    return this.svc.inventoryAlerts();
  }
}
