import {
  BadRequestException, Body, Controller, Get, Param, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ArchiveService } from './archive.service';
import { verifyLocalToken } from './archive.storage';

const READ = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER', 'LAB_TECHNICIAN'] as const;

@Controller('archive')
export class ArchiveController {
  constructor(private svc: ArchiveService) {}

  @Get('policy')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  policy() {
    return this.svc.driverInfo();
  }

  /** Archive a report. Accepts base64 so the caller can stream a PDF buffer. */
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  archive(@Body() body: { labNo: string; pdfBase64: string; patientName?: string; centreCode?: string }) {
    if (!body?.pdfBase64) throw new BadRequestException('pdfBase64 is required');
    return this.svc.archive({
      labNo: body.labNo,
      pdf: Buffer.from(body.pdfBase64, 'base64'),
      patientName: body.patientName,
      centreCode: body.centreCode,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  list(@Query('labNo') labNo?: string, @Query('centreCode') centreCode?: string) {
    return this.svc.list({ labNo, centreCode });
  }

  @Get('summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  summary() {
    return this.svc.summary();
  }

  /** Local driver only: signed-URL target. No JWT — the HMAC token is the credential. */
  @Get('raw')
  async raw(@Query('key') key: string, @Query('token') token: string, @Res() res: Response) {
    if (!key || !token) throw new BadRequestException('key and token are required');
    const check = verifyLocalToken(
      key,
      token,
      process.env.ARCHIVE_SECRET ?? 'dev-archive-secret-change-me',
    );
    if (!check.ok) throw new BadRequestException(`link ${check.reason}`);
    const bytes = await this.svc.readByKey(key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(bytes);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  one(@Param('id') id: string) {
    return this.svc.findOne(id);
  }

  @Get(':id/link')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  link(@Param('id') id: string, @Query('ttl') ttl?: string) {
    return this.svc.link(id, ttl ? Number(ttl) : undefined);
  }

  @Get(':id/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...READ)
  verify(@Param('id') id: string) {
    return this.svc.verify(id);
  }

  @Post('retention/sweep')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  sweep(@Query('dryRun') dryRun?: string) {
    return this.svc.purgeExpired({ dryRun: dryRun !== 'false' });
  }
}
