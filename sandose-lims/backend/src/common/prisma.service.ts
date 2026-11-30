import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Database connected');
    } catch (e) {
      // Do not crash the API if Postgres is not up yet — health endpoint reports it.
      this.logger.warn(`Database unavailable: ${(e as Error).message}. Start Postgres with: docker compose up -d`);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async isHealthy() {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
