import { Controller, Get, Post, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ApprovalsService } from './approvals.service';

@Controller('approvals')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApprovalsController {
  constructor(private svc: ApprovalsService) {}

  @Get()
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  list(@Query('status') status?: string, @Query('centreId') centreId?: string) {
    return this.svc.list(status, centreId);
  }

  @Post(':id/decide')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  decide(@Param('id') id: string, @Body() body: { status: 'Approved' | 'Declined'; note: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.decide(id, body.status, body.note ?? '', req.user.sub);
  }

  @Post('revert')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  revert(@Body() body: { labNo: string }, @Req() req: { user: { sub: string } }) {
    return this.svc.revertByLabNo(body.labNo, req.user.sub);
  }
}
