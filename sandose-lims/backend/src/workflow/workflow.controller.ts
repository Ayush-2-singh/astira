import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { WorkflowService } from './workflow.service';

type AuthReq = { user: { sub: string } };

@Controller('workflow')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WorkflowController {
  constructor(private svc: WorkflowService) {}

  // Orders
  @Post('orders')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST')
  create(@Body() body: { patientNo: string; centreId: string; testIds: string[]; priority: 'Routine' | 'Urgent' | 'STAT'; doctor?: string }, @Req() req: AuthReq) {
    return this.svc.createOrder({ ...body, userId: req.user.sub });
  }

  @Get('orders')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'VIEWER')
  orders(@Query('status') status?: string, @Query('centreId') centreId?: string) {
    return this.svc.listOrders(status, centreId);
  }

  @Patch('orders/:visitNo/status')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  advance(@Param('visitNo') visitNo: string, @Body() body: { status: string }, @Req() req: AuthReq) {
    return this.svc.advanceOrder(visitNo, body.status, req.user.sub);
  }

  // Samples
  @Post('samples/:barcode/collect')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PHLEBOTOMIST')
  collect(@Param('barcode') barcode: string, @Body() body: { collector: string }, @Req() req: AuthReq) {
    return this.svc.collect(barcode, body.collector, req.user.sub);
  }

  // Results
  @Post('results')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  enterResult(@Body() body: { labNo: string; testId: string; value: string; machine?: string }, @Req() req: AuthReq) {
    return this.svc.enterResult({ ...body, userId: req.user.sub });
  }

  @Get('results')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PATHOLOGIST', 'VIEWER')
  results(@Query('status') status?: string) {
    return this.svc.listResults(status);
  }

  /** Imported results with no matching sample/order, grouped by lab number. */
  @Get('results/unlinked')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PATHOLOGIST', 'VIEWER')
  unlinked() {
    return this.svc.unlinkedResults();
  }

  @Post('results/:id/validate')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'PATHOLOGIST')
  validate(@Param('id') id: string, @Req() req: AuthReq) {
    return this.svc.validate(id, req.user.sub);
  }

  @Post('results/:id/dispatch')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'PATHOLOGIST', 'LAB_TECHNICIAN')
  dispatch(@Param('id') id: string, @Body() body: { channel: string }, @Req() req: AuthReq) {
    return this.svc.dispatch(id, body.channel, req.user.sub);
  }

  // MIS
  @Get('tat')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  tat(@Query('centreId') centreId?: string) {
    return this.svc.tatSummary(centreId);
  }
}
