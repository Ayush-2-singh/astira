import { Controller, Get, HttpCode, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './common/prisma.service';

/**
 * Three different questions, three answers.
 *
 * - /live   is the process alive?          → container + ALB health check (always 200)
 * - /ready  can it serve a patient right now? → deploy gate + alerting (503 when the DB is gone)
 * - /health is a human-readable status page the UI and the docs already read (always 200)
 *
 * Pointing a load balancer at /health would keep routing traffic to a box that
 * cannot read a patient, because /health answers 200 while degraded.
 */
@Controller()
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @Get('live')
  @HttpCode(HttpStatus.OK)
  live() {
    return {
      status: 'alive',
      service: 'sandose-lims-api',
      version: process.env.GIT_SHA ?? 'dev',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const db = await this.prisma.isHealthy();
    res.status(db ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: db ? 'ready' : 'not-ready',
      database: db ? 'connected' : 'unavailable',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('health')
  async health() {
    const db = await this.prisma.isHealthy();
    return {
      status: db ? 'ok' : 'degraded',
      service: 'sandose-lims-api',
      database: db ? 'connected' : 'unavailable',
      timestamp: new Date().toISOString(),
    };
  }
}
