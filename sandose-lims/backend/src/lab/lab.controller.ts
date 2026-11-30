import { Controller, Get, Post, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { LabService } from './lab.service';

@Controller('lab')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LabController {
  constructor(private svc: LabService) {}

  @Post('samples/:labNo/status')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  status(@Param('labNo') labNo: string, @Body() body: { status: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.updateSampleStatus(labNo, body.status, req.user.sub);
  }

  @Post('samples/:labNo/barcode')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  barcode(@Param('labNo') labNo: string, @Body() body: { barcode: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.changeBarcode(labNo, body.barcode, req.user.sub);
  }

  @Get('ranges')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  ranges(@Query('centreId') centreId?: string, @Query('machine') machine?: string) {
    return this.svc.listRanges(centreId, machine);
  }

  @Post('ranges/transfer')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  transfer(@Body() body: { ids: string[]; toCentreId: string; toMachine: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.transferRanges(body.ids, body.toCentreId, body.toMachine, req.user.sub);
  }
}
